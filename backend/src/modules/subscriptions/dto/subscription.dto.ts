import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsISO4217CurrencyCode,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from 'src/common/validation/transformers';
import { PlanInterval } from '../entities/subscription-plan.entity';

export class CreatePlanDto {
  @Trim()
  @IsString()
  @Length(2, 100)
  name: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  description?: string;

  /** month or year: how long one purchase lasts */
  @IsEnum(PlanInterval)
  interval: PlanInterval;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  price: number;

  @IsOptional()
  @IsISO4217CurrencyCode()
  currency?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Price and interval are frozen once sold: create a new plan instead */
export class UpdatePlanDto extends PartialType(CreatePlanDto) {}
