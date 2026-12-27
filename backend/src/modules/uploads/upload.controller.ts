import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { UploadInterceptor } from 'src/modules/uploads/upload.interceptor';
import { UploadService } from './upload.service';

@ApiTags('Uploads')
@Controller('uploads')
export class UploadController {
  constructor(private readonly uploadService: UploadService) {}

  /**
   * Upload an image (jpg/png/webp) or a PDF, e.g. a course thumbnail.
   * Returns the Cloudinary URL to put in `thumbnail`.
   * Lesson videos are uploaded through the lessons endpoints instead.
   */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Post()
  @UseInterceptors(UploadInterceptor('file', 'image'))
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser('id') userId: string,
  ) {
    if (!file)
      throw new BadRequestException('A file is required (field name: "file")');
    const folder = file.mimetype === 'application/pdf' ? 'documents' : 'images';
    const stored = await this.uploadService.upload(file, folder, {
      uploadedById: userId,
    });
    return {
      url: stored.url,
      publicId: stored.publicId,
      resourceType: stored.resourceType,
    };
  }
}
