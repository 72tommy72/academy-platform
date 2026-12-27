import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError, Method } from 'axios';
import { LiveProvider } from '../entities/live-session.entity';
import {
  CreatedMeeting,
  MeetingDetails,
  MeetingProvider,
} from './meeting-provider';

interface TokenResponse {
  access_token: string;
  expires_in: number;
}

interface MeetingResponse {
  id: number | string;
  join_url: string;
  start_url: string;
}

const TIMEOUT_MS = 10_000;

/** Zoom wants "yyyy-MM-ddTHH:mm:ssZ" (no milliseconds). */
export const zoomTime = (date: Date) =>
  date.toISOString().replace(/\.\d{3}Z$/, 'Z');

/**
 * Zoom meetings through a Server-to-Server OAuth app (Zoom Marketplace →
 * Develop → Server-to-Server OAuth, scopes meeting:write:meeting and
 * meeting:read:meeting, or meeting:write:admin / meeting:read:admin on older
 * apps):
 *   POST https://zoom.us/oauth/token?grant_type=account_credentials
 *   POST/PATCH/DELETE/GET https://api.zoom.us/v2/...meetings
 * Meetings are hosted by ZOOM_USER_ID ("me" = the user who created the app).
 * The join link embeds the passcode, so it is only handed out around the
 * session. The host's start link expires after a couple of hours: a fresh
 * one is fetched whenever the instructor joins.
 */
@Injectable()
export class ZoomProvider implements MeetingProvider {
  readonly kind = LiveProvider.ZOOM;
  private readonly logger = new Logger(ZoomProvider.name);
  private token: { value: string; expiresAt: number } | null = null;

  constructor(private readonly config: ConfigService) {}

  isAvailable() {
    return !!(
      this.config.get<string>('ZOOM_ACCOUNT_ID') &&
      this.config.get<string>('ZOOM_CLIENT_ID') &&
      this.config.get<string>('ZOOM_CLIENT_SECRET')
    );
  }

  async create(details: MeetingDetails): Promise<CreatedMeeting> {
    const user = encodeURIComponent(
      this.config.get<string>('ZOOM_USER_ID') || 'me',
    );
    const meeting = await this.call<MeetingResponse>(
      'POST',
      `/users/${user}/meetings`,
      {
        ...this.body(details),
        settings: {
          join_before_host: false,
          waiting_room: false,
          mute_upon_entry: true,
          host_video: true,
          participant_video: false,
          approval_type: 2, // no registration
        },
      },
    );
    return {
      joinUrl: meeting.join_url,
      hostUrl: meeting.start_url,
      providerMeetingId: String(meeting.id),
    };
  }

  async update(meetingId: string | null, details: MeetingDetails) {
    if (!meetingId) return;
    await this.call('PATCH', `/meetings/${meetingId}`, this.body(details));
  }

  async remove(meetingId: string | null) {
    if (!meetingId) return;
    try {
      await this.call('DELETE', `/meetings/${meetingId}`, undefined, [404]);
    } catch (error) {
      this.logger.warn(
        `Could not delete Zoom meeting ${meetingId}: ${(error as Error).message}`,
      );
    }
  }

  async hostUrl(meetingId: string | null, stored: string | null) {
    if (!meetingId) return stored;
    try {
      const meeting = await this.call<MeetingResponse>(
        'GET',
        `/meetings/${meetingId}`,
      );
      return meeting.start_url;
    } catch {
      return stored;
    }
  }

  // ---------------------------------------------------------------------------

  private body(details: MeetingDetails) {
    return {
      topic: details.title.slice(0, 200),
      type: 2, // scheduled
      start_time: zoomTime(details.startsAt),
      timezone: 'UTC',
      duration: details.durationMinutes,
    };
  }

  /**
   * One API call. An expired token is refreshed once; `ignore` lists HTTP
   * statuses that count as success (e.g. deleting a meeting already gone).
   */
  private async call<T>(
    method: Method,
    path: string,
    data?: unknown,
    ignore: number[] = [],
    retried = false,
  ): Promise<T> {
    const token = await this.accessToken();
    try {
      const res = await axios.request<T>({
        method,
        url: `${this.apiBase()}${path}`,
        data,
        headers: { Authorization: `Bearer ${token}` },
        timeout: TIMEOUT_MS,
      });
      return res.data;
    } catch (error) {
      const status = (error as AxiosError).response?.status;
      if (status && ignore.includes(status)) return undefined as T;
      if (status === 401 && !retried) {
        this.token = null;
        return this.call<T>(method, path, data, ignore, true);
      }
      this.logger.error(
        `Zoom ${method} ${path} failed: ${describe(error as AxiosError)}`,
      );
      throw new BadGatewayException(
        'The meeting provider is unavailable, please try again',
      );
    }
  }

  private async accessToken() {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) {
      return this.token.value;
    }
    try {
      const res = await axios.request<TokenResponse>({
        method: 'POST',
        url: `${this.oauthBase()}/oauth/token`,
        params: {
          grant_type: 'account_credentials',
          account_id: this.config.get<string>('ZOOM_ACCOUNT_ID'),
        },
        auth: {
          username: this.config.get<string>('ZOOM_CLIENT_ID', ''),
          password: this.config.get<string>('ZOOM_CLIENT_SECRET', ''),
        },
        timeout: TIMEOUT_MS,
      });
      this.token = {
        value: res.data.access_token,
        expiresAt: Date.now() + res.data.expires_in * 1000,
      };
      return this.token.value;
    } catch (error) {
      this.logger.error(
        `Zoom authentication failed: ${describe(error as AxiosError)}`,
      );
      throw new BadGatewayException(
        'The meeting provider is unavailable, please try again',
      );
    }
  }

  private apiBase() {
    return this.config
      .get<string>('ZOOM_API_URL', 'https://api.zoom.us/v2')
      .replace(/\/+$/, '');
  }

  private oauthBase() {
    return this.config
      .get<string>('ZOOM_OAUTH_URL', 'https://zoom.us')
      .replace(/\/+$/, '');
  }
}

/** Status and Zoom's error message, never the request (it has the token). */
function describe(error: AxiosError) {
  const body = error.response?.data as { message?: string; reason?: string };
  const detail = body?.message ?? body?.reason ?? error.message;
  return error.response ? `HTTP ${error.response.status}: ${detail}` : detail;
}
