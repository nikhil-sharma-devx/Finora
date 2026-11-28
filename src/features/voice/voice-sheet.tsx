/**
 * Voice entry: records a short clip with expo-audio, sends it to the
 * assistant Edge Function (mode "voice") and hands the returned drafts to the
 * caller, which opens them in the normal transaction form for confirmation.
 *
 * Works on Android, iOS and the web. On the web expo-audio uses the browser's
 * MediaRecorder and returns a blob: URL; ./recording.web.ts reads that and
 * reports the format the browser actually produced.
 */
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, StyleSheet, View } from 'react-native';

import { AssistantError, invokeAssistant } from '@/features/ask/assistant-client';
import type { AssistantContext } from '@/features/ask/assistant-context';
import { Icon } from '@/ui/icon';
import { Button, Text } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { space, useTheme } from '@/ui/theme';

import { sanitizeDrafts, type TxDraft } from './drafts';
import {
  discardRecording,
  MICROPHONE_DENIED_MESSAGE,
  microphoneUnavailableReason,
  readRecording,
  RecordingTooLargeError,
  WEB_RECORDING_MIME,
} from './recording';
import { MicGlyph } from './voice-button';
import { withAppLockPaused } from '@/features/lock/lock-pause';

/** Hard cap on a clip, matching the Edge Function. */
export const MAX_VOICE_SECONDS = 60;
const MIN_VOICE_MS = 600;
/**
 * 60 s at 32 kbps is ~240 KB; Safari may ignore the bit rate (~1 MB a minute
 * at its default). Its base64 (4/3 larger) stays under the function's 1.5 MB cap.
 */
const MAX_FILE_BYTES = 1_100_000;

/** Speech-quality mono AAC in an .m4a container: small uploads, plenty for recognition. */
const VOICE_RECORDING: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  isMeteringEnabled: true,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM },
  // Passed to MediaRecorder; an unsupported type is ignored and the browser picks its own.
  web: { mimeType: WEB_RECORDING_MIME, bitsPerSecond: 32000 },
};
const IS_WEB = Platform.OS === 'web';

const EXAMPLES = ['“Chai 20 and metro 40 from cash”', '“Got salary 85,000 yesterday”', '“Swiggy dinner 640 on my HDFC card”'];

type Phase =
  | { name: 'starting' }
  | { name: 'recording' }
  | { name: 'thinking' }
  | { name: 'empty'; heard: string }
  | { name: 'error'; message: string };

export function VoiceSheet({
  visible,
  context,
  onClose,
  onDrafts,
}: {
  visible: boolean;
  /** Category and account names for the assistant; the sheet waits until it is ready. */
  context: AssistantContext | null;
  onClose: () => void;
  onDrafts: (drafts: TxDraft[], heard: string) => void;
}) {
  return (
    <Sheet visible={visible} title="Add by voice" onClose={onClose}>
      {/* Mounted only while open, so the recorder (and microphone) exist only then. */}
      {visible && context && <VoiceRecorder context={context} onClose={onClose} onDrafts={onDrafts} />}
    </Sheet>
  );
}

