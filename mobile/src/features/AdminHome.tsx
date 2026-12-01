import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { useApi } from '../api/useApi';
import { ErrorBox, Loading } from '../components/states';
import { Card, FilterChip, GhostButton, PrimaryButton, Tap } from '../components/ui';
import { C, soft, type } from '../theme';

/**
 * Telefon yönetim açılışı: kararını bekleyen işler. Sayaçlar ve satırlar GET /admin/work'ten gelir.
 * İlk ekranda kayıt görünür: tek satırlık özet, süzgeç, iş kartları; sayaçlar ve yetki notları listenin altındadır.
 * (Geniş pencerede bu bileşen yerine masaüstü Genel Bakış açılır.)
 */
type Item = { id: string; kind: string; title: string; waitingMinutes: number; responsible: string; status: string; action: string; href: string };
type Counter = { key: string; label: string; count: number; href: string; kind?: 'decision' | 'follow_up' };
type Area = { area: 'legislation' | 'market' | 'moderation'; label: string; need: string; state: 'ok' | 'forbidden' | 'error'; message?: string; counters: Counter[]; items: Item[]; total: number };
type Work = { generatedAt: string; yourRoles: string[]; areas: Area[]; missing: { key: string; label: string; why: string }[] };

type AreaKey = 'all' | Area['area'];
/** Süzgeç, ana sayfadan bir kayda gidip dönünce korunur. */
const keep: { area: AreaKey; unowned: boolean } = { area: 'all', unowned: false };

const waitLabel = (m: number) => (m < 60 ? `${m} dk` : m < 1440 ? `${Math.floor(m / 60)} sa` : `${Math.floor(m / 1440)} gün`);
const unownedText = /^Sahipsiz|atanmadı/;

/** Sunucunun verdiği bağlantılar masaüstü sayfalarına gider; telefonda aynı kaydı açan telefon adresine çevrilir. */
export function phoneHref(href: string): string {
  const [path, query = ''] = href.split('?');
  const get = (k: string) => new RegExp(`(?:^|&)${k}=([^&]*)`).exec(query)?.[1];
  const sel = get('sel');
  if (path === '/pazar') {
    const list = get('tab') === 'belgeler' ? 'verifications' : get('tab') === 'kategoriler' ? 'authorizations' : null;
    return list ? `/admin?list=${list}${sel ? `&sel=${sel}` : ''}` : '/admin?tab=market';
  }
  if (path === '/legislation' && sel) return `/legislation/${sel}`;
  return href;
}
const open = (href: string) => router.push(phoneHref(href) as never);

