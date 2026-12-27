import { PartialType } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import { Trim } from 'src/common/validation/transformers';

export class CreateAnnouncementDto {
  @Trim()
  @IsString()
  @Length(3, 200)
  title: string;

  /** Plain text (line breaks kept) */
  @Trim()
  @IsString()
  @Length(10, 5000)
  body: string;
}

/** Editing never notifies the students again. */
export class UpdateAnnouncementDto extends PartialType(CreateAnnouncementDto) {}
