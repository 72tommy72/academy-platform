import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { SessionService } from '../session.service';

const ALLOW_WITHOUT_2FA = 'allowWithoutTwoFactor';

/** Reachable by accounts that must set up 2FA but haven't yet (setup itself, profile, logout). */
export const AllowWithoutTwoFactor = () => SetMetadata(ALLOW_WITHOUT_2FA, true);

/**
 * Registered globally after authentication: accounts whose role requires
 * two-factor authentication (TWO_FACTOR_REQUIRED_ROLES, "admin" by default in
 * production) can only set it up until they have.
 */
@Injectable()
export class TwoFactorGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (!user || user.twoFactorEnabled) return true;
    if (!this.sessions.twoFactorRoles.includes(user.role)) return true;
    const allowed = this.reflector.getAllAndOverride<boolean>(
      ALLOW_WITHOUT_2FA,
      [context.getHandler(), context.getClass()],
    );
    if (allowed) return true;
    throw new ForbiddenException({
      message:
        'Turn on two-factor authentication to continue (POST /auth/2fa/setup)',
      code: 'TWO_FACTOR_SETUP_REQUIRED',
    });
  }
}
