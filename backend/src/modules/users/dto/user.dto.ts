import { Locale, LOCALES } from 'src/common/i18n/locale';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Role } from 'src/common/enums/role.enum';
import { PaginationQueryDto } from 'src/common/pagination';
import {
  NormalizeEmail,
  ToBoolean,
  Trim,
} from 'src/common/validation/transformers';

export class UpdateProfileDto {
  @IsOptional()
  @Trim()
  @IsString()
  @Length(3, 50)
  userName?: string;

  /** Send null or "" to clear */
  @IsOptional()
  @Trim()
  @ValidateIf((_, v) => v !== null && v !== '')
  @Matches(/^\+?[0-9 ]{7,20}$/, { message: 'Invalid phone number' })
  phone?: string | null;

  /** Short bio shown on the instructor profile. Send null or "" to clear */
  @IsOptional()
  @Trim()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  bio?: string | null;

  /** Language of emails and notifications */
  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;
}

export class UpdateRoleDto {
  @IsEnum(Role)
  role: Role;
}

export class ListUsersQuery extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  /** Matches email or user name */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  /** [Admin] Deleted accounts only */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  deleted?: boolean;

  /** Only suspended (true) or active (false) accounts */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  suspended?: boolean;
}

export class SuspendUserDto {
  /** Emailed to the user and shown to admins */
  @Trim()
  @IsString()
  @Length(5, 1000)
  reason: string;
}

export class AdminChangeEmailDto {
  /** The new address (stored lowercase); the person proved to you they own it */
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(255)
  email: string;

  /** Why (kept in the audit log), e.g. the support ticket */
  @Trim()
  @IsString()
  @Length(5, 500)
  reason: string;
}

export class DeleteAccountDto {
  /** Current password (not needed for Google/GitHub-only accounts) */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  password?: string;
}
