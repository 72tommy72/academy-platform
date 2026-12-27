import { PartialType, PickType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import { ToBoolean, Trim } from 'src/common/validation/transformers';

export class CreateQuestionDto {
  @Trim()
  @IsString()
  @Length(5, 200)
  title: string;

  @Trim()
  @IsString()
  @Length(10, 10_000)
  body: string;

  /** Optional: the lesson the question is about */
  @IsOptional()
  @IsUUID()
  lessonId?: string;
}

export class UpdateQuestionDto extends PartialType(
  PickType(CreateQuestionDto, ['title', 'body'] as const),
) {}

export class CreateAnswerDto {
  @Trim()
  @IsString()
  @Length(2, 10_000)
  body: string;
}

export class ListQuestionsQuery extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  lessonId?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  /** Only unresolved (true) or resolved (false) questions */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  unresolved?: boolean;

  /** Open questions without an answer from the instructor yet */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  unanswered?: boolean;
}
