export enum LessonType {
  /** Video uploaded to Cloudinary (+ optional notes in `content`) */
  VIDEO = 'video',
  /** Text lesson, `content` is Markdown */
  ARTICLE = 'article',
  /** Multiple-choice quiz; `content` holds optional instructions */
  QUIZ = 'quiz',
  /** Work the student hands in (text, link, file) for the instructor to review; `content` holds the instructions */
  ASSIGNMENT = 'assignment',
}

/** Cloudinary delivery type of a lesson video */
export enum VideoDelivery {
  /** Public URL (videos uploaded before protected delivery existed) */
  PUBLIC = 'upload',
  /** Only reachable through signed URLs generated for allowed viewers */
  AUTHENTICATED = 'authenticated',
}

/** State of a lesson video's HLS (adaptive streaming) rendition */
export enum HlsStatus {
  /** Cloudinary is preparing it: play the MP4 meanwhile */
  PROCESSING = 'processing',
  READY = 'ready',
  FAILED = 'failed',
}
