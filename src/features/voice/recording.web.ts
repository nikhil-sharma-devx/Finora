/**
 * Reading a finished voice clip, web version. expo-audio records with the
 * browser's MediaRecorder and hands back a blob: URL, not a file, so the clip
 * is fetched as a Blob and base64-encoded with FileReader. The Blob's own type
 * is what the browser really produced (WebM/Opus on Chrome and Firefox, MP4/AAC
 * on older Safari), so that is what the assistant is told.
 */
import { normaliseAudioMime, pickRecordingMime } from './audio-mime';
import { RecordingTooLargeError, type RecordedClip } from './recording-types';

export { RecordingTooLargeError, type RecordedClip } from './recording-types';

/** Asked of MediaRecorder; a browser that cannot do it falls back to its own default, which readRecording reports. */
export const WEB_RECORDING_MIME: string | undefined =
  pickRecordingMime(typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function' ? (t) => MediaRecorder.isTypeSupported(t) : null) ??
  undefined;

export function microphoneUnavailableReason(): string | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'Voice entry is not available here.';
  // Browsers only expose the microphone to https:// pages (and localhost).
  if (window.isSecureContext === false) {
    return 'Voice entry needs a secure connection. Open Finora over https:// (or on localhost) to use the microphone.';
  }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    return 'This browser cannot record audio. Try a recent version of Chrome, Edge, Firefox or Safari.';
  }
  return null;
}

export const MICROPHONE_DENIED_MESSAGE =
  'Finora could not use your microphone. Allow microphone access for this site (the icon next to the address bar), check a microphone is connected, then try again.';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read-failed'));
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : '';
      // "data:audio/webm;codecs=opus;base64,AAAA..." -> "AAAA..."
      const comma = url.indexOf(',');
      resolve(comma >= 0 ? url.slice(comma + 1) : '');
    };
    reader.readAsDataURL(blob);
  });
}

export async function readRecording(uri: string, maxBytes: number): Promise<RecordedClip> {
  const blob = await (await fetch(uri)).blob();
  if (blob.size > maxBytes) throw new RecordingTooLargeError();
  const mimeType = normaliseAudioMime(blob.type) ?? normaliseAudioMime(WEB_RECORDING_MIME);
  if (!mimeType) throw new Error('unsupported-format');
  const data = await blobToBase64(blob);
  if (!data) throw new Error('read-failed');
  return { data, mimeType, bytes: blob.size };
}

export function discardRecording(uri: string | null): void {
  if (uri?.startsWith('blob:')) URL.revokeObjectURL(uri);
}
