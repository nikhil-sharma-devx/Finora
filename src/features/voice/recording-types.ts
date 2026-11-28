/** Shared by recording.ts (native) and recording.web.ts, which cannot import each other. */
export interface RecordedClip {
  /** Base64, no data: prefix. */
  data: string;
  mimeType: string;
  bytes: number;
}

export class RecordingTooLargeError extends Error {
  constructor() {
    super('too-big');
    this.name = 'RecordingTooLargeError';
  }
}
