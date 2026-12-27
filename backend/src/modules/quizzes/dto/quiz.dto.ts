import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Trim } from 'src/common/validation/transformers';

export class QuizQuestionInputDto {
  @Trim()
  @IsString()
  @Length(3, 2000)
  prompt: string;

  /** 2 to 10 answer choices */
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(1, 500, { each: true })
  options: string[];

  /** Indexes (0-based) of the correct options; more than one = multiple choice */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(9, { each: true })
  correct: number[];

  /** Shown to the student after answering */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  explanation?: string;
}

/** Replaces the whole quiz of a lesson. */
export class SetQuizDto {
  /** Minimum score (0-100) to pass; defaults to 70 */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  passingScore?: number = 70;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => QuizQuestionInputDto)
  questions: QuizQuestionInputDto[];
}

export class QuizAnswerDto {
  @IsUUID()
  questionId: string;

  /** Chosen option ids ("a", "b", ...) */
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 2, { each: true })
  optionIds: string[];
}

export class SubmitAttemptDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => QuizAnswerDto)
  answers: QuizAnswerDto[];
}
