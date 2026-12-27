import { PartialType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDate,
  IsEmail,
  IsEnum,
  IsISO4217CurrencyCode,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsTimeZone,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinDate,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import {
  NormalizeEmail,
  ToBoolean,
  Trim,
} from 'src/common/validation/transformers';
import { CouponType, OrderStatus, PaymentProvider } from '../commerce.enums';

const upper = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  );

// ----- Checkout -----

export class QuoteDto {
  /** Courses in the cart (with bundleIds: at least one of the two) */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  courseIds?: string[];

  /** Bundles in the cart: their price is split across their courses */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  bundleIds?: string[];

  @IsOptional()
  @upper()
  @Matches(/^[A-Z0-9_-]{3,40}$/, { message: 'Invalid coupon code' })
  couponCode?: string;

  /** Price it as a gift (what you already own doesn't matter); checkout uses `gift` */
  @IsOptional()
  @IsBoolean()
  asGift?: boolean;
}

/** Buying for someone else: they get an email with a code to redeem. */
export class GiftDto {
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(255)
  recipientEmail: string;

  /** How to greet them in the email */
  @IsOptional()
  @Trim()
  @IsString()
  @Length(1, 50)
  recipientName?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  message?: string;
}

export class CheckoutDto extends QuoteDto {
  /** A gift for someone else (single courses only, no bundles) */
  @IsOptional()
  @ValidateNested()
  @Type(() => GiftDto)
  gift?: GiftDto;

  /** Needed by the payment provider if the profile has no phone number */
  @IsOptional()
  @Trim()
  @Matches(/^\+?[0-9 ]{7,20}$/, { message: 'Invalid phone number' })
  phone?: string;

  /** Payment method (GET /payments/providers); default: the first one enabled */
  @IsOptional()
  @IsEnum(PaymentProvider)
  provider?: PaymentProvider;

  /**
   * Referral code the buyer arrived with (?ref=CODE). An unknown or
   * ineligible code is ignored: it never blocks the purchase.
   */
  @IsOptional()
  @upper()
  @Matches(/^[A-Z0-9]{4,20}$/, { message: 'Invalid referral code' })
  affiliateCode?: string;
}

/** Buy one period (month or year) of a subscription plan */
export class PlanCheckoutDto {
  @IsUUID()
  planId: string;

  @IsOptional()
  @Trim()
  @Matches(/^\+?[0-9 ]{7,20}$/, { message: 'Invalid phone number' })
  phone?: string;

  @IsOptional()
  @IsEnum(PaymentProvider)
  provider?: PaymentProvider;
}

export class ListOrdersQuery extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;
}

export class AdminListOrdersQuery extends ListOrdersQuery {
  /** Orders of one buyer */
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsEnum(PaymentProvider)
  provider?: PaymentProvider;

  /** Order reference (the first characters of its id, e.g. 3F2A9C1B), or the buyer's email / name */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  /** Orders flagged for an admin (paid twice, course deleted meanwhile, amount mismatch...) */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  needsAttention?: boolean;

  /** Refunds accepted by the provider but not settled yet */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  refundPending?: boolean;
}

export class ResolveAttentionDto {
  /** What was done about it (kept in the audit log) */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ReceiptQuery {
  /** IANA time zone of the dates on the receipt, e.g. `Africa/Cairo` (default UTC) */
  @IsOptional()
  @IsTimeZone()
  tz?: string;
}

// ----- Coupons -----

export class CreateCouponDto {
  /** Letters, digits, - and _ (stored uppercase) */
  @upper()
  @Matches(/^[A-Z0-9_-]{3,40}$/, {
    message: 'code must be 3-40 letters, digits, - or _',
  })
  code: string;

  @IsEnum(CouponType)
  type: CouponType;

  /** Percentage (0.01-100) or fixed amount; the 100% cap is checked by the service */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1_000_000)
  value: number;

  /** Required for fixed coupons */
  @ValidateIf((o: CreateCouponDto) => o.type === CouponType.FIXED)
  @IsISO4217CurrencyCode()
  currency?: string;

  /**
   * One course. Omitted: every course of the instructor creating it (for an
   * admin: a site-wide coupon)
   */
  @IsOptional()
  @IsUUID()
  courseId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxRedemptions?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  @MinDate(() => new Date(), { message: 'expiresAt must be in the future' })
  expiresAt?: Date;
}

export class UpdateCouponDto extends PartialType(
  PickType(CreateCouponDto, ['maxRedemptions', 'expiresAt'] as const),
) {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListCouponsQuery extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  courseId?: string;
}

// ----- Refunds -----

export class RefundOrderDto {
  /** Why the order is refunded (shown to admins, kept on the order) */
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(500)
  reason?: string;

  /**
   * Only record the refund: the money was already returned outside the API
   * (Paymob dashboard, bank transfer). Default: refund through the provider.
   */
  @IsOptional()
  @IsBoolean()
  manual?: boolean = false;
}

// ----- Wishlist -----

export class AddToWishlistDto {
  @IsUUID()
  courseId: string;
}

// ----- Dev payment simulator -----

export class FakePaymentQuery {
  @IsOptional()
  @IsString()
  @Matches(/^(success|failure)$/)
  result?: 'success' | 'failure' = 'success';
}
