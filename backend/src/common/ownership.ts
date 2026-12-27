import { ForbiddenException } from '@nestjs/common';
import { AuthUser } from './decorators/auth.decorators';
import { Role } from './enums/role.enum';

export const isAdmin = (user?: AuthUser) => user?.role === Role.ADMIN;

export const isOwnerOrAdmin = (
  user: AuthUser | undefined,
  ownerId: string | null | undefined,
) => !!user && (isAdmin(user) || (!!ownerId && ownerId === user.id));

/** Throws 403 unless the user owns the resource or is an admin. */
export const assertOwnerOrAdmin = (
  user: AuthUser,
  ownerId: string | null | undefined,
  message = 'You can only modify your own resources',
) => {
  if (!isOwnerOrAdmin(user, ownerId)) throw new ForbiddenException(message);
};
