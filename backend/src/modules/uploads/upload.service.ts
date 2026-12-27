import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import {
  v2 as cloudinary,
  UploadApiOptions,
  UploadApiResponse,
} from 'cloudinary';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { createReadStream } from 'fs';
import { unlink } from 'fs/promises';
import { extname } from 'path';
import { In, Repository } from 'typeorm';
import { JobsService } from '../../infra/jobs/jobs.service';
import { attachmentDisposition } from './content-disposition';
import { Upload, UploadPurpose } from './entities/upload.entity';

export type ResourceType = 'image' | 'video' | 'raw';
/** Cloudinary delivery type, or "s3" for files stored in S3 */
export type DeliveryType = 'upload' | 'authenticated' | 's3';

export interface VideoUrls {
  /** Progressive MP4 */
  videoUrl: string;
  /** Adaptive streaming playlist (HLS) */
  hlsUrl: string;
}
export { UploadPurpose };

/** What the storage provider returns for an uploaded file. */
export interface CloudFile {
  secureUrl: string;
  publicId: string;
  bytes: number;
  duration?: number;
}

/** Everything a browser needs to upload a file straight to Cloudinary. */
export interface DirectUpload {
  /** POST multipart/form-data here: the fields below + "file" */
  uploadUrl: string;
  fields: Record<string, string>;
  /** Send it back to attach the uploaded file */
  publicId: string;
  maxBytes: number;
  /** The signature is valid for one hour */
  expiresAt: Date;
}

export interface CloudAsset extends CloudFile {
  format?: string;
}

export interface StoredFile {
  url: string;
  publicId: string;
  resourceType: ResourceType;
  deliveryType: DeliveryType;
  bytes: number;
  duration?: number;
  /** Row in the uploads table */
  uploadId?: string;
}

const LARGE_FILE_BYTES = 90 * 1024 * 1024; // Cloudinary requires chunked upload above ~100MB
// Raw upload-API form of { streaming_profile: 'auto', format: 'm3u8' }: HLS prepared in the background
const HLS_EAGER = 'sp_auto/m3u8';
const SIGNATURE_TTL_SECONDS = 3600; // Cloudinary rejects older signatures
const VIDEO_FORMATS = 'mp4,mov,m4v,webm,mkv,avi,wmv,mpeg,mpg,3gp,flv';
/** `<lessonId>-<uuid>`: the public id shape of direct uploads */
const DIRECT_UPLOAD_ID =
  /\/videos\/[0-9a-f-]{36}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ABANDONED_AFTER_MS = 2 * 3600_000;

/** A stored asset as listed by the provider. */
export interface CloudListing {
  publicId: string;
  createdAt: Date;
}

/**
 * File storage on Cloudinary + an `uploads` audit table.
 * All provider calls go through `pushToCloud` / `removeFromCloud` /
 * `buildVideoUrls`, so tests can
 * swap the provider without touching the bookkeeping logic.
 */
@Injectable()
export class UploadService implements OnModuleInit {
  protected readonly logger = new Logger(UploadService.name);
  protected readonly rootFolder: string;
  protected configured: boolean;
  /** Delivery type used for new lesson videos */
  readonly videoDelivery: DeliveryType;
  private readonly cloudName: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  /** Where Cloudinary reports that a video's HLS rendition is ready */
  private readonly notificationUrl: string;
  private readonly maxVideoBytes: number;
  /** STORAGE_DRIVER=s3: images and documents go to S3 (videos stay on Cloudinary) */
  protected readonly s3: S3Client | null;
  /** Signs download links for browsers (S3_PUBLIC_ENDPOINT, e.g. MinIO behind Docker) */
  private readonly s3Signer: S3Client | null;
  private readonly s3Bucket: string;
  private readonly s3PublicUrl: string;

