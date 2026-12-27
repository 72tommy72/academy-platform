import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { toSlug } from 'src/common/slug';
import { LiveProvider } from '../entities/live-session.entity';
import {
  CreatedMeeting,
  MeetingDetails,
  MeetingProvider,
} from './meeting-provider';

/**
 * Jitsi Meet: a room is just a URL, so nothing is called. The room name ends
 * with 96 random bits: only people given the link can find the room.
 *
 * JITSI_BASE_URL defaults to the public meet.jit.si, where the first person
 * in a room has to sign in to start it; a self-hosted Jitsi (or 8x8 JaaS)
 * removes that step.
 */
@Injectable()
export class JitsiProvider implements MeetingProvider {
  readonly kind = LiveProvider.JITSI;

  constructor(private readonly config: ConfigService) {}

  isAvailable() {
    return true;
  }

  create(details: MeetingDetails): Promise<CreatedMeeting> {
    const base = this.config
      .get<string>('JITSI_BASE_URL', 'https://meet.jit.si')
      .replace(/\/+$/, '');
    // Latin letters only in the room name: some clients mangle others.
    const name = toSlug(details.title, 40)
      .replace(/[^a-z0-9-]/g, '')
      .replace(/-{2,}/g, '-')
      .replace(/^-|-$/g, '');
    const room = `${name ? `${name}-` : ''}${randomBytes(12).toString('hex')}`;
    return Promise.resolve({
      joinUrl: `${base}/${room}`,
      hostUrl: null,
      providerMeetingId: null,
    });
  }

  update() {
    return Promise.resolve();
  }

  remove() {
    return Promise.resolve();
  }

  hostUrl() {
    return Promise.resolve(null);
  }
}
