import { useState, type ReactNode } from 'react';
import { Platform, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { C, R, tint, type } from '../theme';
import { CameraIcon, WarnIcon } from './Icons';
import { Card, Eyebrow, MIN_TAP, Tap } from './ui';

/**
 * Premium ortak bileşenler. Şube başlığı (Screen / BrandHeader) ve alt gezinme (TabBar) ayrı dosyalarda durur;
 * burada öncelikli iş kartı, durum etiketi, değer ve birim alanı, kanıt durumu ve karar seçeneği vardır.
 * Her durum yalnız renkle değil simge + sözcükle de anlatılır; açık ve koyu temada bilgi sırası aynıdır.
 */

export type Tone = 'crit' | 'warn' | 'ok' | 'info' | 'idle';
const TONE: Record<Tone, { fg: string; bg: string }> = {
  crit: { fg: C.crit, bg: tint.crit(0.14) },
  warn: { fg: C.warn, bg: tint.warn(0.16) },
  ok: { fg: C.lime, bg: tint.lime(0.14) },
  info: { fg: C.info, bg: tint.info(0.14) },
  idle: { fg: C.t2, bg: tint.white(0.08) },
};

/** Durum etiketi: simge + büyük harf sözcük. Renk tek başına anlam taşımaz. */
export function StatusTag({ tone, label, testID }: { tone: Tone; label: string; testID?: string }) {
  const t = TONE[tone];
  return (
    <View testID={testID} accessible accessibilityLabel={label} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28, paddingHorizontal: 12, borderRadius: R.pill, backgroundColor: t.bg }}>
      {tone === 'crit' ? <WarnIcon size={13} color={t.fg} stroke={2} /> : tone === 'ok' ? <Text style={type(12, 700, { color: t.fg })}>✓</Text> : tone === 'warn' ? <Text style={type(11, 700, { color: t.fg })}>●</Text> : null}
      <Text style={type(11.5, 700, { ls: 0.05, color: t.fg })}>{label.toLocaleUpperCase('tr')}</Text>
    </View>
  );
}

