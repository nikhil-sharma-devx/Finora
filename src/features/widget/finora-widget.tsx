/**
 * The home-screen widget's layout, drawn with react-native-android-widget
 * primitives (not React Native views: it is rendered to Android RemoteViews).
 * Only import this module on Android builds that include the library.
 */
import { FlexWidget, TextWidget, type HexColor } from 'react-native-android-widget';

import { ADD_TRANSACTION_URI, isTallWidget, widgetColors, type WidgetContent } from './widget-format';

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

function AddButton({ colors, wide }: { colors: ReturnType<typeof widgetColors>; wide: boolean }) {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: ADD_TRANSACTION_URI }}
      accessibilityLabel="Add transaction"
      style={{
        height: 44,
        width: wide ? 'match_parent' : 'wrap_content',
        paddingHorizontal: 18,
        borderRadius: 22,
        backgroundColor: hex(colors.primary),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <TextWidget text="+ Add" maxLines={1} style={{ fontSize: 16, fontWeight: '700', color: hex(colors.onPrimary) }} />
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
      <FlexWidget style={tall ? { width: 'match_parent', marginTop: 10 } : { marginLeft: 12 }}>
        <AddButton colors={colors} wide={tall} />
      </FlexWidget>
    </FlexWidget>
  );
}
