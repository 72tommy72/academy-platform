import { PartialType } from '@nestjs/swagger';
import { IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { Trim } from 'src/common/validation/transformers';

export class CreateCategoryDto {
  @Trim()
  @IsString()
  @Length(2, 100)
  name: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  description?: string;

  /** Arabic label; empty clears it and the English name is used everywhere. */
  @IsOptional()
  @Trim()
  @IsString()
  @Length(2, 100)
  nameAr?: string;
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}
