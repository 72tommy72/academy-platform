import { BadRequestException, Injectable } from '@nestjs/common';
import { LiveProvider } from '../entities/live-session.entity';
import { CreatedMeeting, MeetingProvider } from './meeting-provider';

/**
 * A meeting created elsewhere (Google Meet, Microsoft Teams, a personal Zoom
 * room...): the instructor pastes its link. Nothing to sync.
 */
@Injectable()
export class LinkProvider implements MeetingProvider {
  readonly kind = LiveProvider.LINK;

  isAvailable() {
    return true;
  }

  create(_details: unknown, joinUrl?: string): Promise<CreatedMeeting> {
    if (!joinUrl) {
      throw new BadRequestException(
        'A meeting link (joinUrl) is required for provider "link"',
      );
    }
    return Promise.resolve({ joinUrl, hostUrl: null, providerMeetingId: null });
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
