import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  RawBodyRequest,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { Public } from 'src/common/decorators/auth.decorators';
import { UploadService } from '../uploads/upload.service';
import {
  CloudinaryNotification,
  VideoProcessingService,
} from './video-processing.service';

/** Cloudinary notifications (signed with the API secret). */
@ApiExcludeController()
@Controller('uploads/cloudinary')
export class MediaWebhookController {
  constructor(
    private readonly uploads: UploadService,
    private readonly videos: VideoProcessingService,
  ) {}

  @Public()
  @SkipThrottle()
  @HttpCode(HttpStatus.OK)
  @Post('notifications')
  notify(
    @Req() req: RawBodyRequest<Request>,
    @Body() body: CloudinaryNotification,
    @Headers('x-cld-timestamp') timestamp?: string,
    @Headers('x-cld-signature') signature?: string,
  ) {
    if (!this.uploads.verifyNotification(req.rawBody, timestamp, signature)) {
      throw new UnauthorizedException('Invalid signature');
    }
    return this.videos.handleNotification(body);
  }
}
