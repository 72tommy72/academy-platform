import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsUUID,
} from 'class-validator';

export class AddToCartDto {
  /** A course… */
  @IsOptional()
  @IsUUID()
  courseId?: string;

  /** …or a bundle (exactly one of the two) */
  @IsOptional()
  @IsUUID()
  bundleId?: string;
}

/** What a visitor put in the cart before logging in. */
export class MergeCartDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  courseIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  bundleIds?: string[];
}
