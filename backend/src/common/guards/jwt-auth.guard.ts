import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../decorators/auth.decorators';

/**
 * Registered globally: every route needs a valid access token unless marked @Public().
 * On @Public() routes a token is still parsed when present, so handlers can
 * adapt their response to the viewer (e.g. show a draft course to its owner).
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  private isPublic(context: ExecutionContext) {
    return this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.isPublic(context)) {
      return (await super.canActivate(context)) as boolean;
    }

    const request = context.switchToHttp().getRequest();
    if (!request.headers?.authorization) return true;

    try {
      await super.canActivate(context);
    } catch {
      // Invalid token on a public route: continue as anonymous.
    }
    return true;
  }

  handleRequest(err: any, user: any, info: any, context: ExecutionContext) {
    if (this.isPublic(context)) return user || undefined;
    return super.handleRequest(err, user, info, context);
  }
}
