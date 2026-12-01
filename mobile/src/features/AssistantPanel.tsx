import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { errorText } from '../api/client';
import { useSession } from '../api/session';
import { ErrorBox, Field } from '../components/states';
import { Card, Pill, PrimaryButton, Tap, shortWhy } from '../components/ui';
import { C, lift, soft, tint, type } from '../theme';

type Src = { n: number; kind: string; title: string; locator?: string; text: string; route: string | null; isExample: boolean; verifiedLaw: boolean; cited?: boolean };
type Answer = { question: string; outcome: 'answered' | 'insufficient' | 'conflict' | 'fine_declined'; mode?: 'model' | 'sources_only'; model?: { status: string; name: string | null }; answer: string; sources: Src[]; notes: string[] };
const KIND: Record<string, string> = { obligation: 'Yükümlülük', provision: 'Madde', document: 'Belge', task: 'Görev' };
const LIMITS = 'Yanıt yalnız işletmenin belge, görev ve yayımlanmış yükümlülüklerinden gelir; kaynak yoksa söylenir. Ceza tutarı hesaplanmaz. Örnek kurallar doğrulanmış mevzuat gibi sunulmaz.';

/** Source-bound assistant: lines are quotes from this business's own records, or an honest "not enough source". */
export function AssistantPanel({ onLeave }: { onLeave?: () => void }) {
  const { company, call } = useSession();
  const [q, setQ] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [a, setA] = useState<Answer | null>(null);
  const ask = async () => {
    setBusy(true); setError(null);
    try { setA(await call<Answer>('POST', `/companies/${company!.id}/assistant/ask`, { question: q })); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <Card style={{ gap: 10 }}>
        <Field label="Sorun" testID="assistant-q" value={q} onChangeText={setQ} multiline />
        <PrimaryButton testID="assistant-ask" label={busy ? 'Aranıyor…' : 'Sor'} disabled={busy || q.trim().length < 5} why={shortWhy(q, 5, 'Soru')} onPress={ask} />
        {error ? <ErrorBox message={error} /> : null}
        <Text style={type(12, 400, { color: C.t3, lh: 1.45 })}>{LIMITS}</Text>
      </Card>
      {a ? (
        <Card style={{ gap: 9 }}>
          <View testID="assistant-outcome"><Pill label={a.outcome === 'answered' ? 'KAYNAKLI YANIT' : a.outcome === 'conflict' ? 'KAYNAKLAR ÇELİŞİYOR' : a.outcome === 'fine_declined' ? 'KAPSAM DIŞI' : 'YETERSİZ KAYNAK'} fg={a.outcome === 'answered' ? C.lime : C.warn} bg={a.outcome === 'answered' ? tint.lime(0.14) : tint.warn(0.14)} /></View>
          <Text testID="assistant-mode" style={type(11, 500, { color: C.t3 })}>{a.mode === 'model' ? `Yanıtı dil modeli yazdı (${a.model?.name ?? 'model'}); kaynaklar aşağıda.` : a.model?.status === 'not_configured' || !a.model ? 'Yanıt kaynaklardan olduğu gibi aktarıldı (dil modeli bağlı değil).' : 'Dil modeli kullanılamadı; kaynaklar olduğu gibi listelendi.'}</Text>
          <Text testID="assistant-answer" style={type(14, 400, { lh: 1.55 })}>{a.answer}</Text>
          {a.sources.map(s => (
            <Tap key={s.n} testID={`assistant-source-${s.n}`} disabled={!s.route} onPress={() => { if (!s.route) return; onLeave?.(); router.push(s.route as Href); }} style={{ backgroundColor: C.chip, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 13, gap: 2, justifyContent: 'center' }}>
              <Text style={type(12.5, 600, { color: s.route ? C.info : C.t1 })}>[{s.n}] {KIND[s.kind] ?? s.kind}: {s.title}{s.isExample ? ' · ÖRNEK KURAL' : ''}{s.cited ? ' · yanıtta kullanıldı' : ''}</Text>
              {s.locator ? <Text style={type(11, 400, { color: C.t3 })}>{s.locator}</Text> : null}
            </Tap>
          ))}
          {a.notes.map((n, i) => <Text key={i} style={type(11.5, 400, { color: C.warn, lh: 1.4 })}>{n}</Text>)}
        </Card>
      ) : null}
    </>
  );
}

/** Açılır sohbet: ekranın üstünde yüzen soru hapı; basınca asistan yanda (geniş pencere) ya da alttan (telefon) açılır. */
export function AssistantDock({ floating = false }: { floating?: boolean }) {
  const { company, role } = useSession();
  const [open, setOpen] = useState(false);
  const win = useWindowDimensions();
  const wide = Platform.OS === 'web' && win.width >= 1024;
  if (!company || !role) return null;
  const close = () => setOpen(false);
  return (
    <>
      <Tap testID="assistant-dock" accessibilityLabel="Kaynaklı asistana sor" onPress={() => setOpen(true)}
        style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderRadius: 999, backgroundColor: C.card, paddingLeft: 20, paddingRight: 8 }, soft, floating && { position: 'absolute', right: 34, bottom: 34, zIndex: 30, width: 320 }, floating && lift]}>
        <Text style={type(16, 400, { color: C.t1 })}>✦</Text>
        <Text style={[type(14, 400, { color: C.t3 }), { flex: 1 }]}>Kayıtların hakkında sor</Text>
        <View style={{ width: 40, height: 40, borderRadius: 999, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={type(18, 600, { color: C.ink })}>↑</Text></View>
      </Tap>
      {open ? (
        <Modal transparent animationType="fade" onRequestClose={close}>
          <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: wide ? 'flex-end' : 'center', padding: wide ? 28 : 8, backgroundColor: 'rgba(15,20,30,0.22)' }}>
            <Pressable accessibilityLabel="Asistanı kapat" onPress={close} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
            <View testID="assistant-popup" style={[{ width: wide ? 420 : Math.min(win.width - 16, 420), height: Math.min(wide ? 640 : 620, win.height - 64), borderRadius: 32, backgroundColor: C.bg, overflow: 'hidden' }, lift]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 10, paddingVertical: 10, gap: 8 }}>
                <Text style={[type(17, 600, { ls: -0.02 }), { flex: 1 }]}>Kaynaklı asistan</Text>
                <Tap testID="assistant-close" accessibilityLabel="Kapat" onPress={close} style={{ width: 44, height: 44, borderRadius: 999, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}><Text style={type(17, 500)}>×</Text></Tap>
              </View>
              <ScrollView contentContainerStyle={{ padding: 10, gap: 10 }} keyboardShouldPersistTaps="handled"><AssistantPanel onLeave={close} /></ScrollView>
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}