  constructor(
    config: ConfigService,
    @InjectRepository(Upload) protected readonly uploads: Repository<Upload>,
    private readonly jobs: JobsService,
  ) {
    const cloud_name = config.get<string>('CLOUDINARY_CLOUD_NAME', '');
    const api_key = config.get<string>('CLOUDINARY_API_KEY', '');
    const api_secret = config.get<string>('CLOUDINARY_API_SECRET', '');
    this.cloudName = cloud_name;
    this.apiKey = api_key;
    this.apiSecret = api_secret;
    this.notificationUrl = `${config.get<string>('APP_URL', '')}/${config.get<string>('API_PREFIX', 'api/v1')}/uploads/cloudinary/notifications`;
    this.maxVideoBytes =
      config.get<number>('MAX_VIDEO_SIZE_MB', 500) * 1024 * 1024;
    this.configured = !!(cloud_name && api_key && api_secret);
    this.rootFolder = config.get<string>(
      'CLOUDINARY_ROOT_FOLDER',
      'online-learning-platform',
    );
    this.videoDelivery = config.get<DeliveryType>(
      'CLOUDINARY_VIDEO_DELIVERY',
      'authenticated',
    );
    if (this.configured)
      cloudinary.config({ cloud_name, api_key, api_secret, secure: true });

    this.s3Bucket = config.get<string>('S3_BUCKET', '');
    const region = config.get<string>('S3_REGION', 'us-east-1');
    const endpoint = config.get<string>('S3_ENDPOINT', '') || undefined;
    this.s3PublicUrl = (
      config.get<string>('S3_PUBLIC_URL', '') ||
      (endpoint
        ? `${endpoint}/${this.s3Bucket}`
        : `https://${this.s3Bucket}.s3.${region}.amazonaws.com`)
    ).replace(/\/$/, '');
    const s3Client = (at: string | undefined) =>
      new S3Client({
        region,
        endpoint: at,
        forcePathStyle: config.get<boolean>('S3_FORCE_PATH_STYLE', false),
        credentials: {
          accessKeyId: config.get<string>('S3_ACCESS_KEY_ID', ''),
          secretAccessKey: config.get<string>('S3_SECRET_ACCESS_KEY', ''),
        },
      });
    const useS3 = config.get<string>('STORAGE_DRIVER', 'cloudinary') === 's3';
    const publicEndpoint = config.get<string>('S3_PUBLIC_ENDPOINT', '');
    this.s3 = useS3 ? s3Client(endpoint) : null;
    // A signed URL is bound to its host: sign with the address browsers use.
    this.s3Signer = !useS3
      ? null
      : publicEndpoint && publicEndpoint !== endpoint
        ? s3Client(publicEndpoint)
        : this.s3;
  }

  onModuleInit() {
    this.jobs.every('uploads.cleanup-direct', 3600_000, async () => {
      await this.cleanupAbandonedDirectUploads();
    });
  }

  /**
   * Uploads a multer temp file to Cloudinary (once), records it in `uploads`,
   * and always deletes the temp file afterwards.
   */
  async upload(
    file: Express.Multer.File,
    folder: string,
    meta: {
      uploadedById: string;
      lessonId?: string | null;
      purpose?: UploadPurpose;
      /** Only reachable through signed links (see privateFileUrl) */
      private?: boolean;
    },
  ): Promise<StoredFile> {
    try {
      const resourceType: ResourceType = file.mimetype.startsWith('video/')
        ? 'video'
        : file.mimetype.startsWith('image/')
          ? 'image'
          : 'raw';

      if (this.s3 && resourceType !== 'video') {
        return await this.record(
          file,
          meta,
          await this.storeInS3(file, folder),
        );
      }
      if (!this.configured) {
        throw new ServiceUnavailableException('File storage is not configured');
      }

      // Videos: protected delivery + an HLS rendition prepared in the background.
      const deliveryType: DeliveryType =
        resourceType === 'video'
          ? this.videoDelivery
          : meta.private
            ? 'authenticated'
            : 'upload';
      const result = await this.pushToCloud(file, {
        folder: `${this.rootFolder}/${folder}`,
        resource_type: resourceType,
        type: deliveryType,
        ...(resourceType === 'video' && {
          eager: [{ streaming_profile: 'auto', format: 'm3u8' }],
          eager_async: true,
          notification_url: this.notificationUrl,
        }),
        // Images: never store more than 2000px, re-encoded at an automatic quality.
        ...(resourceType === 'image' && {
          transformation: [
            { width: 2000, height: 2000, crop: 'limit', quality: 'auto' },
          ],
        }),
      });

      return await this.record(file, meta, {
        url: result.secureUrl,
        publicId: result.publicId,
        resourceType,
        deliveryType,
        bytes: result.bytes,
        duration: result.duration,
      });
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error(`Upload failed: ${(error as Error)?.message ?? error}`);
      throw new InternalServerErrorException('File upload failed');
    } finally {
      if (file.path) await unlink(file.path).catch(() => undefined);
    }
  }

