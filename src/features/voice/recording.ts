/**
 * Reading a finished voice clip, native version: expo-audio writes an .m4a
 * file to the cache directory. The web version (recording.web.ts) reads the
 * blob URL the browser's MediaRecorder produced instead.
 */
import { File } from 'expo-file-system';

import { RecordingTooLargeError, type RecordedClip } from './recording-types';

export { RecordingTooLargeError, type RecordedClip } from './recording-types';

/** Ignored on native, where the recording options pick AAC in MPEG-4. */
export const WEB_RECORDING_MIME: string | undefined = undefined;

/** Why the microphone cannot be used here at all, or null. Native: always usable (permission is asked separately). */
export function microphoneUnavailableReason(): string | null {
  return null;
}

/** Shown when the microphone permission is refused. */
export const MICROPHONE_DENIED_MESSAGE = 'Finora needs microphone access to hear you.';

export async function readRecording(uri: string, maxBytes: number): Promise<RecordedClip> {
  const file = new File(uri);
  const bytes = file.size ?? 0;
  if (bytes > maxBytes) throw new RecordingTooLargeError();
  return { data: await file.base64(), mimeType: 'audio/m4a', bytes };
}

export function discardRecording(uri: string | null): void {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The OS clears the cache directory eventually anyway.
  }
}
