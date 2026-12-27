import { ConflictException, NotFoundException } from '@nestjs/common';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { assertOwnerOrAdmin, isAdmin } from 'src/common/ownership';
import { CourseStatus } from './course.enums';
import { Course } from './entities/course.entity';

/**
 * Owner or admin, and — for owners — not while an admin is reviewing it
 * (the reviewed version must be the one that gets published).
 */
export function assertCanEditCourse(
  course: Pick<Course, 'teacherId' | 'status'> | null | undefined,
  user: AuthUser,
): asserts course is Pick<Course, 'teacherId' | 'status'> {
  // A relation to a (soft) deleted course loads as null.
  if (!course) throw new NotFoundException('Course not found');
  assertOwnerOrAdmin(
    user,
    course.teacherId,
    'You can only edit your own courses',
  );
  if (!isAdmin(user) && course.status === CourseStatus.PENDING_REVIEW) {
    throw new ConflictException(
      'The course is under review and cannot be edited right now',
    );
  }
}
