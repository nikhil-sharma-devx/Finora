import * as Haptics from 'expo-haptics';
import Mic from 'lucide-react-native/icons/mic';
import { Pressable } from 'react-native';

import { useTheme } from '@/ui/theme';

/**
 * Round microphone button. The mic glyph is imported directly (one icon, one
 * import, like src/ui/icon.tsx) until "mic" is registered in the shared icon set.
 */
export function MicGlyph({ size = 20, color }: { size?: number; color: string }) {
  return <Mic size={size} color={color} strokeWidth={2} />;
}

export function VoiceButton({
  onPress,
  label = 'Add by voice',
  size = 40,
  variant = 'soft',
}: {
  onPress: () => void;
  label?: string;
  size?: number;
  variant?: 'soft' | 'primary' | 'plain';
}) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.primary : variant === 'soft' ? t.surfaceAlt : 'transparent';
  const fg = variant === 'primary' ? t.onPrimary : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: bg },
        pressed && { opacity: 0.7 },
      ]}>
      <MicGlyph size={size * 0.48} color={fg} />
    </Pressable>
  );
}
