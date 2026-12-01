import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { C, type } from '../theme';
import { useScheme } from '../theme/appearance';
import { DARK, LIGHT } from '../theme/palette';

/** GoverHub işareti: lacivert kare, sarı G. */
export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.3), alignItems: 'center', justifyContent: 'center', backgroundColor: C.brand }}>
      <Text style={type(Math.round(size * 0.52), 600, { color: C.neon })}>G</Text>
    </View>
  );
}

/**
 * Zemin ışığı: solda serin, sağ altta sıcak, üstte nötr üç geniş ve soluk leke. Süs değil, yüzeylerin üstünde durduğu zemin.
 * SVG öznitelikleri CSS değişkeni almadığı için renkler etkin görünümün gerçek değerlerinden okunur.
 */
export function Backdrop() {
  const p = useScheme() === 'dark' ? DARK : LIGHT;
  const glows: [string, number, number, number, string][] = [
    ['gh-cool', 0, 0.12, 0.85, p.glowCool], ['gh-warm', 1, 0.92, 0.8, p.glowWarm], ['gh-neutral', 0.62, 0, 0.7, p.glowNeutral],
  ];
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          {glows.map(([id, cx, cy, r, color]) => (
            <RadialGradient key={id} id={id} cx={cx} cy={cy} fx={cx} fy={cy} r={r}>
              <Stop offset={0} stopColor={color} stopOpacity={1} />
              <Stop offset={1} stopColor={color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        <Rect width="100%" height="100%" fill={p.bg} />
        {glows.map(([id]) => <Rect key={id} width="100%" height="100%" fill={`url(#${id})`} />)}
      </Svg>
    </View>
  );
}
