import { ForbiddenException } from '@nestjs/common';
import { AuthUser } from './decorators/auth.decorators';
import { Role } from './enums/role.enum';
import { assertOwnerOrAdmin, isAdmin, isOwnerOrAdmin } from './ownership';

const user = (id: string, role: Role): AuthUser => ({
  id,
  role,
  email: `${id}@x.com`,
});

describe('ownership helpers', () => {
  const owner = user('u1', Role.INSTRUCTOR);
  const other = user('u2', Role.INSTRUCTOR);
  const admin = user('a1', Role.ADMIN);

  it('recognises admins', () => {
    expect(isAdmin(admin)).toBe(true);
    expect(isAdmin(owner)).toBe(false);
    expect(isAdmin(undefined)).toBe(false);
  });

  it('allows the owner and admins only', () => {
    expect(isOwnerOrAdmin(owner, 'u1')).toBe(true);
    expect(isOwnerOrAdmin(admin, 'u1')).toBe(true);
    expect(isOwnerOrAdmin(other, 'u1')).toBe(false);
    expect(isOwnerOrAdmin(undefined, 'u1')).toBe(false);
  });

  it('never treats a missing owner as a match', () => {
    expect(isOwnerOrAdmin(owner, null)).toBe(false);
    expect(isOwnerOrAdmin(owner, undefined)).toBe(false);
    expect(isOwnerOrAdmin(admin, null)).toBe(true);
  });

  it('assertOwnerOrAdmin throws 403 with the given message', () => {
    expect(() => assertOwnerOrAdmin(owner, 'u1')).not.toThrow();
    expect(() => assertOwnerOrAdmin(other, 'u1', 'nope')).toThrow(
      new ForbiddenException('nope'),
    );
  });
});
