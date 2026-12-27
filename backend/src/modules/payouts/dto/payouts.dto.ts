import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsISO4217CurrencyCode,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import { Trim } from 'src/common/validation/transformers';
import { PayoutMethod, PayoutStatus } from '../payouts.enums';

const upper = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  );

/** Where to receive payouts. Method-specific formats are checked by the service. */
export class PayoutAccountDto {
  @IsEnum(PayoutMethod)
  method: PayoutMethod;

  /** Account holder name, as registered at the bank / wallet */
  @IsString()
  @Trim()
  @Length(3, 100)
  accountName: string;

  /** IBAN or account number (bank), InstaPay address, or wallet phone number */
  @IsString()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s+/g, '') : value,
  )
  @Length(5, 64)
  accountNumber: string;

  /** Required for bank transfers */
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(100)
  bankName?: string;
}

export class RequestPayoutDto {
  /** Balance to withdraw (default EGP) */
  @IsOptional()
  @upper()
  @IsISO4217CurrencyCode()
  currency?: string = 'EGP';
}

export class PayPayoutDto {
  /** Transfer reference from the bank / wallet */
  @IsString()
  @Trim()
  @Length(3, 100)
  reference: string;

  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(1000)
  note?: string;
}

export class RejectPayoutDto {
  /** Shown to the instructor */
  @IsString()
  @Trim()
  @Length(5, 1000)
  reason: string;
}

export class ListPayoutsQuery extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(PayoutStatus)
  status?: PayoutStatus;

  @IsOptional()
  @IsUUID()
  instructorId?: string;
}
