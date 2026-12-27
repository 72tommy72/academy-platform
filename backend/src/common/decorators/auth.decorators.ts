import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { Role } from '../enums/role.enum';
import { Locale } from '../i18n/locale';

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';

/** Route is reachable without a token. Every other route requires a valid access token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Restrict a route (or controller) to specific roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** The authenticated user attached by JwtStrategy. */
export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  /** Saved language, used when a request doesn't say (see requestLocale) */
  locale?: Locale;
  /** Two-factor authentication is on */
  twoFactorEnabled?: boolean;
  /** The signed-in device (auth_sessions) this request comes from */
  sessionId?: string;
}

/** Inject the authenticated user (or one of its fields) into a handler. */
export const CurrentUser = createParamDecorator(
  (field: keyof AuthUser | undefined, ctx: ExecutionContext) => {
    const user = ctx.switchToHttp().getRequest().user as AuthUser | undefined;
    return field ? user?.[field] : user;
  },
);