/** Öncelikli iş kartı: tek, opak yüzey; üstte neden şimdi, altta tek ana işlem. */
export function PriorityCard({ eyebrow, tone = 'crit', title, meta, actionLabel, onAction, testID }: {
  eyebrow: string; tone?: Tone; title: string; meta?: string; actionLabel: string; onAction: () => void; testID?: string;
}) {
  return (
    <Card testID={testID} radius={R.card} style={{ gap: 8, paddingVertical: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {tone === 'crit' ? <WarnIcon size={15} color={TONE[tone].fg} stroke={2} /> : null}
        <Eyebrow color={TONE[tone].fg}>{eyebrow}</Eyebrow>
      </View>
      <Text accessibilityRole="header" style={type(22, 600, { ls: -0.02, lh: 1.2 })}>{title}</Text>
      {meta ? <Text style={type(14, 400, { color: C.t2, lh: 1.45 })}>{meta}</Text> : null}
      <Tap onPress={onAction} accessibilityLabel={actionLabel} style={{ marginTop: 10, minHeight: 56, borderRadius: R.pill, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
        <Text style={type(16, 600, { color: C.ink })}>{actionLabel}</Text>
      </Tap>
    </Card>
  );
}

const fmt = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

/** Değer ve birim alanı: büyük sayı, sabit birim, ±0,1 adım düğmeleri (klavyesiz düzeltme için). */
export function ValueField({ value, onChangeText, unit, step = 0.1, start = 0, testID, label }: {
  value: string; onChangeText: (v: string) => void; unit: string; step?: number; start?: number; testID?: string; label: string;
}) {
  const [focus, setFocus] = useState(false);
  const num = Number(value.replace(',', '.'));
  const base = value.trim() !== '' && Number.isFinite(num) ? num : start;
  const bump = (d: number) => onChangeText(fmt(base + d));
  const stepBtn = (sign: 1 | -1, glyph: string, name: string) => (
    <Tap accessibilityLabel={name} onPress={() => bump(sign * step)} style={{ width: 56, height: 56, borderRadius: 999, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={type(26, 600)}>{glyph}</Text>
    </Tap>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {stepBtn(-1, '−', `${fmt(step)} azalt`)}
      <View style={[{ flex: 1, minHeight: 84, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 20, backgroundColor: C.chip, paddingHorizontal: 16, borderWidth: 2, borderColor: focus ? C.info : 'transparent' }]}>
        <TextInput testID={testID} accessibilityLabel={`${label} (${unit})`} value={value} onChangeText={onChangeText} keyboardType="decimal-pad" inputMode="decimal"
          placeholder="0,0" placeholderTextColor={C.t3} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          style={[type(40, 600, { ls: -0.03 }), { flex: 1, minWidth: 0, paddingVertical: 8 }, Platform.OS === 'web' ? ({ outlineStyle: 'none', fontVariant: ['tabular-nums'] } as object) : null]} />
        <Text accessibilityElementsHidden style={type(22, 500, { color: C.t2 })}>{unit}</Text>
      </View>
      {stepBtn(1, '+', `${fmt(step)} artır`)}
    </View>
  );
}

/** Kabul aralığı çizgisi: aralık dolu, ölçülen değer nokta. Yalnız görsel; aynı bilgi yazıyla da verilir. */
export function RangeScale({ lo, hi, value, unit }: { lo: number; hi: number; value: number | null; unit: string }) {
  const span = hi - lo, pad = Math.max(span, 1) * 1.2;
  const min = lo - pad * 0.5, max = hi + pad * 0.9, pct = (v: number) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%` as const;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ marginTop: 14, marginHorizontal: 6, height: 38 }}>
      <View style={{ position: 'absolute', top: 6, left: 0, right: 0, height: 10, borderRadius: 5, backgroundColor: C.track }} />
      <View style={{ position: 'absolute', top: 6, height: 10, borderRadius: 5, backgroundColor: tint.lime(0.55), left: pct(lo), width: `${(span / (max - min)) * 100}%` }} />
      {value !== null ? <View style={{ position: 'absolute', top: 0, left: pct(value), marginLeft: -11, width: 22, height: 22, borderRadius: 11, backgroundColor: C.t1, borderWidth: 4, borderColor: C.card }} /> : null}
      <Text style={[type(12, 500, { color: C.t2 }), { position: 'absolute', top: 24, left: pct(lo), marginLeft: -6 }]}>{fmt(lo)}</Text>
      <Text style={[type(12, 500, { color: C.t2 }), { position: 'absolute', top: 24, left: pct(hi), marginLeft: -6 }]}>{fmt(hi)} {unit}</Text>
    </View>
  );
}

export type EvidenceState = 'missing' | 'stored' | 'pending';
/** Kanıt yükleme durumu: eksik / kaydedildi / cihazda bekliyor. Dokunulursa ekleme eylemi çalışır. */
export function EvidenceStatus({ title, detail, state, actionLabel, onPress, testID, children }: {
  title: string; detail: string; state: EvidenceState; actionLabel?: string; onPress?: () => void; testID?: string; children?: ReactNode;
}) {
  const tone: Tone = state === 'stored' ? 'ok' : state === 'pending' ? 'warn' : 'idle';
  const label = state === 'stored' ? 'Kaydedildi' : state === 'pending' ? 'Cihazda' : 'Eksik';
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18, backgroundColor: C.chip }}>
      <CameraIcon size={22} color={C.t1} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={type(14.5, 600, { lh: 1.25 })}>{title}</Text>
        <Text style={type(12.5, 400, { color: C.t2, lh: 1.35 })}>{detail}</Text>
      </View>
      <StatusTag tone={tone} label={state === 'missing' && actionLabel ? actionLabel : label} />
    </View>
  );
  return (
    <View style={{ gap: 8 }}>
      {onPress ? <Tap testID={testID} accessibilityLabel={`${title}. ${detail}. ${actionLabel ?? label}`} onPress={onPress} style={{ minHeight: MIN_TAP }}>{body}</Tap> : <View testID={testID}>{body}</View>}
      {children}
    </View>
  );
}

/** Karar seçeneği: tek seçimli liste (radio). Devre dışıysa nedeni altında yazılır. */
export function DecisionOption({ label, selected, onPress, disabled, why, testID }: { label: string; selected: boolean; onPress: () => void; disabled?: boolean; why?: string; testID?: string }) {
  return (
    <Tap testID={testID} accessibilityRole="radio" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, borderWidth: 2, borderColor: selected ? C.t1 : 'transparent', backgroundColor: selected ? C.card : C.chip }, disabled ? { opacity: 0.6 } : null] as StyleProp<ViewStyle>}>
      <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: selected ? C.t1 : C.t3, alignItems: 'center', justifyContent: 'center' }}>
        {selected ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: C.t1 }} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={type(15, 600, { lh: 1.25 })}>{label}</Text>
        {why ? <Text style={type(12.5, 400, { color: C.t2, lh: 1.35 })}>{why}</Text> : null}
      </View>
    </Tap>
  );
}

/** Karar düğmelerinin kapsayıcısı: ekran okuyucuya tek seçimli grup olarak bildirilir. */
export function DecisionGroup({ label, children }: { label: string; children: ReactNode }) {
  return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: 8 }}>{children}</View>;
}