export function AdminHome() {
  const params = useLocalSearchParams<{ area?: string; unowned?: string }>();
  const [area, setAreaS] = useState<AreaKey>(['all', 'legislation', 'market', 'moderation'].includes(params.area ?? '') ? (params.area as AreaKey) : keep.area);
  const [unowned, setUnownedS] = useState(params.unowned ? params.unowned === '1' : keep.unowned);
  const [why, setWhy] = useState(false);
  const setArea = (a: AreaKey) => { keep.area = a; setAreaS(a); router.setParams({ area: a }); };
  const setUnowned = (v: boolean) => { keep.unowned = v; setUnownedS(v); router.setParams({ unowned: v ? '1' : '0' }); };
  const q = useApi<Work>('/admin/work');
  useFocusEffect(useCallback(() => { void q.reload(); }, [q.reload])); // eslint-disable-line react-hooks/exhaustive-deps
  const w = q.data;

  const allowed = (w?.areas ?? []).filter(a => a.state === 'ok');
  const forbidden = (w?.areas ?? []).filter(a => a.state === 'forbidden');
  const broken = (w?.areas ?? []).filter(a => a.state === 'error');
  // Saklanan süzgeç bu hesabın göremediği bir alanı gösteriyorsa (hesap değişti) "Tümü" sayılır.
  const shown: AreaKey = allowed.some(a => a.area === area) ? area : 'all';
  const inArea = allowed.filter(a => shown === 'all' || a.area === shown);
  const rows = inArea.flatMap(a => a.items.map(i => ({ ...i, areaLabel: a.label })))
    .filter(i => !unowned || unownedText.test(i.responsible)).sort((a, b) => b.waitingMinutes - a.waitingMinutes);
  const total = allowed.reduce((n, a) => n + a.total, 0);
  // Sunucu her kayıt türünden en çok 25 satır verir; kalanlar sessizce yok sayılmaz.
  const capped = inArea.some(a => a.items.length >= 25 && a.total > a.items.length);
  const summary = !w ? 'Yükleniyor…' : broken.length ? `${total ? `En az ${total} iş kararını bekliyor` : 'Toplam bilinmiyor'} · ${broken.map(a => a.label).join(', ')} yüklenemedi`
    : total ? `${total} iş kararını bekliyor` : allowed.length ? 'Bekleyen iş yok' : 'Hiçbir alanda yetkin yok';
  const date = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
  const quiet = !!w && total === 0 && broken.length === 0;
  const counters = allowed.flatMap(a => a.counters.filter(c => c.count > 0));
  const legislation = allowed.some(a => a.area === 'legislation');

  return (
    <View testID="admin-home" style={{ gap: 10 }}>
      {/* Tek özet: iş yoksa manzaralı kart, iş varsa tek satır. Görsel süstür; veri taşımaz. */}
      <View style={[{ borderRadius: quiet ? 28 : 20, backgroundColor: C.card }, soft]}>
        {quiet ? <Image source={require('../../assets/design/sehir.webp')} resizeMode="cover" accessibilityIgnoresInvertColors style={{ width: '100%', height: 112, borderTopLeftRadius: 28, borderTopRightRadius: 28 }} /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: quiet ? 16 : 9 }}>
          {quiet ? null : <Image source={require('../../assets/design/sehir.webp')} resizeMode="cover" accessibilityIgnoresInvertColors style={{ width: 40, height: 40, borderRadius: 13 }} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text testID="home-total" accessibilityRole="header" style={type(quiet ? 19 : 15.5, 600, { ls: -0.02, lh: 1.25, color: broken.length ? C.warn : C.t1 })}>{summary}</Text>
            <Text style={type(12, 400, { color: C.t3 })}>{date}</Text>
          </View>
        </View>
        {quiet && legislation ? <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}><PrimaryButton testID="admin-legislation" label="Mevzuat masasını aç" height={48} size={14} glow={false} onPress={() => router.push('/legislation')} /></View> : null}
      </View>
      {q.error && !w ? <ErrorBox message={q.error} onRetry={q.reload} /> : null}
      {!w && !q.error ? <Loading /> : null}
      {broken.map(a => <View key={a.area} testID={`home-error-${a.area}`}><ErrorBox message={`${a.label}: ${a.message}. Bu "bekleyen iş yok" demek değildir.`} onRetry={q.reload} /></View>)}
      {w && total > 0 ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16, flexGrow: 0 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 16 }}>
            <FilterChip testID="home-area-all" label={`Tümü ${total}`} px={13} active={shown === 'all'} onPress={() => setArea('all')} />
            {allowed.map(a => <FilterChip key={a.area} testID={`home-area-${a.area}`} label={`${a.label} ${a.total}`} px={13} active={shown === a.area} onPress={() => setArea(a.area)} />)}
            <FilterChip testID="home-unowned" label="Yalnız sahipsiz" px={13} active={unowned} onPress={() => setUnowned(!unowned)} />
          </ScrollView>
          <View testID="home-table" style={{ gap: 10 }}>
            {rows.length === 0 ? <Card style={{ borderRadius: 22 }}><Text testID="home-empty" style={type(13, 400, { color: C.t2, lh: 1.5 })}>Bu süzgeçle bekleyen iş yok.</Text></Card> : null}
            {rows.map(r => (
              <View key={r.kind + r.id} testID={`home-row-${r.id}`} style={[{ backgroundColor: C.card, borderRadius: 22, padding: 14, gap: 5 }, soft]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                  <Text style={type(10.5, 600, { ls: 0.06, color: C.info })}>{r.areaLabel.toLocaleUpperCase('tr')}</Text>
                  <Text testID={`home-wait-${r.id}`} style={type(11.5, 600, { color: r.waitingMinutes >= 1440 ? C.warn : C.t2 })}>{waitLabel(r.waitingMinutes)} bekliyor</Text>
                </View>
                <Text testID={`home-title-${r.id}`} style={type(15, 600, { lh: 1.3 })}>{r.title}</Text>
                <Text testID={`home-why-${r.id}`} style={type(12.5, 400, { color: C.t2, lh: 1.4 })}>{r.status} · <Text style={type(12.5, 500, { color: unownedText.test(r.responsible) ? C.warn : C.t2 })}>{r.responsible}</Text></Text>
                <GhostButton testID={`home-act-${r.id}`} label={r.action} height={44} size={13} style={{ marginTop: 4 }} onPress={() => open(r.href)} />
              </View>
            ))}
          </View>
          {capped ? <Text testID="home-capped" style={type(12, 500, { color: C.warn, lh: 1.45 })}>Her kayıt türünden en eski 25 tanesi listelenir; toplam {inArea.reduce((n, a) => n + a.total, 0)}. Tümü için aşağıdaki sayacı aç.</Text> : null}
        </>
      ) : null}
      {counters.length ? (
        <Card style={{ paddingVertical: 6, paddingHorizontal: 16 }}>
          {counters.map(c => (
            <Tap key={c.key} testID={`home-counter-${c.key}`} onPress={() => open(c.href)} accessibilityRole="link" accessibilityLabel={`${c.label}: ${c.count}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
              <Text testID={`home-count-${c.key}`} style={[type(18, 600, { color: C.warn }), { width: 40 }]}>{c.count}</Text>
              <Text style={[type(12.5, 500, { color: C.info, lh: 1.35 }), { flex: 1 }]}>{c.label} ›</Text>
            </Tap>
          ))}
        </Card>
      ) : null}
      {!quiet && legislation ? <GhostButton testID="admin-legislation" label="Mevzuat masasını aç" height={44} size={13} onPress={() => router.push('/legislation')} /> : null}
      {forbidden.length ? (
        <View style={{ gap: 2, paddingHorizontal: 4 }}>
          {forbidden.map(a => <Text key={a.area} testID={`home-forbidden-${a.area}`} style={type(12, 400, { color: C.t3, lh: 1.5 })}>{a.label}: bu alan için yetkin yok (gerekli rol: {a.need}).</Text>)}
        </View>
      ) : null}
      {w?.missing.length ? (
        <Tap testID="home-missing" accessibilityState={{ expanded: why }} onPress={() => setWhy(v => !v)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={type(12, 500, { color: C.t3, lh: 1.5 })}>{w.missing.length} sayaç hesaplanamıyor {why ? '▴' : '▾'}</Text>
          {why ? <Text style={[type(12, 400, { color: C.t3, lh: 1.5 }), { marginTop: 4 }]}>{w.missing.map(m => `${m.label} — ${m.why}`).join(' · ')}</Text> : null}
        </Tap>
      ) : null}
    </View>
  );
}
