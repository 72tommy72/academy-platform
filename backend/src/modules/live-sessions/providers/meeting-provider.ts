import { LiveProvider } from '../entities/live-session.entity';

/** What a meeting is created or updated from. */
export interface MeetingDetails {
  title: string;
  startsAt: Date;
  durationMinutes: number;
}

export interface CreatedMeeting {
  /** Link given to participants */
  joinUrl: string;
  /** Host link, when the provider has a separate one */
  hostUrl: string | null;
  /** The provider's id, to update or delete the meeting later */
  providerMeetingId: string | null;
}

/** Where live sessions happen. */
export interface MeetingProvider {
  readonly kind: LiveProvider;

  /** Configured on this platform (new sessions can use it) */
  isAvailable(): boolean;

  /** `joinUrl`: the link pasted by the instructor (provider "link") */
  create(details: MeetingDetails, joinUrl?: string): Promise<CreatedMeeting>;

  /** Keep the provider's meeting in sync with a reschedule / rename. */
  update(meetingId: string | null, details: MeetingDetails): Promise<void>;

  /** Delete the provider's meeting. Best effort: never throws. */
  remove(meetingId: string | null): Promise<void>;

  /** Host link for the instructor right now (Zoom start links expire). */
  hostUrl(
    meetingId: string | null,
    stored: string | null,
  ): Promise<string | null>;
}
