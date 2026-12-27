import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Events, UserDeletedEvent } from 'src/common/events';
import { CourseStatus } from './course.enums';
import { Course } from './entities/course.entity';

/**
 * A deleted instructor's courses stop selling: published ones are archived
 * (enrolled students keep access) and ones waiting for review go back to
 * draft. If the account is recovered, the instructor restores them.
 */
@Injectable()
export class CourseOwnerListener {
  private readonly logger = new Logger(CourseOwnerListener.name);

  constructor(
    @InjectRepository(Course) private readonly courses: Repository<Course>,
  ) {}

  @OnEvent(Events.USER_DELETED)
  async ownerDeleted({ userId }: UserDeletedEvent) {
    try {
      const archived = await this.courses.update(
        { teacherId: userId, status: CourseStatus.PUBLISHED },
        { status: CourseStatus.ARCHIVED },
      );
      await this.courses.update(
        { teacherId: userId, status: CourseStatus.PENDING_REVIEW },
        { status: CourseStatus.DRAFT },
      );
      if (archived.affected) {
        this.logger.log(
          `Archived ${archived.affected} course(s) of deleted user ${userId}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Could not archive the courses of deleted user ${userId}: ${(error as Error).message}`,
      );
    }
  }
}