  /** Adds the stored file to the uploads table. */
  private async record(
    file: Express.Multer.File,
    meta: {
      uploadedById: string;
      lessonId?: string | null;
      purpose?: UploadPurpose;
    },
    stored: StoredFile,
  ): Promise<StoredFile> {
    const saved = await this.uploads.save(
      this.uploads.create({
        originalName: file.originalname.slice(0, 255),
        publicId: stored.publicId,
        url: stored.url,
        resourceType: stored.resourceType,
        mimeType: file.mimetype,
        size: stored.bytes,
        deliveryType: stored.deliveryType,
        uploadedById: meta.uploadedById,
        lessonId: meta.lessonId ?? null,
        purpose: meta.purpose ?? UploadPurpose.GENERAL,
      }),
    );
    return { ...stored, uploadId: saved.id };
  }

  private async storeInS3(
    file: Express.Multer.File,
    folder: string,
  ): Promise<StoredFile> {
    const key = `${this.rootFolder}/${folder}/${randomUUID()}${extname(file.originalname).toLowerCase().slice(0, 10)}`;
    await this.s3Put(key, file);
    return {
      url: `${this.s3PublicUrl}/${key}`,
      publicId: key,
      resourceType: file.mimetype.startsWith('image/') ? 'image' : 'raw',
      deliveryType: 's3',
      bytes: file.size,
    };
  }

  // ---------------------------------------------------------------------------
  // Direct (browser -> Cloudinary) video uploads
  // ---------------------------------------------------------------------------

  /** Public ids a lesson's directly uploaded videos must start with. */
  lessonVideoPrefix(courseId: string, lessonId: string) {
    return `${this.rootFolder}/lessons/${courseId}/videos/${lessonId}-`;
  }

