import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from './theme';

export interface DonutSlice {
  value: number;
  color: string;
}

/**
 * Ring chart of shares (e.g. spending by category). Slices are drawn as
 * stroked circle arcs with a small gap between them; `children` render in the
 * centre.
 */
export function Donut({
  slices,
  size = 168,
  thickness = 18,
  children,
}: {
  slices: readonly DonutSlice[];
  size?: number;
  thickness?: number;
  children?: React.ReactNode;
}) {
  const t = useTheme();
  const r = (size - thickness) / 2;
  const circumference = 2 * Math.PI * r;
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const gap = slices.length > 1 ? 3 : 0;

  let offset = 0;
  const arcs = total > 0
    ? slices
        .filter((s) => s.value > 0)
        .map((s, i) => {
          const length = (s.value / total) * circumference;
          const arc = { key: i, color: s.color, dash: Math.max(length - gap, 1), offset };
          offset += length;
          return arc;
        })
    : [];

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.surfaceAlt} strokeWidth={thickness} fill="none" />
        {arcs.map((a) => (
          <Circle
            key={a.key}
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={a.color}
            strokeWidth={thickness}
            strokeDasharray={`${a.dash} ${circumference}`}
            strokeDashoffset={-a.offset}
            strokeLinecap="butt"
            fill="none"
          />
        ))}
      </Svg>
      {children}
    </View>
  );
}
