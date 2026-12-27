import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CookieOptions, Request, Response } from 'express';

export const REFRESH_COOKIE = 'lms_refresh';

/**
 * The refresh token as an httpOnly cookie, for web apps: JavaScript (and so
 * an XSS) can't read it. Mobile apps keep using the token in the body.
 *
 * - Every response that issues tokens also sets the cookie; with the request
 *   header `X-Auth-Mode: cookie` the body leaves `refreshToken` out.
 * - POST /auth/refresh without a body token uses the cookie, but only from an
 *   origin listed in CORS_ORIGINS (never through "*"): a request forged by
 *   another site is refused even when the browser attaches the cookie.
 */
@Injectable()
export class RefreshCookie {
  constructor(private readonly config: ConfigService) {}

  get enabled() {
    return this.config.get<boolean>('REFRESH_COOKIE_ENABLED', true);
  }

  private get options(): CookieOptions {
    const sameSite = this.config.get<'lax' | 'strict' | 'none'>(
      'REFRESH_COOKIE_SAMESITE',
      'lax',
    );
    const production = this.config.get<string>('NODE_ENV') === 'production';
    return {
      httpOnly: true,
      // SameSite=None is only accepted on secure cookies
      secure:
        this.config.get<boolean>('REFRESH_COOKIE_SECURE', production) ||
        sameSite === 'none',
      sameSite,
      path: `/${this.config.get<string>('API_PREFIX', 'api/v1')}/auth`,
      domain: this.config.get<string>('REFRESH_COOKIE_DOMAIN') || undefined,
    };
  }

  /**
   * Sets the cookie for a token response; hides the body token in cookie
   * mode, and always when the request itself was authenticated by the cookie
   * (so a script can't turn the httpOnly cookie into a readable token).
   * Browsers' cross-site requests (an untrusted Origin) never get the cookie:
   * a form on another site can't log the victim into someone else's account.
   */
  respond<T extends object>(
    req: Request,
    res: Response,
    body: T,
    options: { fromCookie?: boolean } = {},
  ): T {
    const token = (body as { refreshToken?: unknown }).refreshToken;
    if (typeof token !== 'string') return body; // e.g. a 2FA challenge
    const origin = req.headers.origin;
    const settable =
      this.enabled && (!origin || this.trustedOrigins().includes(origin));
    if (settable) {
      res.cookie(REFRESH_COOKIE, token, {
        ...this.options,
        maxAge: Math.max(expiresAt(token) - Date.now(), 0),
      });
    }
    if (settable && (this.cookieMode(req) || options.fromCookie)) {
      const rest = { ...body } as Record<string, unknown>;
      delete rest.refreshToken;
      return rest as T;
    }
    return body;
  }

  clear(res: Response) {
    if (this.enabled) res.clearCookie(REFRESH_COOKIE, this.options);
  }

  /** The cookie's refresh token, checking that the request comes from the app. */
  read(req: Request): string | undefined {
    const cookies = (req as Request & { cookies?: Record<string, string> })
      .cookies;
    const token = cookies?.[REFRESH_COOKIE];
    if (!this.enabled || !token) return undefined;
    const origin = req.headers.origin;
    if (!origin || !this.trustedOrigins().includes(origin)) {
      throw new ForbiddenException(
        "The refresh cookie only works from the app's own origins",
      );
    }
    return token;
  }

  private cookieMode(req: Request) {
    return String(req.headers['x-auth-mode'] ?? '').toLowerCase() === 'cookie';
  }

  private trustedOrigins() {
    const listed = this.config
      .get<string>('CORS_ORIGINS', '*')
      .split(',')
      .map((o) => o.trim())
      .filter((o) => o && o !== '*');
    const own = [
      this.config.get<string>('APP_URL'),
      this.config.get<string>('FRONTEND_URL'),
    ]
      .filter((u): u is string => !!u)
      .flatMap((u) => {
        try {
          return [new URL(u).origin];
        } catch {
          return [];
        }
      });
    return [...listed, ...own];
  }
}

/** Expiry of a JWT (ms), read without verifying: only used for the cookie lifetime. */
function expiresAt(jwt: string): number {
  try {
    const payload = JSON.parse(
      Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'),
    ) as { exp?: number };
    return (payload.exp ?? 0) * 1000;
  } catch {
    return 0;
  }
}
