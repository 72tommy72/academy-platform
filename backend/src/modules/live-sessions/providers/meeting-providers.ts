import { BadRequestException, Injectable } from '@nestjs/common';
import { LiveProvider } from '../entities/live-session.entity';
import { JitsiProvider } from './jitsi.provider';
import { LinkProvider } from './link.provider';
import { MeetingProvider } from './meeting-provider';
import { ZoomProvider } from './zoom.provider';

/** Picks the provider of a session. */
@Injectable()
export class MeetingProviders {
  private readonly all: Record<LiveProvider, MeetingProvider>;

  constructor(link: LinkProvider, jitsi: JitsiProvider, zoom: ZoomProvider) {
    this.all = { link, jitsi, zoom };
  }

  /** Zoom when its API is configured, otherwise an automatic Jitsi room. */
  defaultKind(): LiveProvider {
    return this.all.zoom.isAvailable() ? LiveProvider.ZOOM : LiveProvider.JITSI;
  }

  /** Providers new sessions can use on this platform. */
  available(): LiveProvider[] {
    return (Object.keys(this.all) as LiveProvider[]).filter((kind) =>
      this.all[kind].isAvailable(),
    );
  }

  /** For a new meeting: the provider must be configured. */
  forNewMeeting(kind: LiveProvider): MeetingProvider {
    const provider = this.all[kind];
    if (!provider.isAvailable()) {
      throw new BadRequestException(
        `The "${kind}" provider is not configured on this platform`,
      );
    }
    return provider;
  }

  /** For an existing meeting. */
  of(kind: LiveProvider): MeetingProvider {
    return this.all[kind];
  }
}
