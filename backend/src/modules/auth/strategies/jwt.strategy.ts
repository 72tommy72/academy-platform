import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { AccessTokenService, JwtPayload } from '../access-token.service';

export type { JwtPayload };

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly tokens: AccessTokenService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      ignoreExpiration: false,
    });
  }

  /**
   * Re-reads the user on every request so that role changes, deleted or
   * suspended accounts and logged-out sessions (tokenVersion bump) take effect
   * immediately.
   */
  async validate(payload: JwtPayload): Promise<AuthUser> {
    const user = await this.tokens.userFor(payload);
    if (!user) throw new UnauthorizedException('Invalid or expired token');
    return user;
  }
}
