import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExtraModels, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Locale } from 'src/common/i18n/locale';
import { RequestLocale } from 'src/common/i18n/locale.decorator';
import { Audit } from '../audit/audit.decorator';
import { AuthService } from './auth.service';
import { EmailChangeService } from './email-change.service';
import {
  ActivateParamsDto,
  AuthTokensDto,
  ChangeEmailDto,
  ChangePasswordDto,
  ConfirmEmailChangeDto,
  DisableTwoFactorDto,
  EmailDto,
  EnableTwoFactorDto,
  GithubLoginDto,
  GoogleLoginDto,
  LoginDto,
  RefreshTokenDto,
  RegisterDto,
  ResetPasswordDto,
  TwoFactorChallengeDto,
  TwoFactorCodeDto,
  TwoFactorPasswordDto,
  VerifyTwoFactorDto,
} from './dto/auth.dto';
import { RefreshCookie } from './refresh-cookie';
import { clientInfo, SessionService } from './session.service';
import { AllowWithoutTwoFactor } from './two-factor/two-factor.guard';
import { TwoFactorService } from './two-factor/two-factor.service';

/** Tighter per-IP limits on endpoints attackers like to hammer. */
const STRICT = { default: { limit: 5, ttl: 60_000 } };

/**
 * Every response that issues tokens also sets the httpOnly refresh cookie
 * (see RefreshCookie); send `X-Auth-Mode: cookie` to keep the refresh token
 * out of the body.
 */
