import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { AccessTokenService } from './access-token.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailChangeService } from './email-change.service';
import { AuthSession } from './entities/auth-session.entity';
import { RefreshCookie } from './refresh-cookie';
import { SessionService } from './session.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { TwoFactorGuard } from './two-factor/two-factor.guard';
import { TwoFactorService } from './two-factor/two-factor.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, AuthSession]),
    PassportModule,
    // Secrets/expiry are passed per call (access vs refresh use different secrets).
    JwtModule.register({}),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    EmailChangeService,
    JwtStrategy,
    AccessTokenService,
    SessionService,
    TwoFactorService,
    TwoFactorGuard,
    RefreshCookie,
  ],
  exports: [AuthService, AccessTokenService, SessionService, TwoFactorGuard],
})
export class AuthModule {}
