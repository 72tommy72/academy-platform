import { BadGatewayException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError, AxiosRequestConfig, AxiosResponse } from 'axios';
import { ZoomProvider, zoomTime } from './zoom.provider';

const config = new ConfigService({
  ZOOM_ACCOUNT_ID: 'acc_1',
  ZOOM_CLIENT_ID: 'client_1',
  ZOOM_CLIENT_SECRET: 'secret_1',
  ZOOM_USER_ID: 'host@school.test',
});
const details = {
  title: 'Office hours',
  startsAt: new Date('2026-10-01T18:00:00.000Z'),
  durationMinutes: 60,
};

const httpError = (status: number, message = 'nope') =>
  Object.assign(new AxiosError(message), {
    response: { status, data: { message } } as AxiosResponse,
  });

describe('ZoomProvider', () => {
  let request: jest.SpyInstance;
  let calls: AxiosRequestConfig[];

  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  /** Replies in order; the token call is answered automatically. */
  const serve = (...replies: unknown[]) => {
    calls = [];
    let tokens = 0;
    request = jest
      .spyOn(axios, 'request')
      .mockImplementation((cfg: AxiosRequestConfig) => {
        calls.push(cfg);
        if (cfg.url?.endsWith('/oauth/token')) {
          tokens++;
          return Promise.resolve({
            data: { access_token: `token-${tokens}`, expires_in: 3600 },
          });
        }
        const reply = replies.shift();
        return reply instanceof Error
          ? Promise.reject(reply)
          : Promise.resolve({ data: reply });
      });
  };
  afterEach(() => request?.mockRestore());

  it('is available only with all three keys', () => {
    expect(new ZoomProvider(config).isAvailable()).toBe(true);
    expect(
      new ZoomProvider(
        new ConfigService({ ZOOM_ACCOUNT_ID: 'a' }),
      ).isAvailable(),
    ).toBe(false);
  });

  it('creates a scheduled meeting with an account-credentials token', async () => {
    serve({
      id: 8123,
      join_url: 'https://zoom.us/j/8123?pwd=x',
      start_url: 'https://zoom.us/s/8123?zak=y',
    });
    const zoom = new ZoomProvider(config);
    await expect(zoom.create(details)).resolves.toEqual({
      joinUrl: 'https://zoom.us/j/8123?pwd=x',
      hostUrl: 'https://zoom.us/s/8123?zak=y',
      providerMeetingId: '8123',
    });
    const [token, create] = calls;
    expect(token).toMatchObject({
      method: 'POST',
      url: 'https://zoom.us/oauth/token',
      params: { grant_type: 'account_credentials', account_id: 'acc_1' },
      auth: { username: 'client_1', password: 'secret_1' },
    });
    expect(create).toMatchObject({
      method: 'POST',
      url: 'https://api.zoom.us/v2/users/host%40school.test/meetings',
      headers: { Authorization: 'Bearer token-1' },
      data: {
        topic: 'Office hours',
        type: 2,
        start_time: '2026-10-01T18:00:00Z',
        timezone: 'UTC',
        duration: 60,
      },
    });
  });

  it('reuses the token until it expires', async () => {
    serve({ id: 1, join_url: 'j', start_url: 's' }, {});
    const zoom = new ZoomProvider(config);
    await zoom.create(details);
    await zoom.update('1', { ...details, durationMinutes: 90 });
    expect(calls.filter((c) => c.url?.endsWith('/oauth/token'))).toHaveLength(
      1,
    );
    expect(calls[2]).toMatchObject({
      method: 'PATCH',
      url: 'https://api.zoom.us/v2/meetings/1',
      data: { duration: 90 },
    });
  });

  it('gets a new token once when Zoom answers 401', async () => {
    serve(httpError(401, 'Invalid access token'), {
      id: 2,
      join_url: 'j',
      start_url: 's',
    });
    const zoom = new ZoomProvider(config);
    await expect(zoom.create(details)).resolves.toMatchObject({
      providerMeetingId: '2',
    });
    expect(calls.filter((c) => c.url?.endsWith('/oauth/token'))).toHaveLength(
      2,
    );
    expect(calls[3].headers).toEqual({ Authorization: 'Bearer token-2' });
  });

  it('turns Zoom errors into 502 without leaking the token', async () => {
    serve(httpError(400, 'Invalid field'));
    const error = await new ZoomProvider(config)
      .create(details)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadGatewayException);
    expect(JSON.stringify(error)).not.toContain('token-1');
  });

  it('treats a meeting that is already gone as deleted, and never throws', async () => {
    serve(httpError(404, 'Meeting does not exist'), httpError(500));
    const zoom = new ZoomProvider(config);
    await expect(zoom.remove('77')).resolves.toBeUndefined();
    expect(calls[1]).toMatchObject({
      method: 'DELETE',
      url: 'https://api.zoom.us/v2/meetings/77',
    });
    await expect(zoom.remove('78')).resolves.toBeUndefined();
  });

  it('fetches a fresh host link, falling back to the stored one', async () => {
    serve({ start_url: 'https://zoom.us/s/9?zak=fresh' }, httpError(503));
    const zoom = new ZoomProvider(config);
    await expect(zoom.hostUrl('9', 'old')).resolves.toBe(
      'https://zoom.us/s/9?zak=fresh',
    );
    await expect(zoom.hostUrl('9', 'old')).resolves.toBe('old');
  });

  it('formats times the way Zoom wants them', () => {
    expect(zoomTime(new Date('2026-01-02T03:04:05.678Z'))).toBe(
      '2026-01-02T03:04:05Z',
    );
  });
});