@ApiTags('Auth')
@ApiExtraModels(AuthTokensDto, TwoFactorChallengeDto)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly twoFactor: TwoFactorService,
    private readonly cookie: RefreshCookie,
    private readonly sessionService: SessionService,
    private readonly emailChange: EmailChangeService,
  ) {}

  /** Create an account (student or instructor) and send the activation email */
  @Public()
  @Throttle(STRICT)
  @Post('register')
  register(@Body() body: RegisterDto, @RequestLocale() locale: Locale) {
    return this.authService.register(body, locale);
  }

  /** Activate an account with the token from the email link */
  @Public()
  @Patch('activate/:token')
  activate(@Param() params: ActivateParamsDto) {
    return this.authService.activateAccount(params.token);
  }

  /** Send a new activation link */
  @Public()
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @Post('resend-activation')
  resendActivation(@Body() body: EmailDto) {
    return this.authService.resendActivation(body.email);
  }

  /** Log in with email and password: tokens, or a 2FA challenge (`twoFactorRequired`) */
  @Public()
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokensDto | TwoFactorChallengeDto> {
    return this.cookie.respond(
      req,
      res,
      await this.authService.login(body, clientInfo(req)),
    );
  }

  /**
   * Exchange a refresh token (body, or the httpOnly cookie) for a new pair
   * for the same device; the old refresh token stops working.
   */
  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  async refresh(
    @Body() body: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokensDto> {
    const fromCookie = !body.refreshToken;
    const token = body.refreshToken ?? this.cookie.read(req);
    if (!token) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    return this.cookie.respond(
      req,
      res,
      await this.authService.refresh(token, clientInfo(req)),
      { fromCookie },
    );
  }

  /**
   * Log out of this device (its tokens stop working; the other devices stay
   * signed in). Works with an expired access token too when the refresh
   * cookie is there (from the app's own origins), and always clears the
   * cookie.
   */
  @Public()
  @AllowWithoutTwoFactor()
  @HttpCode(HttpStatus.OK)
  @Post('logout')
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user?: AuthUser,
  ) {
    if (user) {
      this.cookie.clear(res);
      return this.authService.logout(user);
    }
    let refreshToken: string | undefined;
    try {
      refreshToken = this.cookie.read(req);
    } catch {
      refreshToken = undefined; // another site: leave the cookie alone
    }
    if (!refreshToken) {
      throw new UnauthorizedException('Invalid or expired token');
    }
    try {
      return await this.authService.logoutWithRefreshToken(refreshToken);
    } finally {
      this.cookie.clear(res); // the app's own origin: a stale cookie goes too
    }
  }

  /** Log out of every device (all sessions end; this one too) */
  @AllowWithoutTwoFactor()
  @HttpCode(HttpStatus.OK)
  @Post('logout-all')
  logoutAll(
    @CurrentUser('id') userId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.cookie.clear(res);
    return this.authService.logoutEverywhere(userId);
  }

  /** Signed-in devices (`current`: this one), most recently used first */
  @AllowWithoutTwoFactor()
  @Get('sessions')
  sessions(@CurrentUser() user: AuthUser) {
    return this.sessionService.list(user.id, user.sessionId);
  }

  /** Sign one device out (its tokens, live connection and push notifications end) */
  @AllowWithoutTwoFactor()
  @Delete('sessions/:id')
  endSession(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.sessionService.end(userId, id);
  }

  /** Email a 6-digit password reset code */
  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  forgotPassword(@Body() body: EmailDto) {
    return this.authService.forgotPassword(body.email);
  }

  /** Set a new password using the emailed code */
  @Public()
  @Throttle(STRICT)
  @Patch('reset-password')
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(body);
  }

  /** Change password (returns a fresh token pair, other sessions are logged out) */
  @Throttle(STRICT)
  @Patch('change-password')
  async changePassword(
    @CurrentUser('id') userId: string,
    @Body() body: ChangePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.cookie.respond(
      req,
      res,
      await this.authService.changePassword(userId, body, clientInfo(req)),
    );
  }

  /** The email change waiting for its code: `{ pendingEmail, expiresAt }` (nulls when none) */
  @Get('change-email')
  emailChangeStatus(@CurrentUser('id') userId: string) {
    return this.emailChange.status(userId);
  }

  /**
   * Change my email `{ newEmail, password, code? }` (`code` / `recoveryCode`
   * when two-factor authentication is on): a 6-digit code goes to the new address
   */
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @Post('change-email')
  requestEmailChange(
    @CurrentUser('id') userId: string,
    @Body() body: ChangeEmailDto,
  ) {
    return this.emailChange.request(userId, body);
  }

  /**
   * Confirm the new email with the code sent to it. The old address is
   * warned, other sessions end, and this client gets a fresh token pair
   */
  @Throttle(STRICT)
  @Audit('user.email_changed', { target: 'user', targetId: 'actor' })
  @HttpCode(HttpStatus.OK)
  @Post('change-email/confirm')
  async confirmEmailChange(
    @CurrentUser('id') userId: string,
    @Body() body: ConfirmEmailChangeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.cookie.respond(
      req,
      res,
      await this.emailChange.confirm(userId, body.code, clientInfo(req)),
    );
  }

  /** Forget a pending email change */
  @Delete('change-email')
  cancelEmailChange(@CurrentUser('id') userId: string) {
    return this.emailChange.cancel(userId);
  }

  /** Log in / sign up with a Google ID token */
  @Public()
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @Post('google')
  async googleLogin(
    @Body() body: GoogleLoginDto,
    @RequestLocale() locale: Locale,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokensDto | TwoFactorChallengeDto> {
    return this.cookie.respond(
      req,
      res,
      await this.authService.googleLogin(body.idToken, locale, {
        role: body.role,
        client: clientInfo(req),
      }),
    );
  }

  /** Log in / sign up with a GitHub OAuth access token */
  @Public()
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @Post('github')
  async githubLogin(
    @Body() body: GithubLoginDto,
    @RequestLocale() locale: Locale,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokensDto | TwoFactorChallengeDto> {
    return this.cookie.respond(
      req,
      res,
      await this.authService.githubLogin(body.accessToken, locale, {
        role: body.role,
        client: clientInfo(req),
      }),
    );
  }

  // ---------------------------------------------------------------------------
  // Two-factor authentication
  // ---------------------------------------------------------------------------

  /** Second login step: the challenge from /auth/login plus a code (or a recovery code) */
  @Public()
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @Post('2fa/verify')
  async verifyTwoFactor(
    @Body() body: VerifyTwoFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokensDto> {
    return this.cookie.respond(
      req,
      res,
      await this.twoFactor.completeLogin(
        body.challengeToken,
        body,
        clientInfo(req),
      ),
    );
  }

  /** Start: a secret + QR code for the authenticator app (nothing changes until /enable); `password` required when the account has one */
  @AllowWithoutTwoFactor()
  @Throttle(STRICT)
  @Post('2fa/setup')
  setupTwoFactor(
    @CurrentUser('id') userId: string,
    @Body() body: TwoFactorPasswordDto,
  ) {
    return this.twoFactor.setup(userId, body.password);
  }

  /** Turn 2FA on with a first code: returns recovery codes (shown once) and fresh tokens */
  @Audit('user.2fa_enabled', { target: 'user', targetId: 'actor' })
  @AllowWithoutTwoFactor()
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @Post('2fa/enable')
  async enableTwoFactor(
    @CurrentUser('id') userId: string,
    @Body() body: EnableTwoFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.cookie.respond(
      req,
      res,
      await this.twoFactor.enable(
        userId,
        body.code,
        body.password,
        clientInfo(req),
      ),
    );
  }

  /** Turn 2FA off (password + a code). Not allowed for roles that require it. */
  @Audit('user.2fa_disabled', { target: 'user', targetId: 'actor' })
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @Post('2fa/disable')
  disableTwoFactor(
    @CurrentUser('id') userId: string,
    @Body() body: DisableTwoFactorDto,
  ) {
    return this.twoFactor.disable(userId, body);
  }

  /** [Admin] Turn off another user's 2FA (lost device, account recovery): their sessions end */
  @Audit('user.2fa_reset', { target: 'user', targetId: 'userId' })
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Post('2fa/reset/:userId')
  resetTwoFactor(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.twoFactor.adminReset(userId, admin);
  }

  /** New recovery codes (the previous ones stop working) */
  @Audit('user.2fa_recovery_codes_regenerated', {
    target: 'user',
    targetId: 'actor',
  })
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @Post('2fa/recovery-codes')
  regenerateRecoveryCodes(
    @CurrentUser('id') userId: string,
    @Body() body: TwoFactorCodeDto,
  ) {
    return this.twoFactor.regenerateRecoveryCodes(userId, body);
  }
}
