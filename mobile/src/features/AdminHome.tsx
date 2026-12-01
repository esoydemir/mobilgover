import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { useSession } from '../api/session';
import { useApi } from '../api/useApi';
import { ErrorBox, Loading } from '../components/states';
import { Card, FilterChip, GhostButton, PrimaryButton, Tap } from '../components/ui';
import { C, soft, tint, type } from '../theme';
import { useDesktop } from './desktop';

/** Platform ana sayfası: kararını bekleyen işler. Sayaçlar ve satırlar GET /admin/work'ten gelir; her sayaç, saydığı kayıtları açan süzgeçli bağlantıdır. */
type Item = { id: string; kind: string; title: string; waitingMinutes: number; responsible: string; status: string; action: string; href: string };
type Counter = { key: string; label: string; count: number; href: string; kind?: 'decision' | 'follow_up' };
type Area = { area: 'legislation' | 'market' | 'moderation'; label: string; need: string; state: 'ok' | 'forbidden' | 'error'; message?: string; counters: Counter[]; items: Item[]; total: number };
type Work = { generatedAt: string; yourRoles: string[]; areas: Area[]; missing: { key: string; label: string; why: string }[] };

const AREAS = [['all', 'Tümü'], ['legislation', 'Mevzuat'], ['market', 'Pazar yeri'], ['moderation', 'Moderasyon']] as const;
type AreaKey = (typeof AREAS)[number][0];
/** Süzgeç, ana sayfadan bir listeye gidip dönünce korunur. */
const keep: { area: AreaKey; unowned: boolean } = { area: 'all', unowned: false };

export const waitLabel = (m: number) => (m < 60 ? `${m} dk` : m < 1440 ? `${Math.floor(m / 60)} sa` : `${Math.floor(m / 1440)} gün`);

