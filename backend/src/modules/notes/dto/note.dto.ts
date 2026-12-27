import { PartialType } from '@nestjs/swagger';
import {
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import { Trim } from 'src/common/validation/transformers';

export class CreateNoteDto {
  @Trim()
  @IsString()
  @Length(1, 2000)
  body: string;

  /** Video lessons: the moment the note is about, in seconds (null: none) */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(86_400)
  positionSeconds?: number | null;
}

export class UpdateNoteDto extends PartialType(CreateNoteDto) {}

export class ListCourseNotesQuery extends PaginationQueryDto {
  /** Words to find in my notes */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;
}
