/**
 * The S3 storage driver against an S3-compatible server.
 * Runs when TEST_S3_ENDPOINT is set, e.g. with moto:
 *   moto_server -p 5055 &
 *   TEST_S3_ENDPOINT=http://localhost:5055 npm run test:integration
 */
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';
import { mkdtemp, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Repository } from 'typeorm';
import { JobsService } from '../../src/infra/jobs/jobs.service';
import {
  Upload,
  UploadPurpose,
} from '../../src/modules/uploads/entities/upload.entity';
import { UploadService } from '../../src/modules/uploads/upload.service';

const endpoint = process.env.TEST_S3_ENDPOINT;
const BUCKET = `lms-test-${Date.now()}`;

(endpoint ? describe : describe.skip)('S3 storage driver (integration)', () => {
  const env: Record<string, unknown> = {
    STORAGE_DRIVER: 's3',
    S3_BUCKET: BUCKET,
    S3_REGION: 'us-east-1',
    S3_ENDPOINT: endpoint,
    S3_FORCE_PATH_STYLE: true,
    S3_ACCESS_KEY_ID: 'test',
    S3_SECRET_ACCESS_KEY: 'test',
    CLOUDINARY_ROOT_FOLDER: 'lms',
  };
  const config = {
    get: (key: string, fallback?: unknown) => env[key] ?? fallback,
  } as ConfigService;
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  });

  /** In-memory stand-in for the uploads table. */
  const rows: Partial<Upload>[] = [];
  const repo = {
    create: (row: Partial<Upload>) => row,
    save: (row: Partial<Upload>) => {
      rows.push({ id: String(rows.length + 1), createdAt: new Date(), ...row });
      return Promise.resolve(row);
    },
    find: () => Promise.resolve(rows),
    findOne: ({ where }: { where: { publicId: string } }) =>
      Promise.resolve(rows.find((r) => r.publicId === where.publicId) ?? null),
    delete: ({ publicId }: { publicId: string }) => {
      rows.splice(
        rows.findIndex((r) => r.publicId === publicId),
        1,
      );
      return Promise.resolve();
    },
  } as unknown as Repository<Upload>;
  const service = new UploadService(config, repo, {} as JobsService);

  const tempFile = async (name: string, content: string, mimetype: string) => {
    const dir = await mkdtemp(join(tmpdir(), 's3-spec-'));
    const path = join(dir, name);
    await writeFile(path, content);
    return {
      path,
      originalname: name,
      mimetype,
      size: Buffer.byteLength(content),
    } as Express.Multer.File;
  };

  beforeAll(async () => {
    await s3.send(new CreateBucketCommand({ Bucket: BUCKET }));
  });

  afterAll(() => s3.destroy());

  it('stores images and documents in the bucket (Cloudinary not needed)', async () => {
    const stored = await service.upload(
      await tempFile('Cover.PNG', 'png-bytes', 'image/png'),
      'images',
      { uploadedById: 'u1' },
    );
    expect(stored).toMatchObject({
      deliveryType: 's3',
      resourceType: 'image',
      bytes: 9,
    });
    expect(stored.publicId).toMatch(/^lms\/images\/[0-9a-f-]{36}\.png$/);
    expect(stored.url).toBe(`${endpoint}/${BUCKET}/${stored.publicId}`);

    const head = await s3.send(
      new HeadObjectCommand({ Bucket: BUCKET, Key: stored.publicId }),
    );
    expect(head.ContentType).toBe('image/png');
    expect(head.ContentLength).toBe(9);
  });

  it('gives lesson resources short-lived signed download links', async () => {
    const stored = await service.upload(
      await tempFile('notes "v2".pdf', '%PDF-1.4 demo', 'application/pdf'),
      'lessons/c1/resources',
      {
        uploadedById: 'u1',
        lessonId: 'l1',
        purpose: UploadPurpose.LESSON_RESOURCE,
      },
    );
    const [, resource] = await service.listLessonResources('l1');
    expect(resource).not.toHaveProperty('publicId');
    const url = new URL(resource.url);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(url.searchParams.get('response-content-disposition')).toBe(
      'attachment; filename="notes _v2_.pdf"',
    );

    const res = await fetch(resource.url);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('%PDF-1.4 demo');

    // Without the signature the object can't be read
    const direct = await fetch(`${endpoint}/${BUCKET}/${stored.publicId}`);
    expect(direct.status).toBe(403);
  });

  it('serves attachments with Arabic names (RFC 5987 file name)', async () => {
    await service.upload(
      await tempFile('ملخص الدرس.pdf', '%PDF-1.4 ar', 'application/pdf'),
      'lessons/c1/resources',
      {
        uploadedById: 'u1',
        lessonId: 'l1',
        purpose: UploadPurpose.LESSON_RESOURCE,
      },
    );
    const resource = (await service.listLessonResources('l1')).find(
      (r) => r.originalName === 'ملخص الدرس.pdf',
    )!;
    const res = await fetch(resource.url);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain(
      `filename*=UTF-8''${encodeURIComponent('ملخص الدرس.pdf')}`,
    );
  });

  it('signs download links for S3_PUBLIC_ENDPOINT when set', async () => {
    const internal = new URL(endpoint!);
    const publicEndpoint = `${internal.protocol}//127.0.0.1:${internal.port}`;
    const publicService = new UploadService(
      {
        get: (key: string, fallback?: unknown) =>
          ({ ...env, S3_PUBLIC_ENDPOINT: publicEndpoint })[key] ?? fallback,
      } as ConfigService,
      repo,
      {} as JobsService,
    );
    const [resource] = await publicService.listLessonResources('l1');
    expect(new URL(resource.url).host).toBe(`127.0.0.1:${internal.port}`);
    expect((await fetch(resource.url)).status).toBe(200);
  });

  it('deletes objects with their record', async () => {
    const key = rows[0].publicId!;
    await service.destroy(key);
    await expect(
      s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key })),
    ).rejects.toMatchObject({ name: 'NoSuchKey' });
    expect(rows.map((r) => r.publicId)).not.toContain(key);
  });
});
