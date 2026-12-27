import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JobsService } from 'src/infra/jobs/jobs.service';
import { DeliveryType, UploadService } from '../uploads/upload.service';
import { Lesson } from './entities/lesson.entity';
import { HlsStatus } from './lesson.enums';

/** Body of a Cloudinary "eager" notification (the parts used here). */
export interface CloudinaryNotification {
  notification_type?: string;
  public_id?: string;
  eager?: { status?: string; transformation?: string }[];
}

/** Videos checked per run when notifications don't arrive. */
const CHECK_BATCH = 20;
/** Still no HLS rendition a day after the upload: it failed. */
const GIVE_UP_MS = 24 * 3600_000;

/**
 * Follows the HLS rendition Cloudinary prepares in the background for each
 * lesson video: its notification (webhook) marks the lesson ready or
 * failed; a periodic check covers notifications that never arrive (e.g.
 * APP_URL not reachable from the internet).
 */
@Injectable()
export class VideoProcessingService implements OnModuleInit {
  private readonly logger = new Logger(VideoProcessingService.name);

  constructor(
    @InjectRepository(Lesson) private readonly lessons: Repository<Lesson>,
    private readonly uploads: UploadService,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit() {
    this.jobs.every('lessons.check-hls', 10 * 60_000, async () => {
      await this.checkPending();
    });
  }

  /** Cloudinary finished (or failed) a video's eager transformations. */
  async handleNotification(body: CloudinaryNotification) {
    if (body.notification_type !== 'eager' || !body.public_id) {
      return { received: true };
    }
    const failed = (body.eager ?? []).some((e) => e.status === 'failed');
    const { affected } = await this.lessons.update(
      { publicId: body.public_id },
      { hlsStatus: failed ? HlsStatus.FAILED : HlsStatus.READY },
    );
    if (failed) {
      this.logger.warn(`HLS rendition failed for ${body.public_id}`);
    }
    return { received: true, updated: affected ?? 0 };
  }

  /**
   * Videos still processing after 5 minutes: ask Cloudinary directly, the
   * least recently checked first (so a stuck video never blocks the
   * others). Gone from Cloudinary, or still not ready after a day: failed.
   */
  async checkPending() {
    const pending = await this.lessons
      .createQueryBuilder('l')
      .select(['l.id', 'l.publicId', 'l.videoDelivery', 'l.updatedAt'])
      .where('l.hlsStatus = :processing', { processing: HlsStatus.PROCESSING })
      .andWhere(`l.updatedAt < now() - interval '5 minutes'`)
      .andWhere(
        `(l.hlsCheckedAt IS NULL OR l.hlsCheckedAt < now() - interval '10 minutes')`,
      )
      .orderBy('l.hlsCheckedAt', 'ASC', 'NULLS FIRST')
      .addOrderBy('l.updatedAt', 'ASC')
      .limit(CHECK_BATCH)
      .getMany();
    let ready = 0;
    let failed = 0;
    for (const lesson of pending) {
      if (!lesson.publicId) continue;
      const done = await this.uploads.hlsReady(
        lesson.publicId,
        lesson.videoDelivery as DeliveryType,
      );
      const stale = Date.now() - lesson.updatedAt.getTime() > GIVE_UP_MS;
      const status =
        done === true
          ? HlsStatus.READY
          : done === false && stale
            ? HlsStatus.FAILED
            : done === null && (await this.gone(lesson))
              ? HlsStatus.FAILED
              : null;
      // Only while it's still the same video and still processing.
      await this.lessons
        .createQueryBuilder()
        .update()
        .set({
          hlsCheckedAt: () => 'now()',
          // A check alone isn't an edit (updatedAt dates the upload here)
          ...(status
            ? { hlsStatus: status }
            : { updatedAt: () => '"updatedAt"' }),
        })
        .where(
          'id = :id AND "publicId" = :publicId AND "hlsStatus" = :processing',
          {
            id: lesson.id,
            publicId: lesson.publicId,
            processing: HlsStatus.PROCESSING,
          },
        )
        .execute();
      if (status === HlsStatus.READY) ready++;
      if (status === HlsStatus.FAILED) failed++;
    }
    return { checked: pending.length, ready, failed };
  }

  /** hlsReady answered null: the video is gone (not a network error)? */
  private async gone(lesson: Lesson) {
    return (
      (await this.uploads.videoExists(
        lesson.publicId!,
        lesson.videoDelivery as DeliveryType,
      )) === false
    );
  }
}
