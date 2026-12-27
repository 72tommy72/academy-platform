import { Locale, LOCALES } from 'src/common/i18n/locale';
import {
  IsEmail,
  IsHexadecimal,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Role } from 'src/common/enums/role.enum';
import { Match } from 'src/common/validation/match.decorator';
import { NormalizeEmail, Trim } from 'src/common/validation/transformers';

/** At least 8 chars (bcrypt uses the first 72 bytes), one letter and one number. */
function StrongPassword(): PropertyDecorator {
  return (target, key) => {
    IsString()(target, key);
    MinLength(8, { message: 'Password must be at least 8 characters' })(
      target,
      key,
    );
    MaxLength(72)(target, key);
    Matches(/[A-Za-z]/, {
      message: 'Password must contain at least one letter',
    })(target, key);
    Matches(/\d/, { message: 'Password must contain at least one number' })(
      target,
      key,
    );
  };
}

export class RegisterDto {
  /** Display name */
  @Trim()
  @IsString()
  @Length(3, 50)
  userName: string;

  /** Stored lowercase */
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(255)
  email: string;

  /** 8-72 chars, at least one letter and one number */
  @StrongPassword()
  password: string;

  /** Admins are never created through public registration */
  @IsOptional()
  @IsIn([Role.STUDENT, Role.INSTRUCTOR])
  role?: Role.STUDENT | Role.INSTRUCTOR = Role.STUDENT;

  /** Language of emails and notifications (default: from Accept-Language) */
  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;
}

export class LoginDto {
  @NormalizeEmail()
  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(72)
  password: string;
}

export class EmailDto {
  @NormalizeEmail()
  @IsEmail()
  email: string;
}

export class ActivateParamsDto {
  /** Token from the activation email link */
  @IsHexadecimal()
  @Length(64, 64)
  token: string;
}

export class ResetPasswordDto {
  @NormalizeEmail()
  @IsEmail()
  email: string;

  /** 6-digit code received by email */
  @Matches(/^\d{6}$/, { message: 'Code must be 6 digits' })
  code: string;

  @StrongPassword()
  newPassword: string;

  @Match('newPassword', { message: 'Passwords do not match' })
  confirmPassword: string;
}

export class ChangePasswordDto {
  /**
   * Required. Accounts created with Google / GitHub that never had a
   * password set their first one with POST /auth/forgot-password.
   */
  @IsOptional()
  @IsString()
  @MaxLength(72)
  currentPassword?: string;

  @StrongPassword()
  newPassword: string;

  @Match('newPassword', { message: 'Passwords do not match' })
  confirmPassword: string;
}

export class RefreshTokenDto {
  /** Omit to use the httpOnly refresh cookie instead (web apps) */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  refreshToken?: string;
}

export class GoogleLoginDto {
  /** ID token from Google Identity Services */
  @IsString()
  @IsNotEmpty()
  idToken: string;

  /** Role of a new account ("I want to teach"); ignored for existing accounts */
  @IsOptional()
  @IsIn([Role.STUDENT, Role.INSTRUCTOR])
  role?: Role.STUDENT | Role.INSTRUCTOR;
}

export class GithubLoginDto {
  /** OAuth access token obtained by the frontend */
  @IsString()
  @IsNotEmpty()
  accessToken: string;

  /** Role of a new account ("I want to teach"); ignored for existing accounts */
  @IsOptional()
  @IsIn([Role.STUDENT, Role.INSTRUCTOR])
  role?: Role.STUDENT | Role.INSTRUCTOR;
}

export class AuthUserDto {
  id: string;
  email: string;
  userName: string;
  role: Role;
}

export class AuthTokensDto {
  accessToken: string;
  /** This device's session (GET /auth/sessions) */
  sessionId: string;
  /** Also set as an httpOnly cookie; left out of the body with `X-Auth-Mode: cookie` */
  refreshToken?: string;
  user: AuthUserDto;
  /** The account's role requires 2FA: set it up before using the API */
  twoFactorSetupRequired?: boolean;
}

/** Login answer for accounts with two-factor authentication on */
export class TwoFactorChallengeDto {
  twoFactorRequired: true;
  /** Send it to POST /auth/2fa/verify with the code (valid 5 minutes) */
  challengeToken: string;
  expiresIn: number;
}

export class TwoFactorCodeDto {
  /** 6 digits from the authenticator app */
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'Code must be 6 digits' })
  code?: string;

  /** A recovery code instead (each one works once) */
  @IsOptional()
  @IsString()
  @Length(10, 20)
  recoveryCode?: string;
}

/** A stolen access token alone must not be enough to take over 2FA. */
export class TwoFactorPasswordDto {
  /** Your password (required when the account has one) */
  @IsOptional()
  @IsString()
  @MaxLength(72)
  password?: string;
}

export class EnableTwoFactorDto extends TwoFactorPasswordDto {
  /** First code from the authenticator app, proving the setup worked */
  @Matches(/^\d{6}$/, { message: 'Code must be 6 digits' })
  code: string;
}

export class VerifyTwoFactorDto extends TwoFactorCodeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  challengeToken: string;
}

export class DisableTwoFactorDto extends TwoFactorCodeDto {
  /** Required when the account has a password */
  @IsOptional()
  @IsString()
  @MaxLength(72)
  password?: string;
}

/** Changing the account's email: proves it's the owner, then a code goes to the new address. */
export class ChangeEmailDto extends TwoFactorCodeDto {
  /** The new address (stored lowercase) */
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(255)
  newEmail: string;

  /** Your password */
  @IsString()
  @MaxLength(72)
  password: string;
}

export class ConfirmEmailChangeDto {
  /** 6-digit code sent to the new address */
  @Matches(/^\d{6}$/, { message: 'Code must be 6 digits' })
  code: string;
}
