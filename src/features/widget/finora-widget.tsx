/**
 * The home-screen widget's layout, drawn with react-native-android-widget
 * primitives (not React Native views: it is rendered to Android RemoteViews).
 * Only import this module on Android builds that include the library.
 *
 * v1.4 expanded this from a single "+ Add" button to three one-tap tiles:
 * Cash (quick cash sheet), Repeat (clone last entry), and Add (full form).
 * These three cover the vast majority of daily logging without opening the
 * app's UI first.
 */
import { FlexWidget, TextWidget, type HexColor } from 'react-native-android-widget';

import {
  ADD_TRANSACTION_URI,
  isTallWidget,
  QUICK_CASH_URI,
  QUICK_REPEAT_URI,
  widgetColors,
  type WidgetContent,
} from './widget-format';

interface Props {
  content: WidgetContent;
  scheme: 'light' | 'dark';
  heightDp: number;
}

const hex = (color: string) => color as HexColor;

function Stat({ label, value, colors }: { label: string; value: string; colors: ReturnType<typeof widgetColors> }) {
  return (
    <FlexWidget style={{ flex: 1, flexDirection: 'column', justifyContent: 'center' }}>
      <TextWidget text={label} maxLines={1} style={{ fontSize: 12, color: hex(colors.textMuted), fontWeight: '500' }} />
      <TextWidget
        text={value}
        maxLines={1}
        truncate="END"
        style={{ fontSize: 20, color: hex(colors.text), fontWeight: '700', marginTop: 2 }}
      />
    </FlexWidget>
  );
}

/**
 * A tile button: tight padding, 44dp tall to stay comfortably tappable even
 * on a cramped widget size. Primary (Add) is filled; the others are soft so
 * the primary keeps the eye.
 */
function Tile({
  label,
  uri,
  colors,
  variant,
}: {
  label: string;
  uri: string;
  colors: ReturnType<typeof widgetColors>;
  variant: 'primary' | 'soft';
}) {
  const bg = variant === 'primary' ? hex(colors.primary) : hex(colors.surface);
  const fg = variant === 'primary' ? hex(colors.onPrimary) : hex(colors.text);
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri }}
      accessibilityLabel={label}
      style={{
        height: 44,
        flex: 1,
        paddingHorizontal: 10,
        borderRadius: 22,
        backgroundColor: bg,
        borderWidth: variant === 'soft' ? 1 : 0,
        borderColor: hex(colors.border),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <TextWidget text={label} maxLines={1} style={{ fontSize: 14, fontWeight: '700', color: fg }} />
    </FlexWidget>
  );
}

export function FinoraWidget({ content, scheme, heightDp }: Props) {
  const colors = widgetColors(scheme);
  const tall = isTallWidget(heightDp);
  const stats = (
    <FlexWidget style={{ flex: 1, flexDirection: 'row', alignItems: 'center', width: 'match_parent' }}>
      <Stat label="Spent today" value={content.today} colors={colors} />
      <Stat label="This month" value={content.month} colors={colors} />
    </FlexWidget>
  );
  const tiles = (
    <FlexWidget
      style={{
        flexDirection: 'row',
        width: 'match_parent',
        // On a short widget the tiles are to the right of the stats, so tighten the inter-tile gap.
        marginTop: tall ? 10 : 0,
      }}
    >
      <Tile label="Cash" uri={QUICK_CASH_URI} colors={colors} variant="soft" />
      <FlexWidget style={{ width: 6 }} />
      <Tile label="Repeat" uri={QUICK_REPEAT_URI} colors={colors} variant="soft" />
      <FlexWidget style={{ width: 6 }} />
      <Tile label="+ Add" uri={ADD_TRANSACTION_URI} colors={colors} variant="primary" />
    </FlexWidget>
  );
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      accessibilityLabel={content.accessibilityLabel}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: tall ? 'column' : 'row',
        alignItems: 'center',
        padding: 14,
        paddingHorizontal: 16,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: hex(colors.border),
        backgroundColor: hex(colors.surface),
      }}
    >
      {stats}
      <FlexWidget style={tall ? { width: 'match_parent' } : { marginLeft: 12, flex: 2 }}>
        {tiles}
      </FlexWidget>
    </FlexWidget>
  );
}
