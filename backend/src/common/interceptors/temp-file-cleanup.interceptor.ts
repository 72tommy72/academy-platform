import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { unlink } from 'fs/promises';
import { Observable, finalize } from 'rxjs';

/**
 * Multer writes uploads to the OS temp dir. This makes sure the temp file is
 * removed whatever happens next (validation error, 403, exception, success).
 */
@Injectable()
export class TempFileCleanupInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<{
      file?: Express.Multer.File;
      files?: Express.Multer.File[] | Record<string, Express.Multer.File[]>;
    }>();
    return next.handle().pipe(
      finalize(() => {
        const files: Express.Multer.File[] = [
          ...(req.file ? [req.file] : []),
          ...(Array.isArray(req.files)
            ? req.files
            : Object.values(req.files ?? {}).flat()),
        ] as Express.Multer.File[];
        for (const f of files)
          if (f?.path) unlink(f.path).catch(() => undefined);
      }),
    );
  }
}
