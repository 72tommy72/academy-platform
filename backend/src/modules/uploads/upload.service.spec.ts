import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdtemp, stat, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { v2 as cloudinary } from 'cloudinary';
import { In, Repository } from 'typeorm';
import { JobsService } from '../../infra/jobs/jobs.service';
import { Upload } from './entities/upload.entity';
import {
  CloudListing,
  DeliveryType,
  ResourceType,
  UploadService,
} from './upload.service';

describe('UploadService', () => {
  const config = {
    get: (_k: string, fallback?: unknown) => fallback,
  } as ConfigService;
  const repo = {
    save: jest.fn(),
    create: jest.fn(),
  } as unknown as Repository<Upload>;
  const jobs = { every: jest.fn() } as unknown as JobsService;

  it('answers 503 when storage is not configured and still removes the temp file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'upload-spec-'));
    const path = join(dir, 'file.pdf');
    await writeFile(path, 'x');

    const service = new UploadService(config, repo, jobs);
    await expect(
      service.upload(
        {
          path,
          size: 1,
          mimetype: 'application/pdf',
          originalname: 'f.pdf',
        } as Express.Multer.File,
        'docs',
        { uploadedById: 'u1' },
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(stat(path)).rejects.toThrow(); // deleted
  });

  it('destroy() is a no-op without storage configured', async () => {
    const service = new UploadService(config, repo, jobs);
    await expect(service.destroy('some/id')).resolves.toBeUndefined();
  });

  describe('with Cloudinary configured', () => {
    const env: Record<string, unknown> = {
      CLOUDINARY_CLOUD_NAME: 'demo',
      CLOUDINARY_API_KEY: '1234',
      CLOUDINARY_API_SECRET: 'shh',
    };
    const configured = {
      get: (k: string, fallback?: unknown) => env[k] ?? fallback,
    } as ConfigService;
    const lessonId = '11111111-2222-3333-4444-555555555555';
    const courseId = '99999999-8888-7777-6666-555555555555';

    it('gives private files a signed download link that expires in 15 minutes', async () => {
      const service = new UploadService(configured, repo, jobs);
      const now = Math.floor(Date.now() / 1000);
      const url = new URL(
        await service.privateFileUrl({
          publicId: 'online-learning-platform/assignments/c/l/abc.pdf',
          resourceType: 'raw',
          deliveryType: 'authenticated',
          originalName: 'report.pdf',
          url: 'https://res.cloudinary.com/demo/raw/authenticated/abc.pdf',
        }),
      );
      expect(url.origin + url.pathname).toBe(
        'https://api.cloudinary.com/v1_1/demo/raw/download',
      );
      expect(url.searchParams.get('type')).toBe('authenticated');
      expect(url.searchParams.get('signature')).toEqual(expect.any(String));
      const expiresAt = Number(url.searchParams.get('expires_at'));
      expect(expiresAt).toBeGreaterThanOrEqual(now + 899);
      expect(expiresAt).toBeLessThanOrEqual(now + 901);
    });

    /** Cloudinary API calls replaced by an in-memory listing. */
    class ListingUploadService extends UploadService {
      listing: CloudListing[] = [];
      removed: string[] = [];
      protected listCloudAssets(
        _prefix: string,
        resourceType: ResourceType,
      ): Promise<CloudListing[]> {
        return Promise.resolve(resourceType === 'video' ? this.listing : []);
      }
      protected removeFromCloud(
        publicId: string,
        _type: ResourceType,
        _delivery: DeliveryType,
      ): Promise<void> {
        this.removed.push(publicId);
        return Promise.resolve();
      }
    }

    it('signs exactly the parameters the browser sends', () => {
      const service = new UploadService(configured, repo, jobs);
      const upload = service.directVideoUpload(courseId, lessonId);
      const { signature, api_key, ...signed } = upload.fields;

      expect(upload.uploadUrl).toBe(
        'https://api.cloudinary.com/v1_1/demo/video/upload',
      );
      expect(api_key).toBe('1234');
      expect(signed).toMatchObject({
        type: 'authenticated',
        overwrite: 'false',
        allowed_formats: expect.stringContaining('mp4') as string,
      });
      expect(signature).toBe(cloudinary.utils.api_sign_request(signed, 'shh'));
      expect(
        upload.publicId.startsWith(
          service.lessonVideoPrefix(courseId, lessonId),
        ),
      ).toBe(true);
    });

    it('deletes direct uploads nobody attached after two hours', async () => {
      const attached = `online-learning-platform/lessons/${courseId}/videos/${lessonId}-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee`;
      const abandoned = `online-learning-platform/lessons/${courseId}/videos/${lessonId}-ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee`;
      const fresh = `online-learning-platform/lessons/${courseId}/videos/${lessonId}-00000000-bbbb-cccc-dddd-eeeeeeeeeeee`;
      const serverUpload = `online-learning-platform/lessons/${courseId}/abc123`;
      const now = Date.parse('2026-09-24T12:00:00Z');
      const hoursAgo = (h: number) => new Date(now - h * 3600_000);

      const find = jest.fn().mockResolvedValue([{ publicId: attached }]);
      const service = new ListingUploadService(
        configured,
        { find } as unknown as Repository<Upload>,
        jobs,
      );
      service.listing = [
        { publicId: attached, createdAt: hoursAgo(5) },
        { publicId: abandoned, createdAt: hoursAgo(3) },
        { publicId: fresh, createdAt: hoursAgo(1) },
        { publicId: serverUpload, createdAt: hoursAgo(9) },
      ];

      await expect(service.cleanupAbandonedDirectUploads(now)).resolves.toBe(1);
      expect(service.removed).toEqual([abandoned]);
      expect(find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { publicId: In([attached, abandoned]) },
        }),
      );
    });
  });
});
