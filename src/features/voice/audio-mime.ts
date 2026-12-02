/**
 * MIME types for voice clips. Browsers report what MediaRecorder actually
 * produced, often with codec parameters ("audio/webm;codecs=opus"); the
 * assistant function accepts the bare container types below.
 */

/** Types the assistant function accepts (see supabase/functions/assistant/prompts.ts). */
export const ACCEPTED_AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/m4a', 'audio/aac', 'audio/wav', 'audio/mpeg'] as const;

/**
 * What to ask the browser's MediaRecorder for, best first: Opus in WebM
 * (Chrome, Edge, Firefox, recent Safari), Opus in Ogg (Firefox), then AAC in
 * MP4 (older Safari).
 */
export const WEB_RECORDING_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4', 'audio/aac'] as const;

const ALIASES: Record<string, string> = {
  'video/webm': 'audio/webm', // an audio-only stream labelled by its container
  'video/mp4': 'audio/mp4',
  'audio/x-m4a': 'audio/m4a',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/mp3': 'audio/mpeg',
};

/** "audio/webm;codecs=opus" -> "audio/webm"; null if the assistant would reject it. */
export function normaliseAudioMime(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const base = raw.split(';')[0].trim().toLowerCase();
  const type = ALIASES[base] ?? base;
  return (ACCEPTED_AUDIO_TYPES as readonly string[]).includes(type) ? type : null;
}

/** The first candidate the browser can record, or null to let it choose. */
export function pickRecordingMime(isTypeSupported: ((type: string) => boolean) | null): string | null {
  if (!isTypeSupported) return null;
  for (const type of WEB_RECORDING_CANDIDATES) {
    try {
      if (isTypeSupported(type)) return type;
    } catch {
      // Some browsers throw instead of returning false.
    }
  }
  return null;
}
