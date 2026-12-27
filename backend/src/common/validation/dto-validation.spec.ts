import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterDto, ResetPasswordDto } from 'src/modules/auth/dto/auth.dto';
import { CreateLessonDto } from 'src/modules/lessons/dto/lesson.dto';
import { PaginationQueryDto } from '../dto/pagination-query.dto';

/** Mimics the global ValidationPipe: transform, then validate with whitelist rules. */
async function check<T extends object>(cls: new () => T, plain: object) {
  const instance = plainToInstance(cls, plain);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { instance, errors: errors.map((e) => e.property) };
}

describe('DTO validation', () => {
  describe('RegisterDto', () => {
    it('normalises the email and defaults the role to student', async () => {
      const { instance, errors } = await check(RegisterDto, {
        userName: '  Mohamed  ',
        email: '  Mo@Example.COM ',
        password: 'Passw0rd',
      });
      expect(errors).toEqual([]);
      expect(instance.email).toBe('mo@example.com');
      expect(instance.userName).toBe('Mohamed');
      expect(instance.role).toBe('student');
    });

    it.each([
      ['short', 'Pa55'],
      ['no digit', 'Password'],
      ['no letter', '12345678'],
    ])('rejects a weak password (%s)', async (_label, password) => {
      const { errors } = await check(RegisterDto, {
        userName: 'Mo',
        email: 'mo@example.com',
        password,
      });
      expect(errors).toContain('password');
    });

    it('rejects admin self-registration and unknown fields', async () => {
      const { errors } = await check(RegisterDto, {
        userName: 'Mohamed',
        email: 'mo@example.com',
        password: 'Passw0rd',
        role: 'admin',
        isAdmin: true,
      });
      expect(errors).toEqual(expect.arrayContaining(['role', 'isAdmin']));
    });
  });

  it('ResetPasswordDto requires matching passwords and a 6-digit code', async () => {
    const { errors } = await check(ResetPasswordDto, {
      email: 'mo@example.com',
      code: '12a456',
      newPassword: 'Passw0rd1',
      confirmPassword: 'Passw0rd2',
    });
    expect(errors).toEqual(expect.arrayContaining(['code', 'confirmPassword']));
  });

  it('CreateLessonDto converts multipart strings', async () => {
    const { instance, errors } = await check(CreateLessonDto, {
      title: 'Intro',
      isFreePreview: 'false',
      order: '3',
    });
    expect(errors).toEqual([]);
    expect(instance.isFreePreview).toBe(false);
    expect(instance.order).toBe(3);

    const invalid = await check(CreateLessonDto, {
      title: 'Intro',
      isFreePreview: 'maybe',
    });
    expect(invalid.errors).toContain('isFreePreview');
  });

  it('PaginationQueryDto applies defaults and bounds', async () => {
    const defaults = await check(PaginationQueryDto, {});
    expect(defaults.instance).toMatchObject({ page: 1, limit: 20 });

    const tooBig = await check(PaginationQueryDto, { limit: '500' });
    expect(tooBig.errors).toContain('limit');
  });
});
