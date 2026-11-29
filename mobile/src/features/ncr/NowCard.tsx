import { Platform, Text, View } from 'react-native';
import { useSession } from '../../api/session';
import { Card, Eyebrow, GhostButton } from '../../components/ui';
import { C, type } from '../../theme';
import { fmtDateTime } from '../dates';
import type { NcrDetail } from './types';

const SERVICE: Record<string, string> = {
  open: 'teklif bekleniyor', awarded: 'iş verildi', scheduled: 'planlandı, henüz tamamlanmadı', checked_in: 'uzman sahada, henüz tamamlanmadı',
  report_submitted: 'rapor geldi, teslim kararı bekliyor', revision_requested: 'rapor düzeltmeye gönderildi', accepted: 'tamamlandı, teslim kabul edildi',
  completed: 'tamamlandı', disputed: 'itiraz edildi', cancelled: 'iptal',
};
const num = (v: string | number) => String(Number(v)).replace('.', ',');

type Shown = { offsetParent: unknown; scrollIntoView: (o: object) => void };
/** Web only: the case is long; take the person to the part where their decision is written. */
function jump(testID: string) {
  const doc = (globalThis as unknown as { document?: { querySelectorAll: (s: string) => ArrayLike<Shown> } }).document;
  Array.from(doc?.querySelectorAll(`[data-testid="${testID}"]`) ?? []).find(e => e.offsetParent)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * The first thing the case shows: which product is held and who decides it, and how far the service got.
 * Once it waits for verification or is closed, also what the closure rests on: measurements and report version.
 */
export function NowCard({ n }: { n: NcrDetail }) {
  const { me } = useSession();
  const closing = n.status !== 'open';
  // The ones still waiting for a decision come first.
  const products = (n.product?.applies === false ? [] : [...n.product?.assessments ?? []]).sort((a, b) => Number(a.state === 'decided') - Number(b.state === 'decided'));
  const services = n.services.filter(s => (s.job_status ?? s.status) !== 'cancelled');
  const after = n.steps.find(s => s.step === 'effectiveness_check' && s.iteration === n.iteration)?.data?.measurement;
  const report = n.proof?.reports.at(-1);
  const decides = n.status !== 'closed' && n.permissions.act && products.some(a => a.state !== 'decided' && (n.permissions.manage || a.assessor.id === me?.userId));
  const verifies = n.status === 'awaiting_verification' && (n.permissions.verify || n.permissions.selfVerify);
  const go = Platform.OS !== 'web' ? null : verifies ? ['ncr-verify-notes', 'Kontrol et ve karar ver ↓'] : decides ? ['product-card', 'Ürün kararına git ↓'] : null;
  const closer = n.status === 'closed' ? [...n.verifications].reverse().find(v => v.result === 'effective') : undefined;
  return (
    <Card style={{ paddingVertical: 13, paddingHorizontal: 16, gap: 9 }}>
      <View testID="ncr-now"><Eyebrow>{n.status === 'closed' ? 'NEYLE KAPANDI' : closing ? 'KAPANIŞ NEYE DAYANIYOR' : 'ÜRÜN VE SERVİS'}</Eyebrow></View>
      {closer ? <Row label="Kapatan" value={`${closer.verified_by_name}${closer.verification_mode === 'self' ? ' · ÖZ DOĞRULAMA' : closer.verified_via === 'grant' && !closer.verified_by_name.includes('dış doğrulayıcı') ? ' · dış doğrulayıcı' : ''}${n.closed_at ? ` · ${fmtDateTime(n.closed_at)}` : ''}`} /> : null}
      {closing && (n.measurement || after) ? (
        <Row label="Ölçüm" value={[n.measurement ? `ilk ${num(n.measurement.value)} ${n.measurement.unit}` : null, after ? `yeni ${num(after.value)} ${after.unit ?? ''}${after.within ? ' · limit içinde' : ''}` : 'yeni ölçüm kaydı yok'].filter(Boolean).join(' → ')} />
      ) : null}
      {products.map(a => (
        <Row key={a.id} label="Ürün" value={`${a.product}${a.quantityUnknown ? ' · miktar bilinmiyor' : a.quantity != null ? ` · ${a.quantity} ${a.unit ?? ''}` : ''}`}
          tone={a.state === 'decided' ? C.t1 : C.warn}
          note={a.state === 'decided' ? `Son karar: ${a.decision!.label}${a.decision!.by ? ` · ${a.decision!.by}` : ''}`
            : `${a.state === 'held' ? 'Bekletmede' : 'Karar bekliyor'} · son kararı ${a.assessor.id === me?.userId ? 'sen verirsin' : `${a.assessor.name} ya da vakayı yöneten yetkili verir`}`} />
      ))}
      {n.product && n.product.applies !== false && !products.length && n.product.closureBlocker ? <Row label="Ürün" value="Henüz değerlendirilmedi" tone={C.warn} /> : null}
      {services.length ? services.map(s => <Row key={s.id} label="Servis" value={SERVICE[s.job_status ?? s.status] ?? s.status} />)
        : <Row label="Servis" value="Bu vakaya bağlı servis talebi yok" />}
      {closing && report ? (
        <Row label="Kanıt" value={`Servis raporu sürüm ${report.version}${report.decision === 'accepted' ? ' · teslim kabul edildi' : ''}${report.reviewStatus === 'verified' ? ' · dosya incelendi' : report.reviewStatus === 'unreviewed' ? ' · dosya incelemesi bekliyor' : ''}`} />
      ) : null}
      {go ? <GhostButton testID="ncr-now-go" label={go[1]!} height={40} size={12.5} style={{ alignSelf: 'flex-start' }} onPress={() => jump(go[0]!)} /> : null}
    </Card>
  );
}

function Row({ label, value, note, tone = C.t1 }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Text style={[type(11.5, 600, { color: C.t3, lh: 1.5 }), { width: 54 }]}>{label}</Text>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={type(13.5, 700, { lh: 1.35 })}>{value}</Text>
        {note ? <Text style={type(12.5, 600, { color: tone, lh: 1.4 })}>{note}</Text> : null}
      </View>
    </View>
  );
}
