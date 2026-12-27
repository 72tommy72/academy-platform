import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  mixin,
  NestInterceptor,
  Type,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import { randomUUID } from 'crypto';
import { diskStorage } from 'multer';
import { tmpdir } from 'os';
import { extname } from 'path';
import { Observable } from 'rxjs';

const MB = 1024 * 1024;

export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const DOCUMENT_MIME_TYPES = ['application/pdf'];
export const VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
];

/** What students can hand in for an assignment */
export const SUBMISSION_MIME_TYPES = [
  ...DOCUMENT_MIME_TYPES,
  ...IMAGE_MIME_TYPES,
  'application/zip',
  'application/x-zip-compressed',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];

export type UploadKind =
  | 'image'
  | 'avatar'
  | 'video'
  | 'resource'
  | 'submission';

/**
 * Files are streamed to the OS temp dir (not kept in RAM) and removed
 * by TempFileCleanupInterceptor / UploadService once handled.
 */
const tempDiskStorage = diskStorage({
  destination: tmpdir(),
  filename: (_req, file, cb) =>
    cb(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
});

const mimeFilter =
  (allowed: string[]): MulterOptions['fileFilter'] =>
  (_req, file, cb) => {
    if (!allowed.includes(file.mimetype)) {
      return cb(
        new BadRequestException(
          `Unsupported file type. Allowed: ${allowed.join(', ')}`,
        ),
        false,
      );
    }
    cb(null, true);
  };

export const buildUploadOptions = (
  kind: UploadKind,
  config: ConfigService,
): MulterOptions => {
  const settings: Record<UploadKind, [string[], number]> = {
    image: [
      [...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES],
      config.get<number>('MAX_IMAGE_SIZE_MB', 5),
    ],
    avatar: [IMAGE_MIME_TYPES, config.get<number>('MAX_IMAGE_SIZE_MB', 5)],
    video: [VIDEO_MIME_TYPES, config.get<number>('MAX_VIDEO_SIZE_MB', 500)],
    resource: [
      [...DOCUMENT_MIME_TYPES, ...IMAGE_MIME_TYPES],
      config.get<number>('MAX_RESOURCE_SIZE_MB', 20),
    ],
    submission: [
      SUBMISSION_MIME_TYPES,
      config.get<number>('MAX_SUBMISSION_SIZE_MB', 25),
    ],
  };
  const [mimeTypes, sizeMb] = settings[kind];
  return {
    storage: tempDiskStorage,
    fileFilter: mimeFilter(mimeTypes),
    limits: { fileSize: sizeMb * MB, files: 1 },
  };
};

/**
 * Like FileInterceptor(field), but type/size limits come from ConfigService
 * (decorator arguments are evaluated before .env is loaded).
 *
 *   @UseInterceptors(UploadInterceptor('video', 'video'))
 */
export function UploadInterceptor(
  field: string,
  kind: UploadKind,
): Type<NestInterceptor> {
  @Injectable()
  class ConfiguredUploadInterceptor implements NestInterceptor {
    private readonly delegate: NestInterceptor;

    constructor(config: ConfigService) {
      const Interceptor = FileInterceptor(
        field,
        buildUploadOptions(kind, config),
      );
      this.delegate = new Interceptor();
    }

    intercept(
      context: ExecutionContext,
      next: CallHandler,
    ): Observable<unknown> | Promise<Observable<unknown>> {
      return this.delegate.intercept(context, next);
    }
  }
  return mixin(ConfiguredUploadInterceptor);
}
