import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { NormalizeEmail, Trim } from 'src/common/validation/transformers';

export class ResendGiftDto {
  /** A corrected address (default: the same one) */
  @IsOptional()
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(255)
  recipientEmail?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @Length(0, 50)
  recipientName?: string;
}

export class GiftCodeDto {
  /** The code from the gift email, e.g. ABCD-EFGH-JKMN-PQRS */
  @Trim()
  @Matches(/^[A-Za-z0-9-]{16,24}$/, { message: 'Invalid gift code' })
  code: string;
}
