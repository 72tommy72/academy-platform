import { OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ToBoolean, Trim } from 'src/common/validation/transformers';
import { LessonType } from '../lesson.enums';

// ----- Sections -----

export class CreateSectionDto {
  @Trim()
  @IsString()
  @Length(2, 200)
  title: string;

  /** Position in the course; defaults to the end */
  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;
}

export class UpdateSectionDto extends PartialType(CreateSectionDto) {}

export class SectionOrderDto {
  @IsUUID()
  id: string;

  /** Lessons of this section, in order. A lesson listed here moves into this section. */
  @IsArray()
  @ArrayUnique()
  @IsUUID('all', { each: true })
  lessonIds: string[];
}

/** Full curriculum order in one call (drag & drop friendly). */
export class ReorderCurriculumDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SectionOrderDto)
  sections: SectionOrderDto[];
}

// ----- Lessons (multipart/form-data: fields + optional "video" file) -----

export class CreateLessonDto {
  @Trim()
  @IsString()
  @Length(2, 200)
  title: string;

  @IsOptional()
  @IsEnum(LessonType)
  type?: LessonType = LessonType.VIDEO;

  /** Article body (Markdown) or notes shown under a video */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100_000)
  content?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  isFreePreview?: boolean = false;

  /** Position in the section; defaults to the end */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  order?: number;
}

export class UpdateLessonDto extends PartialType(
  OmitType(CreateLessonDto, ['type'] as const),
) {
  /** Move the lesson to another section of the same course */
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  /** Remove the current video without uploading a new one */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  removeVideo?: boolean;
}

// ----- Progress -----

export class SaveLessonPositionDto {
  /** Current position in the video, in seconds */
  @IsInt()
  @Min(0)
  @Max(24 * 60 * 60)
  positionSeconds: number;
}

export class AttachVideoDto {
  /** `publicId` returned by the upload-url endpoint */
  @IsString()
  @MaxLength(255)
  @Matches(/^[\w\-/]+$/, { message: 'publicId is not valid' })
  publicId: string;

  /** Original file name (shown in the uploads list) */
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(255)
  originalName?: string;
}