  /**
   * Signed parameters to upload one lesson video from the browser straight to
   * Cloudinary: large files never go through the API. The public id is part
   * of the signature, so the upload can only land where the server decided;
   * `overwrite: false` stops the signature from being reused to swap the file
   * after it was checked, and only video formats are accepted.
   */
  directVideoUpload(courseId: string, lessonId: string): DirectUpload {
    this.assertConfigured();
    const timestamp = Math.floor(Date.now() / 1000);
    const params = {
      public_id: `${this.lessonVideoPrefix(courseId, lessonId)}${randomUUID()}`,
      timestamp: String(timestamp),
      type: this.videoDelivery,
      eager: HLS_EAGER,
      eager_async: 'true',
      notification_url: this.notificationUrl,
      overwrite: 'false',
      allowed_formats: VIDEO_FORMATS,
    };
    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${this.cloudName}/video/upload`,
      fields: {
        ...params,
        api_key: this.apiKey,
        signature: this.signUploadParams(params),
      },
      publicId: params.public_id,
      maxBytes: this.maxVideoBytes,
      expiresAt: new Date((timestamp + SIGNATURE_TTL_SECONDS) * 1000),
    };
  }

  /**
   * Checks that a directly uploaded video really exists (and isn't too big),
   * then records it like any other upload.
   */
  async registerDirectVideo(
    publicId: string,
    meta: { uploadedById: string; lessonId: string; originalName?: string },
  ): Promise<StoredFile> {
    this.assertConfigured();
    const deliveryType = this.videoDelivery;
    let asset: CloudAsset | null;
    try {
      asset = await this.fetchFromCloud(publicId, 'video', deliveryType);
    } catch (error) {
      this.logger.error(
        `Cloudinary lookup failed for ${publicId}: ${(error as Error).message}`,
      );
      throw new InternalServerErrorException('Could not verify the upload');
    }
    if (!asset) {
      throw new BadRequestException(
        'Video not found in storage: upload it with the signed parameters first',
      );
    }
    if (asset.bytes > this.maxVideoBytes) {
      await this.removeFromCloud(publicId, 'video', deliveryType).catch(
        () => undefined,
      );
      throw new BadRequestException(
        `The video is larger than ${Math.round(this.maxVideoBytes / 1024 / 1024)} MB`,
      );
    }

    const existing = await this.uploads.findOne({
      where: { publicId },
      select: { id: true },
    });
    if (!existing) {
      await this.uploads.save(
        this.uploads.create({
          originalName: (meta.originalName || publicId.split('/').pop()!).slice(
            0,
            255,
          ),
          publicId,
          url: asset.secureUrl,
          resourceType: 'video',
          mimeType: `video/${asset.format ?? 'mp4'}`.slice(0, 100),
          size: asset.bytes,
          deliveryType,
          uploadedById: meta.uploadedById,
          lessonId: meta.lessonId,
          purpose: UploadPurpose.LESSON_VIDEO,
        }),
      );
    }
    return {
      url: asset.secureUrl,
      publicId,
      resourceType: 'video',
      deliveryType,
      bytes: asset.bytes,
      duration: asset.duration,
    };
  }

  /**
   * Maintenance: deletes direct uploads nobody attached to a lesson (the
   * browser uploaded but never called PUT /lessons/:id/video), so signed
   * parameters can't be used to fill the storage. Runs hourly.
   */
  async cleanupAbandonedDirectUploads(now = Date.now()) {
    if (!this.configured) return 0;
    let removed = 0;
    for (const resourceType of ['video', 'raw'] as const) {
      const assets = await this.listCloudAssets(
        `${this.rootFolder}/lessons/`,
        resourceType,
        this.videoDelivery,
      );
      const candidates = assets.filter(
        (a) =>
          DIRECT_UPLOAD_ID.test(a.publicId) &&
          now - a.createdAt.getTime() > ABANDONED_AFTER_MS,
      );
      if (!candidates.length) continue;
      const known = new Set(
        (
          await this.uploads.find({
            where: { publicId: In(candidates.map((c) => c.publicId)) },
            select: { id: true, publicId: true },
          })
        ).map((u) => u.publicId),
      );
      for (const asset of candidates) {
        if (resourceType === 'video' && known.has(asset.publicId)) continue;
        await this.removeFromCloud(
          asset.publicId,
          resourceType,
          this.videoDelivery,
        ).catch((error: Error) =>
          this.logger.warn(
            `Could not delete abandoned upload ${asset.publicId}: ${error.message}`,
          ),
        );
        removed++;
      }
    }
    if (removed) this.logger.log(`Deleted ${removed} abandoned upload(s)`);
    return removed;
  }

  /** Attach an already stored file to a lesson (for the uploads audit table). */
  async linkToLesson(publicId: string, lessonId: string) {
    await this.uploads.update({ publicId }, { lessonId });
  }

  /** Downloadable files attached to a lesson. */
  /**
   * Downloadable files attached to a lesson. Files in S3 are private and get
   * a short-lived signed link (only viewers allowed to open the lesson ask).
   */
  async listLessonResources(lessonId: string) {
    const rows = await this.uploads.find({
      where: { lessonId, purpose: UploadPurpose.LESSON_RESOURCE },
      select: {
        id: true,
        originalName: true,
        url: true,
        publicId: true,
        deliveryType: true,
        mimeType: true,
        size: true,
        createdAt: true,
      },
      order: { createdAt: 'ASC' },
    });
    return Promise.all(
      rows.map(async ({ publicId, deliveryType, ...resource }) => ({
        ...resource,
        url:
          deliveryType === 's3'
            ? await this.s3SignedUrl(publicId, resource.originalName)
            : resource.url,
      })),
    );
  }

  /** Every stored file of a lesson (video + resources), for cleanup. */
  filesForLesson(lessonId: string) {
    return this.filesForLessons([lessonId]);
  }

  filesForLessons(lessonIds: string[]) {
    if (!lessonIds.length) return Promise.resolve([]);
    return this.uploads.find({
      where: { lessonId: In(lessonIds) },
      select: {
        id: true,
        publicId: true,
        resourceType: true,
        deliveryType: true,
      },
    });
  }

  /** Best-effort removal of many stored files. */
  async destroyMany(
    files: { publicId: string; resourceType: string; deliveryType?: string }[],
  ) {
    for (const file of files) {
      await this.destroy(
        file.publicId,
        file.resourceType as ResourceType,
        file.deliveryType as DeliveryType | undefined,
      );
    }
  }

  findLessonResource(lessonId: string, id: string) {
    return this.uploads.findOne({
      where: { id, lessonId, purpose: UploadPurpose.LESSON_RESOURCE },
    });
  }

  /**
   * A download link for a private file (assignment submissions), valid 15
   * minutes on both drivers (S3 presigned URL, Cloudinary signed download
   * URL with an expiry). Only generated for viewers allowed to see the file.
   */
  async privateFileUrl(
    file: Pick<
      Upload,
      'publicId' | 'resourceType' | 'deliveryType' | 'originalName' | 'url'
    >,
  ): Promise<string> {
    if (file.deliveryType === 's3') {
      return this.s3SignedUrl(file.publicId, file.originalName);
    }
    if (file.deliveryType === 'authenticated') {
      return this.buildPrivateUrl(
        file.publicId,
        file.resourceType as ResourceType,
        file.originalName,
      );
    }
    return file.url;
  }

  /**
   * Playback URLs for a lesson video. Authenticated videos get *signed* URLs,
   * generated per request and only for viewers allowed to watch the lesson.
   */
  videoUrls(publicId: string, deliveryType: DeliveryType): VideoUrls {
    return this.buildVideoUrls(publicId, deliveryType);
  }

  /** Best-effort delete; never throws (a dangling asset must not break the request). */
  async destroy(
    publicId: string,
    resourceType: ResourceType = 'image',
    deliveryType?: DeliveryType,
  ) {
    if (!publicId || (!this.configured && !this.s3)) return;
    try {
      const type =
        deliveryType ??
        ((
          await this.uploads.findOne({
            where: { publicId },
            select: { id: true, deliveryType: true },
          })
        )?.deliveryType as DeliveryType | undefined) ??
        'upload';
      if (type === 's3') await this.s3Delete(publicId);
      else await this.removeFromCloud(publicId, resourceType, type);
      await this.uploads.delete({ publicId });
    } catch (error) {
      this.logger.warn(
        `Could not delete ${publicId} from storage: ${(error as Error).message}`,
      );
    }
  }

  private assertConfigured() {
    if (!this.configured) {
      throw new ServiceUnavailableException('File storage is not configured');
    }
  }

  // ---------------------------------------------------------------------------
  // Provider calls (overridden in tests)
  // ---------------------------------------------------------------------------

  protected async s3Put(key: string, file: Express.Multer.File) {
    await this.s3!.send(
      new PutObjectCommand({
        Bucket: this.s3Bucket,
        Key: key,
        Body: createReadStream(file.path),
        ContentLength: file.size,
        ContentType: file.mimetype,
      }),
    );
  }

  protected async s3Delete(key: string) {
    if (!this.s3) throw new Error('S3 is not configured');
    await this.s3.send(
      new DeleteObjectCommand({ Bucket: this.s3Bucket, Key: key }),
    );
  }

  /** A download link valid for 15 minutes. */
  protected s3SignedUrl(key: string, fileName: string) {
    if (!this.s3Signer) throw new Error('S3 is not configured');
    return getSignedUrl(
      this.s3Signer,
      new GetObjectCommand({
        Bucket: this.s3Bucket,
        Key: key,
        ResponseContentDisposition: attachmentDisposition(fileName),
      }),
      { expiresIn: 900 },
    );
  }

  /** Every asset under a prefix (paged, capped at 5 000). */
  protected async listCloudAssets(
    prefix: string,
    resourceType: ResourceType,
    deliveryType: DeliveryType,
  ): Promise<CloudListing[]> {
    const assets: CloudListing[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = (await cloudinary.api.resources({
        type: deliveryType,
        resource_type: resourceType,
        prefix,
        max_results: 500,
        ...(cursor && { next_cursor: cursor }),
      })) as {
        resources: { public_id: string; created_at: string }[];
        next_cursor?: string;
      };
      assets.push(
        ...result.resources.map((r) => ({
          publicId: r.public_id,
          createdAt: new Date(r.created_at),
        })),
      );
      cursor = result.next_cursor;
      if (!cursor) break;
    }
    return assets;
  }

  protected signUploadParams(params: Record<string, string>) {
    return cloudinary.utils.api_sign_request(params, this.apiSecret);
  }

  /**
   * A Cloudinary notification is genuine: `X-Cld-Signature` is the SHA-1 (or
   * SHA-256, per account setting) of body + `X-Cld-Timestamp` + API secret,
   * and it is at most 2 hours old.
   */
  verifyNotification(
    rawBody: Buffer | undefined,
    timestamp: string | undefined,
    signature: string | undefined,
  ) {
    if (!this.apiSecret || !rawBody || !timestamp || !signature) return false;
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(signature)) return false;
    const sentAt = Number(timestamp);
    if (!Number.isFinite(sentAt) || Math.abs(Date.now() / 1000 - sentAt) > 7200)
      return false;
    const expected = createHash(signature.length === 64 ? 'sha256' : 'sha1')
      .update(rawBody.toString('utf8') + timestamp + this.apiSecret)
      .digest();
    return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
  }

  /**
   * Whether the HLS rendition of a video exists yet (null: can't tell, the
   * video is gone or Cloudinary can't be reached; see videoExists).
   */
  async hlsReady(publicId: string, delivery: DeliveryType) {
    try {
      const derived = await this.fetchDerived(publicId, delivery);
      return derived === null
        ? null
        : derived.some((t) => /sp_auto\/m3u8|streaming_profile/.test(t));
    } catch (error) {
      this.logger.warn(
        `Could not check the HLS rendition of ${publicId}: ${(error as Error).message}`,
      );
      return null;
    }
  }

  /** Whether a video is still on Cloudinary (null: Cloudinary can't be reached). */
  async videoExists(publicId: string, delivery: DeliveryType) {
    try {
      return (await this.fetchDerived(publicId, delivery)) !== null;
    } catch {
      return null;
    }
  }

  /** The transformations derived from a video (null when it doesn't exist). */
  protected async fetchDerived(
    publicId: string,
    delivery: DeliveryType,
  ): Promise<string[] | null> {
    try {
      const result = (await cloudinary.api.resource(publicId, {
        resource_type: 'video',
        type: delivery,
      })) as { derived?: { transformation: string }[] };
      return (result.derived ?? []).map((d) => d.transformation);
    } catch (error) {
      const status = (error as { error?: { http_code?: number } }).error
        ?.http_code;
      if (status === 404) return null;
      throw new Error(
        (error as { error?: { message?: string } }).error?.message ??
          String(error),
      );
    }
  }

  /** An uploaded asset, or null when it doesn't exist. */
  protected async fetchFromCloud(
    publicId: string,
    resourceType: ResourceType,
    deliveryType: DeliveryType,
  ): Promise<CloudAsset | null> {
    try {
      const result = (await cloudinary.api.resource(publicId, {
        resource_type: resourceType,
        type: deliveryType,
      })) as UploadApiResponse;
      return {
        secureUrl: result.secure_url,
        publicId: result.public_id,
        bytes: result.bytes,
        duration: result.duration as number | undefined,
        format: result.format,
      };
    } catch (error) {
      const status = (error as { error?: { http_code?: number } }).error
        ?.http_code;
      if (status === 404) return null;
      throw new Error(
        (error as { error?: { message?: string } }).error?.message ??
          String(error),
      );
    }
  }

  protected async pushToCloud(
    file: Express.Multer.File,
    options: UploadApiOptions,
  ): Promise<CloudFile> {
    const result =
      file.size > LARGE_FILE_BYTES
        ? await this.uploadLarge(file.path, {
            ...options,
            chunk_size: 20 * 1024 * 1024,
          })
        : await cloudinary.uploader.upload(file.path, options);
    return {
      secureUrl: result.secure_url,
      publicId: result.public_id,
      bytes: result.bytes,
      duration: result.duration as number | undefined,
    };
  }

  protected async removeFromCloud(
    publicId: string,
    resourceType: ResourceType,
    deliveryType: DeliveryType,
  ) {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      type: deliveryType,
      invalidate: true,
    });
  }

  /** Signed download link that expires (plain signed delivery URLs never do). */
  protected buildPrivateUrl(
    publicId: string,
    resourceType: ResourceType,
    fileName: string,
  ) {
    // Raw public ids keep their extension; images need the format.
    const format =
      resourceType === 'raw'
        ? ''
        : extname(fileName).slice(1).toLowerCase() || 'jpg';
    return cloudinary.utils.private_download_url(publicId, format, {
      resource_type: resourceType,
      type: 'authenticated',
      expires_at: Math.floor(Date.now() / 1000) + 900,
      attachment: true,
    });
  }

  protected buildVideoUrls(
    publicId: string,
    deliveryType: DeliveryType,
  ): VideoUrls {
    const base = {
      resource_type: 'video',
      type: deliveryType,
      secure: true,
      sign_url: deliveryType === 'authenticated',
    };
    return {
      videoUrl: cloudinary.url(publicId, { ...base, format: 'mp4' }),
      hlsUrl: cloudinary.url(publicId, {
        ...base,
        streaming_profile: 'auto',
        format: 'm3u8',
      }),
    };
  }

  private uploadLarge(
    path: string,
    options: UploadApiOptions,
  ): Promise<UploadApiResponse> {
    return new Promise((resolve, reject) => {
      void cloudinary.uploader.upload_large(path, options, (error, result) => {
        if (error) return reject(new Error(error.message));
        if (!result) return reject(new Error('Empty response from Cloudinary'));
        resolve(result);
      });
    });
  }
}
