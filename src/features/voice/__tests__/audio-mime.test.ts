import { normaliseAudioMime, pickRecordingMime } from '../audio-mime';

describe('normaliseAudioMime', () => {
  it('strips codec parameters and maps aliases', () => {
    expect(normaliseAudioMime('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(normaliseAudioMime('audio/ogg; codecs=opus')).toBe('audio/ogg');
    expect(normaliseAudioMime('audio/mp4')).toBe('audio/mp4');
    expect(normaliseAudioMime('video/webm')).toBe('audio/webm');
    expect(normaliseAudioMime('audio/x-m4a')).toBe('audio/m4a');
    expect(normaliseAudioMime('AUDIO/WAV')).toBe('audio/wav');
    expect(normaliseAudioMime('audio/mp3')).toBe('audio/mpeg');
  });

  it('rejects what the assistant would not accept', () => {
    expect(normaliseAudioMime('')).toBeNull();
    expect(normaliseAudioMime(undefined)).toBeNull();
    expect(normaliseAudioMime('audio/x-caf')).toBeNull();
    expect(normaliseAudioMime('text/plain')).toBeNull();
  });
});

describe('pickRecordingMime', () => {
  it('prefers Opus in WebM, then Ogg, then MP4', () => {
    expect(pickRecordingMime((t) => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickRecordingMime((t) => t.startsWith('audio/ogg'))).toBe('audio/ogg;codecs=opus');
    expect(pickRecordingMime((t) => t === 'audio/mp4')).toBe('audio/mp4');
  });

  it('lets the browser choose when nothing is supported or the check throws', () => {
    expect(pickRecordingMime(() => false)).toBeNull();
    expect(pickRecordingMime(null)).toBeNull();
    expect(
      pickRecordingMime(() => {
        throw new Error('nope');
      }),
    ).toBeNull();
  });
});