function formatSeconds(ms: number): string {
  const s = Math.min(Math.floor(ms / 1000), MAX_VOICE_SECONDS);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function VoiceRecorder({
  context,
  onClose,
  onDrafts,
}: {
  context: AssistantContext;
  onClose: () => void;
  onDrafts: (drafts: TxDraft[], heard: string) => void;
}) {
  const t = useTheme();
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const state = useAudioRecorderState(recorder, 120);
  const [phase, setPhase] = useState<Phase>({ name: 'starting' });
  const startedAt = useRef(0);
  const limitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const busy = useRef(false);

  async function start() {
    if (busy.current) return;
    busy.current = true;
    try {
      // Web: no microphone outside https:// or in browsers without MediaRecorder; say why instead of "denied".
      const unavailable = microphoneUnavailableReason();
      if (unavailable) {
        if (alive.current) setPhase({ name: 'error', message: unavailable });
        return;
      }
      const permission = await withAppLockPaused(() => requestRecordingPermissionsAsync());
      if (!permission.granted) {
        busy.current = false;
        if (!alive.current) return;
        setPhase({ name: 'error', message: MICROPHONE_DENIED_MESSAGE });
        // Browsers have no settings deep link; the message explains where to allow it.
        if (!permission.canAskAgain && !IS_WEB) {
          Alert.alert('Microphone is off', 'Allow microphone access for Finora in Settings to add by voice.', [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => void Linking.openSettings() },
          ]);
        }
        return;
      }
      if (!IS_WEB) await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!alive.current) return;
      recorder.record({ forDuration: MAX_VOICE_SECONDS });
      startedAt.current = Date.now();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setPhase({ name: 'recording' });
      // The recorder stops itself at the limit; this sends what was said.
      limitTimer.current = setTimeout(() => void finish(true), MAX_VOICE_SECONDS * 1000 + 250);
    } catch (e) {
      // Web: getUserMedia rejects with NotAllowedError / NotFoundError when access is blocked or there is no mic.
      const name = e instanceof Error ? e.name : '';
      const message =
        name === 'NotAllowedError' || name === 'SecurityError'
          ? MICROPHONE_DENIED_MESSAGE
          : name === 'NotFoundError'
            ? 'No microphone was found. Connect one and try again.'
            : 'The microphone could not start. Try again.';
      if (alive.current) setPhase({ name: 'error', message });
    } finally {
      busy.current = false;
    }
  }

  async function stopRecorder(): Promise<string | null> {
    if (limitTimer.current) clearTimeout(limitTimer.current);
    limitTimer.current = null;
    try {
      if (recorder.isRecording) await recorder.stop();
      return recorder.uri;
    } catch {
      // Already stopped (time limit reached) or already released (sheet closed).
      return null;
    } finally {
      // Give the audio session back, so later sounds don't play through the earpiece on iOS.
      if (!IS_WEB) setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    }
  }

  async function finish(send: boolean) {
    if (busy.current) return;
    busy.current = true;
    const durationMs = Math.min(Date.now() - startedAt.current, MAX_VOICE_SECONDS * 1000);
    const uri = await stopRecorder();
    try {
      if (!send || !alive.current) return;
      if (!uri || durationMs < MIN_VOICE_MS) {
        setPhase({ name: 'error', message: 'That was too short. Tap the mic and say the amount and what it was for.' });
        return;
      }
      setPhase({ name: 'thinking' });
      const clip = await readRecording(uri, MAX_FILE_BYTES);
      discardRecording(uri);
      const answer = (await invokeAssistant({
        mode: 'voice',
        context,
        audio: { data: clip.data, mimeType: clip.mimeType, durationMs: Math.max(durationMs, 1) },
      })) as { heard?: unknown; drafts?: unknown } | null;
      if (!alive.current) return;
      const drafts = sanitizeDrafts(answer?.drafts, context);
      const heard = typeof answer?.heard === 'string' ? answer.heard.slice(0, 200) : '';
      if (drafts.length === 0) {
        setPhase({ name: 'empty', heard });
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onDrafts(drafts, heard);
    } catch (e) {
      if (!alive.current) return;
      const message =
        e instanceof AssistantError
          ? e.message
          : e instanceof RecordingTooLargeError
            ? 'That recording is too long. Keep it under a minute.'
            : e instanceof Error && e.message === 'unsupported-format'
              ? 'This browser recorded audio in a format Finora cannot read. Try Chrome, Edge, Firefox or Safari.'
              : 'Something went wrong. Please try again.';
      setPhase({ name: 'error', message });
    } finally {
      discardRecording(uri);
      busy.current = false;
    }
  }

  // Start listening as soon as the sheet opens; stop and discard if it closes mid-recording.
  useEffect(() => {
    alive.current = true;
    void Promise.resolve().then(start);
    return () => {
      alive.current = false;
      if (limitTimer.current) clearTimeout(limitTimer.current);
      void stopRecorder().then(discardRecording);
    };
    // Runs once per opening; start/stop read the latest recorder through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase.name === 'thinking' || phase.name === 'starting') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={t.primary} size="large" />
        <Text tone="muted" center>
          {phase.name === 'thinking' ? 'Understanding what you said…' : 'Getting the microphone ready…'}
        </Text>
      </View>
    );
  }

  if (phase.name === 'error' || phase.name === 'empty') {
    return (
      <View style={styles.center}>
        <View style={[styles.badge, { backgroundColor: t.expenseSoft }]}>
          <Icon name="circle-alert" size={28} color={t.expense} />
        </View>
        <Text variant="headline" center>
          {phase.name === 'empty' ? 'No amounts heard' : 'Could not add by voice'}
        </Text>
        <Text tone="muted" center>
          {phase.name === 'empty'
            ? phase.heard
              ? `I heard “${phase.heard}”, but no amount. Try again with the amount, e.g. “Lunch 250”.`
              : 'Nothing about money was heard. Try again, closer to the phone.'
            : phase.message}
        </Text>
        <View style={styles.actions}>
          <Button title="Close" variant="secondary" onPress={onClose} style={styles.flex} />
          <Button
            title="Try again"
            onPress={() => {
              setPhase({ name: 'starting' });
              void start();
            }}
            style={styles.flex}
          />
        </View>
      </View>
    );
  }

  // Recording: the ring grows with the voice level.
  const level = state.metering === undefined ? 0 : Math.max(0, Math.min(1, (state.metering + 50) / 50));
  const elapsed = state.durationMillis;
  const nearLimit = elapsed > (MAX_VOICE_SECONDS - 10) * 1000;
  return (
    <View style={styles.center}>
      <View style={styles.micWrap}>
        <View
          style={[
            styles.ring,
            { backgroundColor: t.primarySoft, transform: [{ scale: 1 + level * 0.45 }] },
          ]}
        />
        <View style={[styles.mic, { backgroundColor: t.primary }]} accessibilityLabel="Listening">
          <MicGlyph size={34} color={t.onPrimary} />
        </View>
      </View>
      <Text variant="headline" tabular color={nearLimit ? t.warning : undefined} accessibilityLiveRegion="polite">
        Listening · {formatSeconds(elapsed)}
      </Text>
      <Text tone="muted" center>
        Say what you spent or received. You can add several at once.
      </Text>
      <View style={styles.examples}>
        {EXAMPLES.map((e) => (
          <Text key={e} variant="caption" tone="subtle" center>
            {e}
          </Text>
        ))}
      </View>
      <View style={styles.actions}>
        <Button title="Cancel" variant="secondary" onPress={() => void finish(false).then(onClose)} style={styles.flex} />
        <Button title="Done" icon="check" onPress={() => void finish(true)} style={styles.flex} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center', gap: space.md, paddingVertical: space.lg },
  micWrap: { width: 132, height: 132, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  ring: { position: 'absolute', width: 104, height: 104, borderRadius: 52 },
  mic: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  badge: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  examples: { gap: 2 },
  actions: { flexDirection: 'row', gap: space.md, alignSelf: 'stretch', marginTop: space.sm },
});