export function AdminHome() {
  const desktop = useDesktop();
  const { me } = useSession();
  const [why, setWhy] = useState(false);
  const params = useLocalSearchParams<{ area?: string; unowned?: string }>();
  const [area, setAreaS] = useState<AreaKey>(AREAS.some(a => a[0] === params.area) ? (params.area as AreaKey) : keep.area);
  const [unowned, setUnownedS] = useState(params.unowned ? params.unowned === '1' : keep.unowned);
  const setArea = (a: AreaKey) => { keep.area = a; setAreaS(a); router.setParams({ area: a }); };
  const setUnowned = (v: boolean) => { keep.unowned = v; setUnownedS(v); router.setParams({ unowned: v ? '1' : '0' }); };
  const q = useApi<Work>('/admin/work');
  useFocusEffect(useCallback(() => { void q.reload(); }, [q.reload])); // eslint-disable-line react-hooks/exhaustive-deps
  const w = q.data;

  const rows = (w?.areas ?? []).filter(a => area === 'all' || a.area === area).flatMap(a => a.items.map(i => ({ ...i, areaLabel: a.label })))
    .filter(i => !unowned || /^Sahipsiz|atanmadı/.test(i.responsible)).sort((a, b) => b.waitingMinutes - a.waitingMinutes);
  const total = (w?.areas ?? []).reduce((n, a) => n + (a.state === 'ok' ? a.total : 0), 0);
  const failed = (w?.areas ?? []).filter(a => a.state === 'error').map(a => a.label);

  return (
    <View testID="admin-home" style={{ gap: 12 }}>
      {/* Açılış: manzara üstünde tek cümlelik durum. Fotoğraf süstür; veri taşımaz. */}
      <View style={{ borderRadius: 32, overflow: 'hidden', backgroundColor: '#0D0E11', minHeight: 208, justifyContent: 'flex-end' }}>
        <Image source={require('../../assets/design/sehir.webp')} resizeMode="cover" accessibilityIgnoresInvertColors style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0.9 }} />
        <View style={{ margin: 10, borderRadius: 24, backgroundColor: 'rgba(13,14,17,0.9)', padding: 18, gap: 4 }}>
          <Text style={type(13, 400, { color: '#C7CCD6' })}>{new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' })}</Text>
          <Text accessibilityRole="header" style={type(22, 600, { ls: -0.03, lh: 1.2, color: '#FFFFFF' })}>Merhaba {me?.displayName.split(' ')[0] ?? ''}</Text>
          <Text testID="home-total" style={type(15, 600, { color: failed.length || total ? '#FFD479' : '#E6EF00' })}>
            {w ? (failed.length ? `${total ? `En az ${total} iş kararını bekliyor` : 'Toplam bilinmiyor'} · ${failed.join(', ')} yüklenemedi` : total ? `${total} iş kararını bekliyor` : 'Bekleyen iş yok') : 'Yükleniyor…'}
          </Text>
        </View>
      </View>
      {q.error && !w ? <ErrorBox message={q.error} onRetry={q.reload} /> : null}
      {!w && !q.error ? <Loading /> : null}
      {w ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {w.areas.map(a => <AreaCard key={a.area} a={a} onRetry={q.reload} desktop={desktop} />)}
          </View>

          <Text style={[type(17, 600, { ls: -0.02 }), { marginTop: 6, paddingHorizontal: 4 }]}>Bekleyen işler</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16, flexGrow: 0 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 16, paddingVertical: 2 }}>
            {AREAS.map(([k, l]) => <FilterChip key={k} testID={`home-area-${k}`} label={l} px={13} active={area === k} onPress={() => setArea(k)} />)}
            <FilterChip testID="home-unowned" label="Yalnız sahipsiz" px={13} active={unowned} onPress={() => setUnowned(!unowned)} />
          </ScrollView>

          <View testID="home-table" style={desktop ? [{ backgroundColor: C.card, borderRadius: 24, overflow: 'hidden' }, soft] : { gap: 10 }}>
            {desktop ? (
              <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.bd }}>
                {COLS.map(([l, wd]) => <Text key={l} style={[type(10, 700, { ls: 0.06, color: C.t3 }), wd ? { width: wd } : { flex: 1 }]}>{l.toLocaleUpperCase('tr')}</Text>)}
              </View>
            ) : null}
            {rows.length === 0 ? (
              <Text testID="home-empty" style={[{ padding: 18 }, type(13, 400, { color: C.t2, lh: 1.5 }), desktop ? null : [{ backgroundColor: C.card, borderRadius: 24, overflow: 'hidden' }, soft]]}>
                {w.areas.every(a => a.state !== 'ok') ? 'Hiçbir alanda yetkin yok; bekleyen iş listelenemez.' : 'Bu süzgeçle bekleyen iş yok. Yetkin olmayan alanlar ve yüklenemeyen alanlar yukarıda ayrıca belirtilir.'}
              </Text>
            ) : null}
            {rows.map(r => (
              <View key={r.kind + r.id} testID={`home-row-${r.id}`} style={[{ flexDirection: desktop ? 'row' : 'column', gap: desktop ? 10 : 5, paddingHorizontal: 16, paddingVertical: desktop ? 10 : 14, alignItems: desktop ? 'center' : 'stretch' }, desktop ? { borderBottomWidth: 1, borderBottomColor: C.bd } : [{ backgroundColor: C.card, borderRadius: 24 }, soft]]}>
                <View style={desktop ? { flex: 1, gap: 2 } : { gap: 2 }}>
                  <Text style={type(10, 700, { ls: 0.06, color: C.info })}>{r.areaLabel.toLocaleUpperCase('tr')}</Text>
                  <Text numberOfLines={2} style={type(13, 600, { lh: 1.3 })}>{r.title}</Text>
                </View>
                <Text testID={`home-wait-${r.id}`} style={[type(12, 600, { color: r.waitingMinutes >= 1440 ? C.warn : C.t1 }), desktop ? { width: 64 } : null]}>{desktop ? '' : 'Bekleme: '}{waitLabel(r.waitingMinutes)}</Text>
                <Text style={[type(12, 500, { color: /^Sahipsiz|atanmadı/.test(r.responsible) ? C.warn : C.t1 }), desktop ? { width: 170 } : null]}>{desktop ? '' : 'Sorumlu: '}{r.responsible}</Text>
                <Text style={[type(12, 500, { color: C.t2 }), desktop ? { width: 170 } : null]}>{r.status}</Text>
                <GhostButton testID={`home-act-${r.id}`} label={r.action} height={desktop ? 34 : 44} size={13} style={desktop ? { width: 190 } : { marginTop: 6 }} onPress={() => router.push(r.href as never)} />
              </View>
            ))}
          </View>
          {w.missing.length ? (
            <Tap testID="home-missing" accessibilityState={{ expanded: why }} onPress={() => setWhy(v => !v)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}>
              <Text style={type(12, 500, { color: C.t3, lh: 1.5 })}>{w.missing.length} sayaç hesaplanamıyor {why ? '▴' : '▾'}</Text>
              {why ? <Text style={[type(12, 400, { color: C.t3, lh: 1.5 }), { marginTop: 4 }]}>{w.missing.map(m => `${m.label} — ${m.why}`).join(' · ')}</Text> : null}
            </Tap>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const COLS: [string, number | null][] = [['İş', null], ['Bekleme', 64], ['Sorumlu', 170], ['Durum', 170], ['İşlem', 190]];

/** Üç durum ayrı: yetki yok / yüklenemedi / yetkili ama bekleyen yok. */
function AreaCard({ a, onRetry, desktop }: { a: Area; onRetry: () => void; desktop: boolean }) {
  const border = a.state === 'ok' ? C.bd : a.state === 'error' ? tint.crit(0.4) : C.bd;
  return (
    <Card testID={`home-area-card-${a.area}`} style={{ gap: 8, flexGrow: 1, flexBasis: desktop ? 300 : a.state === 'ok' ? '100%' : 150, minWidth: desktop ? 240 : 140 }} radius={26} border={desktop || a.state === 'error' ? border : undefined}>
      <Text style={type(11, 700, { ls: 0.08, color: C.t3 })}>{a.label.toLocaleUpperCase('tr')}</Text>
      {a.state === 'forbidden' ? (
        <View testID={`home-forbidden-${a.area}`} style={{ gap: 3 }}>
          <Text style={type(13, 600, { color: C.t2 })}>Bu alan için yetkin yok</Text>
          <Text style={type(11.5, 400, { color: C.t3, lh: 1.45 })}>Gerekli rol: {a.need}.</Text>
        </View>
      ) : a.state === 'error' ? (
        <View testID={`home-error-${a.area}`} style={{ gap: 6 }}>
          <Text style={type(13, 600, { color: C.crit })}>Yüklenemedi</Text>
          <Text style={type(11.5, 400, { color: C.t2, lh: 1.45 })}>{a.message}. Bu "bekleyen iş yok" demek değildir.</Text>
          <GhostButton label="Yeniden dene" height={34} size={12} onPress={onRetry} />
        </View>
      ) : (
        <View style={{ gap: 6 }}>
          {a.total === 0 ? <Text testID={`home-zero-${a.area}`} style={type(15, 600, { color: C.lime })}>✓ Karar bekleyen iş yok</Text> : null}
          {a.area === 'legislation' ? <PrimaryButton testID="admin-legislation" label="Mevzuat masasını aç" height={48} size={14} glow={false} onPress={() => router.push('/legislation')} /> : null}
          {a.counters.filter(c => a.total > 0 ? c.kind !== 'follow_up' || c.count > 0 : c.kind === 'follow_up' && c.count > 0).map(c => (
            <Tap key={c.key} testID={`home-counter-${c.key}`} onPress={() => router.push(c.href as never)} accessibilityRole="link" accessibilityLabel={`${c.label}: ${c.count}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 }}>
              <Text testID={`home-count-${c.key}`} style={[type(22, 700, { color: c.count ? C.warn : C.t3 }), { width: 44 }]}>{c.count}</Text>
              <Text style={type(12.5, 500, { color: C.info })}>{c.label} ›</Text>
            </Tap>
          ))}
        </View>
      )}
    </Card>
  );
}
