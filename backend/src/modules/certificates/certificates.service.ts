import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { randomInt } from 'crypto';
import { Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import {
  CertificateIssuedEvent,
  CourseCompletedEvent,
  Events,
} from 'src/common/events';
import { isAdmin } from 'src/common/ownership';
import {
  paginate,
  PaginationQueryDto,
  toSkipTake,
} from 'src/common/pagination';
import { Course } from '../courses/entities/course.entity';
import { User } from '../users/entities/user.entity';
import { renderCertificatePdf } from './certificate-pdf';
import { Certificate } from './entities/certificate.entity';

// No 0/O/1/I to avoid confusion when typed by hand
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

@Injectable()
export class CertificatesService {
  private readonly logger = new Logger(CertificatesService.name);

  constructor(
    @InjectRepository(Certificate)
    private readonly certificates: Repository<Certificate>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
  ) {}

  /** Issued automatically the first time a student completes a course. */
  @OnEvent(Events.COURSE_COMPLETED)
  async onCourseCompleted(e: CourseCompletedEvent) {
    try {
      await this.issue(e.studentId, e.courseId);
    } catch (error) {
      this.logger.error(
        `Could not issue certificate for ${e.studentId}/${e.courseId}: ${(error as Error).message}`,
      );
    }
  }

  /** Idempotent: returns the existing certificate if there is one. */
  async issue(userId: string, courseId: string) {
    const existing = await this.certificates.findOne({
      where: { userId, courseId },
    });
    if (existing) return existing;

    const [student, course] = await Promise.all([
      this.users.findOneByOrFail({ id: userId }),
      this.courses.findOne({
        where: { id: courseId },
        relations: { teacher: true },
      }),
    ]);
    if (!course) throw new NotFoundException('Course not found');

    const certificate = await this.certificates.save(
      this.certificates.create({
        code: await this.generateCode(),
        userId,
        courseId,
        studentName: student.userName,
        courseTitle: course.title,
        instructorName: course.teacher?.userName ?? null,
      }),
    );
    await this.events.emitAsync(Events.CERTIFICATE_ISSUED, {
      certificateId: certificate.id,
      code: certificate.code,
      userId,
      courseTitle: course.title,
    } satisfies CertificateIssuedEvent);
    return certificate;
  }

  async findMine(userId: string, query: PaginationQueryDto) {
    const [data, total] = await this.certificates.findAndCount({
      where: { userId },
      order: { issuedAt: 'DESC' },
      ...toSkipTake(query),
    });
    return paginate(
      data.map((c) => this.withLinks(c)),
      total,
      query,
    );
  }

  /** Public verification: anyone with the code can check a certificate. */
  async verify(code: string) {
    const certificate = await this.certificates.findOne({
      where: { code: code.toUpperCase() },
    });
    if (!certificate) throw new NotFoundException('Certificate not found');
    const { userId: _userId, ...publicFields } = this.withLinks(certificate);
    return { valid: true, ...publicFields };
  }

  async pdfById(id: string, user: AuthUser) {
    const certificate = await this.certificates.findOne({ where: { id } });
    if (!certificate || (certificate.userId !== user.id && !isAdmin(user))) {
      throw new NotFoundException('Certificate not found');
    }
    return this.render(certificate);
  }

  async pdfByCode(code: string) {
    const certificate = await this.certificates.findOne({
      where: { code: code.toUpperCase() },
    });
    if (!certificate) throw new NotFoundException('Certificate not found');
    return this.render(certificate);
  }

  private async render(certificate: Certificate) {
    const pdf = await renderCertificatePdf({
      appName: this.config.get<string>('APP_NAME', 'Online Learning Platform'),
      studentName: certificate.studentName,
      courseTitle: certificate.courseTitle,
      instructorName: certificate.instructorName,
      issuedAt: certificate.issuedAt,
      code: certificate.code,
      verifyUrl: this.verifyUrl(certificate.code),
    });
    return { pdf, filename: `certificate-${certificate.code}.pdf` };
  }

  private withLinks(certificate: Certificate) {
    const apiBase = `${this.config.get<string>('APP_URL')}/${this.config.get('API_PREFIX', 'api/v1')}`;
    return {
      ...certificate,
      verifyUrl: this.verifyUrl(certificate.code),
      pdfUrl: `${apiBase}/certificates/verify/${certificate.code}/pdf`,
    };
  }

  private verifyUrl(code: string) {
    return `${this.config.get<string>('FRONTEND_URL')}/certificates/${code}`;
  }

  /** "LMS-7K3Q-9XWD" — ~40 bits of randomness, retried on the rare collision. */
  private async generateCode() {
    const block = () =>
      Array.from(
        { length: 4 },
        () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
      ).join('');
    for (;;) {
      const code = `LMS-${block()}-${block()}`;
      if (!(await this.certificates.exists({ where: { code } }))) return code;
    }
  }
}
