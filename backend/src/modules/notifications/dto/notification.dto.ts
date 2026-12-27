import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import { ToBoolean, Trim } from 'src/common/validation/transformers';
import { PushPlatform } from '../entities/push-device.entity';

/** Admin-only: send a manual notification to a user */
export class CreateNotificationDto {
  @IsUUID()
  userId: string;

  @Trim()
  @IsString()
  @Length(1, 200)
  title: string;

  @Trim()
  @IsString()
  @Length(1, 5000)
  message: string;
}

export class ListNotificationsQuery extends PaginationQueryDto {
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  unreadOnly?: boolean = false;
}

export class RegisterDeviceDto {
  /** Firebase Cloud Messaging registration token of this device */
  @IsString()
  @Length(20, 512)
  token: string;

  @IsEnum(PushPlatform)
  platform: PushPlatform;
}

export class UnregisterDeviceDto {
  @IsString()
  @Length(20, 512)
  token: string;
}

class PushSwitches {
  @IsOptional() @IsBoolean() courses?: boolean;
  @IsOptional() @IsBoolean() purchases?: boolean;
  @IsOptional() @IsBoolean() earnings?: boolean;
  @IsOptional() @IsBoolean() admin?: boolean;
}

class EmailSwitches {
  @IsOptional() @IsBoolean() courses?: boolean;
  @IsOptional() @IsBoolean() purchases?: boolean;
}

export class UpdateNotificationSettingsDto {
  /** Pushes to phones per category (the in-app inbox always gets everything) */
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => PushSwitches)
  push?: PushSwitches;

  /** Optional emails; security and money emails are always sent */
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => EmailSwitches)
  email?: EmailSwitches;
}
