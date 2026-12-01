import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { useQueue, type Op } from '../../api/queue';
import { useSession } from '../../api/session';
import type { Requirement, TaskDetail, TaskRow } from '../../api/types';
import { errorText } from '../../api/client';
import { quantityLabel, quantityTitle } from '../../features/quantity-label';
import { useApi } from '../../api/useApi';
import { CameraIcon, WarnIcon } from '../../components/Icons';
import { Screen } from '../../components/Screen';
import { EvidenceStatus, RangeScale, StatusTag, ValueField } from '../../components/premium';
import { ErrorBox, ExampleBadge, Field, Loading, StaleNote } from '../../components/states';
import { Card, Chevron, Eyebrow, GhostButton, PrimaryButton, Rise, SevPill, Tap, shortWhy } from '../../components/ui';
import { AssignCard } from '../../features/AssignCard';
import { fmtDateTime } from '../../features/dates';
import { bucketTasks, taskWindowPath } from '../../features/work';
import { useUi } from '../../state/app';
import { C, tint, type } from '../../theme';

type Instrument = { id: string; type: string; name: string; calibrated_until: string | null };

const OP_TEXT: Record<Op['status'], [string, string]> = {
  pending: ['cihazda · gönderilecek', C.warn],
  syncing: ['gönderiliyor', C.info],
  failed: ['gönderilemedi', C.crit],
  conflict: ['çakışma', C.crit],
};

const INSECURE_WEB = 'Bu sayfa güvenli bağlantıyla (https) açılmadığı için tarayıcı fotoğrafın özetini hesaplayamıyor; fotoğraf eklenemez. Uygulamayı https adresinden aç.';

/** Where a limit comes from, said on the screen: an example value is not a legal limit; a rule limit comes from a published rule version. */
const LIMIT_BASIS: Record<string, string> = { example: ' · ÖRNEK LİMİT, doğrulanmadı', rule: ' · yayımlanmış kural dayanağı', manufacturer: ' · üretici değeri (işletme belirledi, resmî limit değil)', haccp_plan: ' · işletmenin kendi planı (resmî limit değil)' };

export default function TaskDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { company, siteId, role } = useSession();
  const { ops, enqueue } = useQueue();
  const { showToast } = useUi();
  const base = `/companies/${company?.id}`;
  const q = useApi<TaskDetail>(company ? `${base}/tasks/${id}` : null);
  const instruments = useApi<Instrument[]>(company && siteId && role !== 'staff' ? `${base}/sites/${siteId}/equipment` : null);
  // History of the same check (same title and unit) in the shared task window: done / nonconforming / late.
  const windowed = useApi<TaskRow[]>(company && siteId ? taskWindowPath(base, siteId) : null);
  const t = q.data;
  const local = ops.filter(o => o.taskId === id);
  const completing = local.find(o => o.path.endsWith('/complete'));

  if (!t) {
    return (
      <Screen title="Görev" titleEn="Task">
        {q.error ? <ErrorBox message={q.error} onRetry={q.reload} /> : <Loading />}
      </Screen>
    );
  }

  const open = t.status === 'open' && !completing;
  const add = (label: string, path: string, body: unknown, file?: Op['file']) => {
    enqueue({ companyId: company!.id, taskId: id, label: `${t.title}: ${label}`, path, body, file });
    showToast('Kaydedildi', 'Cihazda tutuluyor; bağlantı varsa hemen gönderilir.');
  };
  // Allow completing once the server says evidence is complete, or once local items wait to be sent.
  const canComplete = open && (t.progress.complete || local.length > 0);

  return (
    <Screen title="Görev" titleEn="Task detail" gap={13} onRefresh={q.reload} refreshing={q.loading} siteId={t.siteId}>
      {q.stale ? <StaleNote /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <SevPill sev={t.severity === 'critical' ? 'crit' : t.severity === 'major' ? 'imp' : 'low'} big />
        <Text style={type(11.5, 400, { color: C.t3 })}>Son tarih {fmtDateTime(t.dueAt)}</Text>
        {t.rule.isExample ? <ExampleBadge /> : null}
        {t.rule.kind === 'good_practice' ? <ExampleBadge label="İYİ UYGULAMA" /> : null}
      </View>
      <Text style={type(22, 700, { ls: -0.02, lh: 1.2 })}>{t.title}</Text>
      {t.equipment ? <Text style={type(13, 600, { color: C.t2 })}>{t.equipment.name}</Text> : null}
      <Text style={type(14.5, 400, { lh: 1.5, color: C.t2 })}>{t.instructions}</Text>
      {open ? <Text style={type(13, 600, { color: t.assignee ? C.t2 : C.warn })}>{t.assignee ? `Bu iş: ${t.assignee.name ?? 'atanan kişi'}` : 'Bu işe henüz sorumlu atanmadı'}</Text> : null}


      {t.status === 'done' && (
        // Uygun sonuç bir bitiş anıdır: tam sarı kart. Uygunsuz sonuç kutlanmaz; beyaz kart, kırmızı yazı.
        <Card bg={t.outcome === 'nonconforming' ? C.card : C.neon} border={t.outcome === 'nonconforming' ? tint.crit(0.35) : undefined} style={{ paddingVertical: 22 }}>
          {t.outcome === 'nonconforming' ? null : <Text style={type(46, 600, { ls: -0.05, lh: 1, color: C.onNeon })}>bitti</Text>}
          <Text testID="task-outcome" style={type(15, 600, { color: t.outcome === 'nonconforming' ? C.crit : C.onNeon })}>
            {t.outcome === 'nonconforming' ? 'Yapıldı · sonuç uygunsuz' : 'Yapıldı · sonuç uygun'}
          </Text>
          {t.outcome === 'nonconforming' ? null : <PrimaryButton testID="task-next" label="Sıradaki kontrol" height={48} color="#FFFFFF" style={{ marginTop: 14, backgroundColor: C.onNeon }} onPress={() => router.push('/next')} />}
          {t.reviewFlag ? <Text style={[type(12, 400, { color: t.outcome === 'nonconforming' ? C.warn : C.onNeon, lh: 1.45 }), { marginTop: 6 }]}>{t.reviewFlag === 'RULE_WITHDRAWN'
            ? `İnceleme gerekiyor: bu işin kural sürümü geri çekildi${t.rule.statusReason ? ` — ${t.rule.statusReason}` : ''}. Yeni iş açılmayacak; bu işi tamamlamak veya bırakmak için yöneticinle karar ver.`
            : 'İnceleme gerekiyor: kural sürümü değişti.'}</Text> : null}
          {t.nonconformity && t.nonconformity.canOpen !== false ? <PrimaryButton testID="open-ncr" label="Uygunsuzluğu aç" height={44} size={13.5} style={{ marginTop: 12 }} onPress={() => router.push(`/ncr/${t.nonconformity!.id}`)} /> : null}
          {t.nonconformity && t.nonconformity.canOpen === false ? (
            <Text testID="task-ncr-followup" style={[type(13, 600, { color: C.t1, lh: 1.5 }), { marginTop: 10 }]}>{`Bu sonuç için uygunsuzluk açıldı. ${t.nonconformity.ownerName ? `Takip eden: ${t.nonconformity.ownerName}.` : 'Henüz sorumlusu atanmadı; şube yöneticisine haber ver.'} Sana bir adım verilirse görevlerinde görünür.`}</Text>
          ) : null}
        </Card>
      )}
      {t.status === 'cancelled' || t.status === 'missed' ? <ErrorBox message={t.status === 'cancelled' ? `Bu görev iptal edildi${t.statusReason ? `: ${t.statusReason}` : '.'}` : 'Bu görevin süresi geçti.'} /> : null}

      {t.emergencyInstruction && (open || t.outcome === 'nonconforming') ? (
        <View style={{ borderWidth: 1, borderColor: tint.crit(0.3), backgroundColor: tint.crit(0.06), borderRadius: 28, padding: 14, gap: 6 }}>
          <Text style={type(10, 700, { ls: 0.1, color: C.crit })}>LİMİT DIŞI SONUÇTA · ONAYLI ACİL TALİMAT</Text>
          <Text style={type(13, 500, { lh: 1.5 })}>{t.emergencyInstruction}</Text>
        </View>
      ) : null}

      {open && t.requirements.map((r, i) => (
        <RequirementCard key={i} r={r} t={t} instruments={(instruments.data ?? []).filter(x => x.type === 'thermometer')} role={role} onAdd={add} base={base} />
      ))}

      {local.length > 0 && (
        <Card border={tint.warn(0.3)} style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 8 }}>
          <Eyebrow color={C.warn}>CİHAZDA BEKLEYEN KAYITLAR</Eyebrow>
          {local.map(o => (
            <View key={o.id} testID="local-op" style={{ gap: 2 }}>
              <Text style={type(12.5, 600)}>{o.label.replace(`${t.title}: `, '')}</Text>
              <Text style={type(11.5, 500, { color: OP_TEXT[o.status][1] })}>{OP_TEXT[o.status][0]}{o.error ? ` · ${o.error}` : ''}</Text>
            </View>
          ))}
          <GhostButton label="Eşitleme ekranı" height={36} size={12} onPress={() => router.push('/sync')} style={{ alignSelf: 'flex-start' }} />
        </Card>
      )}

      <ReportEvidence t={t} base={base} onChanged={q.reload} />

      {open && t.progress.missing.length > 0 && local.length === 0 && (
        <Text testID="task-missing" style={type(12, 400, { lh: 1.5, color: C.t3 })}>Eksik kanıt: {t.progress.missing.join(' · ')}</Text>
      )}
      {open ? (
        <PrimaryButton testID="task-complete" label={canComplete ? 'Görevi tamamla' : 'Kanıt bekleniyor'} disabled={!canComplete}
          onPress={() => add('tamamlama', `${base}/tasks/${id}/complete`, { clientCompletedAt: new Date().toISOString() })} />
      ) : completing ? (
        <Text style={[type(12.5, 600, { color: C.warn }), { textAlign: 'center' }]}>Tamamlama cihazda; sunucuya ulaşınca sonuç burada görünür.</Text>
      ) : null}
      {open ? <Text style={[type(11.5, 400, { color: C.t3 }), { textAlign: 'center' }]}>Zorunlu kanıt eksikse sunucu görevi kapatmaz.</Text> : null}
      {role !== 'staff' && siteId ? <AssignCard key={`${t.assignee?.id}-${t.seriesResponsible?.id}`} t={t} siteId={siteId} onChanged={q.reload} /> : null}

      <Tap onPress={() => router.push(`/obligation/${t.obligationId}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, boxShadow: '0 10px 34px rgba(60,80,120,0.09)', borderRadius: 24, backgroundColor: C.card, paddingVertical: 14, paddingHorizontal: 16 }}>
        <View style={{ width: 26, height: 26, borderRadius: 999, backgroundColor: tint.lime(0.14), alignItems: 'center', justifyContent: 'center' }}>
          <Text style={type(13, 700, { color: C.lime })}>?</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={type(13.5, 600)}>Bunu neden yapmam gerekiyor?</Text>
          <Text style={[type(11.5, 400, { color: C.t3 }), { marginTop: 2 }]}>Kural sürümü {t.rule.version} · eşleşen işletme bilgileri</Text>
        </View>
        <Chevron size={14} />
      </Tap>

      <TaskWhy t={t} role={role} />
      {windowed.data ? (() => {
        const same = bucketTasks(windowed.data).all.filter(x => x.id !== t.id && x.title === t.title && (x.equipment_name ?? null) === (t.equipment?.name ?? null) && new Date(x.due_at) <= new Date());
        const bad = same.filter(x => x.outcome === 'nonconforming').length;
        const late = same.filter(x => x.status === 'missed' || (x.status === 'open' && new Date(x.due_at) < new Date())).length;
        return (
          <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 6 }}>
            <Eyebrow>GEÇMİŞ · SON 14 GÜN</Eyebrow>
            <Text testID="task-history" style={type(12.5, 500, { color: bad || late ? C.warn : C.t2, lh: 1.45 })}>
              {same.length === 0 ? 'Bu kontrol için önceki kayıt yok.' : `${same.length} önceki kayıt · ${bad} uygunsuz · ${late} gecikmiş/kaçırılmış${bad >= 2 ? ' · tekrar eden uygunsuzluk' : ''}`}
            </Text>
          </Card>
        );
      })() : null}

      {t.assignmentHistory.length ? (
        <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 5 }}>
          <Eyebrow>SORUMLU GEÇMİŞİ</Eyebrow>
          {[...t.assignmentHistory].reverse().map((h, i) => (
            <Text key={i} testID={`task-assign-history-${i}`} style={type(12.5, 500, { color: C.t2, lh: 1.5 })}>
              {`${fmtDateTime(h.at)} · ${h.previous?.name ?? 'atanmamıştı'} → ${h.current?.name ?? 'atama kaldırıldı'} · ${h.changedBy.name ?? 'yönetici'}${h.source === 'bulk' ? ' (toplu)' : h.source === 'series' ? ' (seri)' : ''}${h.reason ? ` · ${h.reason}` : ''}`}
            </Text>
          ))}
        </Card>
      ) : null}

      {t.relatedTraining?.length ? (
        <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 8 }}>
          <Eyebrow>İLGİLİ EĞİTİMLER</Eyebrow>
          {t.relatedTraining.map(c => (
            <Text key={c.id} testID={`task-training-${c.id}`} onPress={() => router.push(`/training/${c.id}`)} style={type(12.5, 500, { color: C.info, lh: 1.45 })}>
              {c.title}{c.minutes ? ` · ${c.minutes} dk` : ''}{c.is_example ? ' · ÖRNEK İÇERİK' : ' · işletme içi'}
            </Text>
          ))}
          <Text style={type(11, 400, { color: C.t3 })}>Okumak isteğe bağlıdır; yöneticin ayrıca atayabilir.</Text>
        </Card>
      ) : null}

      {t.relatedDocuments?.length || t.relatedDocumentsHidden ? (
        <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 8 }}>
          <Eyebrow>İLGİLİ BELGELER</Eyebrow>
          {(t.relatedDocuments ?? []).map(d => {
            const v = d.latest;
            const fileTxt = !v ? 'Dosya yok' : v.file === 'stored' ? `Dosya var (sürüm ${v.version}) — varlık teyidi` : 'Dosya yüklenmedi';
            const revTxt = !v || v.file !== 'stored' ? null : v.review === 'unreviewed' ? 'İçerik incelenmedi' : v.review === 'verified' ? `İçerik incelendi: uygun · ${v.reviewedBy ?? ''}` : `İçerik incelendi: kabul edilmedi · ${v.reviewedBy ?? ''}`;
            const next = d.canReview ? 'Sıradaki adım: belgeyi aç ve içeriği incele.'
              : d.reviewBlockedReason === 'uploader' ? 'Bu sürümü sen yükledin; içeriği başka bir yetkili incelemelidir.'
              : d.reviewBlockedReason === 'no_permission' ? 'İçeriği incelemek için belge inceleme yetkisi gerekir; yöneticine ilet.' : null;
            return (
              <View key={d.id} testID={`task-doc-card-${d.id}`} style={{ gap: 3 }}>
                <Text testID={`task-doc-${d.id}`} onPress={() => router.push(`/documents/${d.id}`)} style={type(12.5, 600, { color: C.info, lh: 1.45 })}>{d.title} · {d.purpose}</Text>
                <Text testID={`task-doc-file-${d.id}`} style={type(12, 400, { color: C.t2, lh: 1.45 })}>{fileTxt}</Text>
                {revTxt ? <Text testID={`task-doc-review-${d.id}`} style={type(12, 500, { color: v?.review === 'verified' ? C.info : v?.review === 'rejected' ? C.crit : C.warn, lh: 1.45 })}>{revTxt}</Text> : null}
                {next ? <Text testID={`task-doc-next-${d.id}`} style={type(12, 400, { color: C.t2, lh: 1.45 })}>{next}</Text> : null}
                {d.canReview ? <GhostButton testID={`task-doc-review-btn-${d.id}`} label="İçeriği incele" height={36} size={12} style={{ alignSelf: 'flex-start' }} onPress={() => router.push(`/documents/${d.id}`)} /> : null}
              </View>
            );
          })}
          {t.relatedDocumentsHidden ? (
            <Text testID="task-doc-hidden" style={type(12, 400, { color: C.t2, lh: 1.45 })}>Bu kontrole {t.relatedDocumentsHidden} belge bağlı; içeriğini görme yetkin yok. Sen yalnız dosyaların var olduğunu teyit edersin; içeriği yetkili yönetici belge kasasında inceler.</Text>
          ) : null}
          {t.documentHistory?.length ? (
            <View testID="task-doc-history" style={{ gap: 2, marginTop: 4 }}>
              <Text style={type(11, 600, { color: C.t3 })}>BELGE GEÇMİŞİ</Text>
              {t.documentHistory.map((h, i) => (
                <Text key={i} style={type(11.5, 400, { color: C.t2, lh: 1.4 })}>{fmtDateTime(h.at)} · {h.actor} · {h.title}{h.version ? ` · sürüm ${h.version}` : ''} · {h.action}</Text>
              ))}
            </View>
          ) : null}
        </Card>
      ) : role !== 'staff' ? (
        <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 8 }}>
          <Eyebrow>İLGİLİ BELGELER</Eyebrow>
          <Text testID="task-doc-none" style={type(12.5, 400, { color: C.t2, lh: 1.45 })}>Bu kontrole bağlı belge yok. Belgeyi kasaya ekle; belgenin sayfasında “Nerede kullanılıyor” bölümünden bu kontrolü seç.</Text>
          <GhostButton testID="task-doc-add" label="Belge kasasına ekle" height={36} size={12} style={{ alignSelf: 'flex-start' }} onPress={() => router.push('/documents/new' as never)} />
        </Card>
      ) : null}

      {(t.measurements.length > 0 || t.evidence.length > 0) && (
        <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 8 }}>
          <Eyebrow>SUNUCUDAKİ KAYITLAR</Eyebrow>
          {t.measurements.map(m => (
            <Text key={m.id} style={type(12.5, 500, { color: m.within_limit ? C.t1 : C.crit })}>
              Ölçüm {m.value} {m.unit} · {m.within_limit ? 'limit içinde' : 'LİMİT DIŞI'} · ölçüm {fmtDateTime(m.measured_at)} · kayıt {fmtDateTime(m.recorded_at)} · kalibrasyon: {m.calibration_status === 'valid' ? 'geçerli' : m.calibration_status === 'expired' ? 'süresi dolmuş' : 'bilinmiyor'}
            </Text>
          ))}
          {t.evidence.map(e => (
            <Text key={e.id} style={type(12.5, 500, { color: e.status === 'rejected' ? C.crit : e.status === 'pending_upload' ? C.warn : C.t1 })}>
              {labelOf(e.kind)} · {e.status === 'stored' ? 'saklandı' : e.status === 'pending_upload' ? 'yükleme tamamlanmadı' : `reddedildi: ${e.rejection_reason}`}
            </Text>
          ))}
        </Card>
      )}

    </Screen>
  );
}

const REQ_TEXT = (r: Requirement) => r.kind === 'measurement' ? `${quantityTitle(r.quantity)} ölçümü gir (${r.unit})`
  : r.kind === 'photo' ? `En az ${r.min} fotoğraf ekle` : r.kind === 'document' ? `En az ${r.min} belge ekle${r.acceptsServiceReport ? ' ya da incelenmiş servis raporunu seç' : ''}`
  : r.kind === 'checklist' ? `Kontrol listesini yanıtla (${r.items.length} madde)` : r.kind === 'note' ? 'Açıklama yaz' : 'Yetkili onayı al';
const SEVERITY_RISK = { critical: "Kritik kontrol: süresi geçerse Risk Merkezi'nde kritik kalem olur ve denetimde kayıt eksikliği olarak görülebilir.",
  major: "Önemli kontrol: süresi geçerse gecikmiş kontrol olarak Risk Merkezi'ne düşer.", minor: 'İyileştirme kontrolü: süresi geçerse gecikmiş olarak görünür.' } as const;

/** Why the task exists, its legal basis, dates, who is responsible, what happens if it is not done, what to do and which services were asked for. */
/**
 * The rule of this task accepts a service report as its document evidence: choose a reviewed latest version instead of uploading the
 * file again. Other steps (measurement, note, photo, approval) stay required, so the missing ones are named here. A closed task shows
 * the version it rested on.
 */
type ReportLink = NonNullable<NonNullable<TaskDetail['reportEvidence']>['links']>[number];
/** How the report a task rested on relates to the task, in words an auditor can check. */
function relationLine(l: ReportLink): string {
  if (l.relation === 'linked') return `\nBu rapor başka bir vakanın servisine ait (${l.caseTitle ?? 'vaka'}); servis ${l.linkedCaseTitle ?? 'bu ekipmanın bir vakası'} vakasıyla ${l.linkedBy ?? '—'} tarafından ${l.linkedAt ? fmtDateTime(l.linkedAt) : ''} ilişkilendirildi. Dayanak: ${l.linkBasis ?? '—'}`;
  if (l.relation === 'sole') return `\nRapor, bu ekipmanın o dönemdeki tek vakasının servisine ait (${l.caseTitle ?? 'vaka'}).`;
  if (l.relation === 'declared') return `\nEski kayıt · rapor başka bir vakanın servisine ait (${l.caseTitle ?? 'vaka'}); servis–vaka ilişkisi kaydı yok, yalnız serbest metin gerekçe: ${l.basisNote ?? '—'}`;
  if (l.relation === 'legacy') return `\nEski kayıt · ilişkinin türü kaydedilmemiş${l.caseTitle ? ` (rapor “${l.caseTitle}” vakasının servisine ait; bu görevle ilişkisi kayıt kimlikleriyle doğrulanamıyor)` : ''}.`;
  return '';
}
function ReportEvidence({ t, base, onChanged }: { t: TaskDetail; base: string; onChanged: () => void }) {
  const { call } = useSession();
  const { showToast } = useUi();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const re = t.reportEvidence;
  // No report section for someone without document access: say who can pick the report instead of leaving the instruction hanging.
  if (!re && t.status === 'open' && t.requirements.some(r => r.kind === 'document' && r.acceptsServiceReport)) return (
    <View testID="task-report-restricted"><Card border={tint.info(0.3)} style={{ paddingVertical: 15, paddingHorizontal: 16 }}>
      <Text style={type(12.5, 500, { color: C.t2, lh: 1.5 })}>Belge kasasındaki servis raporunu bu hesap göremez. İncelenmiş raporu belge okuma yetkisi olan yönetici kanıt olarak seçer; yöneticine ilet.</Text>
    </Card></View>
  );
  if (!re || !re.accepted) return null;
  const open = t.status === 'open';
  const missing = t.progress.missing;
  const use = async (o: NonNullable<TaskDetail['reportEvidence']>['options'][number]) => {
    setBusy(o.documentId); setError(null);
    try {
      await call('POST', `${base}/tasks/${t.id}/report-evidence`, { documentId: o.documentId, versionId: o.versionId });
      showToast('Servis raporu göreve bağlandı', `Sürüm ${o.version} belge kanıtı olarak kullanılacak.`, 'ok');
      onChanged();
    } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const basis = re.links.filter(l => l.completionBasis);
  return (
    <View testID="task-report-evidence"><Card border={tint.info(0.3)} style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 8 }}>
      <Eyebrow color={C.info}>SERVİS RAPORUNU KANIT OLARAK KULLAN</Eyebrow>
      {!open ? (
        basis.length ? basis.map(l => (
          <Text key={l.id} testID="task-report-basis" style={type(12.5, 500, { lh: 1.45 })}>
            Görev şu rapor sürümüne dayanarak kapandı: {l.documentTitle} · sürüm {l.version} ({fmtDateTime(l.selectedAt)}, {l.selectedBy} seçti){l.fileSha256 ? ` · özet ${l.fileSha256.slice(0, 12)}…` : ''}
            {relationLine(l)}
          </Text>
        )) : <Text style={type(12, 400, { color: C.t2, lh: 1.45 })}>Bu görev kendi yüklenen belgesiyle kapandı; servis raporuna dayanmadı.</Text>
      ) : (
        <>
          <Text style={type(12, 400, { color: C.t2, lh: 1.45 })}>Bu görevin kuralı belge kanıtı yerine incelenmiş servis raporunu kabul eder. Yalnız aynı şubenin, olumlu incelenmiş güncel rapor sürümü seçilebilir; dosyayı yeniden yüklemen gerekmez. Başka vakanın servisi, vaka ekranında bu ekipmanın bir vakasıyla ilişkilendirilmedikçe yalnız destekleyici ek olarak görünür.</Text>
          {re.options.length === 0 ? <Text testID="task-report-none" style={type(12, 500, { color: C.t3, lh: 1.45 })}>Bu göreve bağlı servis raporu yok. Servis talebini görevden aç ya da belgeyi kendin yükle.</Text> : null}
          {re.options.map(o => (
            <View key={o.documentId} testID={`task-report-option-${o.documentId}`} style={{ gap: 4 }}>
              <Text style={type(13, 600, { lh: 1.35 })}>{o.requestTitle} · sürüm {o.version}</Text>
              <Text style={type(11.5, 400, { color: C.t2, lh: 1.45 })}>Şube: {o.siteName}{o.equipmentName ? ` · Ekipman: ${o.equipmentName}` : ''}</Text>
              <Text style={type(11.5, 400, { color: C.t2, lh: 1.45 })}>{o.serviceDate ? `Rapor ${fmtDateTime(o.serviceDate)}` : ''}{o.requestCreatedAt ? ` · talep ${fmtDateTime(o.requestCreatedAt)}` : ''}{o.providerName ? ` · Uzman: ${o.providerName}` : ''}</Text>
              {o.relation === 'direct' ? <Text style={type(11.5, 500, { color: C.t2, lh: 1.45 })}>Bu göreve veya bu görevin vakasına doğrudan bağlı servis.</Text> : null}
              {o.relation === 'sole' ? <Text style={type(11.5, 500, { color: C.t2, lh: 1.45 })}>Vaka: {o.caseTitle ?? '—'}{o.caseDetectedAt ? ` (${fmtDateTime(o.caseDetectedAt)})` : ''} · bu ekipmanın o dönemdeki tek vakası.</Text> : null}
              {o.relation === 'linked' ? (
                <Text testID={`task-report-linked-${o.documentId}`} style={type(11.5, 500, { color: C.t2, lh: 1.45 })}>
                  Başka vakanın servisi: {o.caseTitle ?? '—'}. {o.linkedCaseTitle ?? 'Bu ekipmanın bir vakası'} vakasıyla {o.linkedBy ?? '—'} ilişkilendirdi{o.linkedAt ? ` (${fmtDateTime(o.linkedAt)})` : ''}. Dayanak: {o.linkBasis ?? '—'}
                </Text>
              ) : null}
              {o.relation === 'equipment' ? (
                <Text testID={`task-report-other-${o.documentId}`} style={type(12, 600, { color: C.warn, lh: 1.45 })}>
                  Destekleyici ek · başka vakanın servisi: {o.caseTitle ?? '—'}{o.caseDetectedAt ? ` (${fmtDateTime(o.caseDetectedAt)})` : ''}. Bu ekipmanın bir vakasıyla ilişkisi kayıtlı değil.
                </Text>
              ) : null}
              {o.selected ? <Text testID={`task-report-selected-${o.documentId}`} style={type(12, 600, { color: C.lime })}>Seçili: sürüm {o.version} göreve bağlı</Text>
                : o.reason ? <Text testID={`task-report-reason-${o.documentId}`} style={type(12, 500, { color: C.warn, lh: 1.45 })}>Zorunlu kanıt olarak seçilemez: {o.reason}</Text>
                : <PrimaryButton testID={`task-report-use-${o.documentId}`} label="İncelenmiş servis raporunu kanıt olarak kullan" disabled={busy !== null} onPress={() => use(o)} />}
            </View>
          ))}
          {re.links.filter(l => !l.counts && l.reason).map(l => (
            <Text key={l.id} testID="task-report-stale" style={type(12, 500, { color: C.warn, lh: 1.45 })}>Sürüm {l.version} artık sayılmıyor: {l.reason}</Text>
          ))}
          {missing.length > 0 ? (
            <Text testID="task-report-missing" style={type(12, 600, { color: C.warn, lh: 1.5 })}>
              Görevin kapanması için kalan adımlar: {missing.join(' · ')}. Servis raporu yalnız belge adımını karşılar.
            </Text>
          ) : <Text testID="task-report-ready" style={type(12, 600, { color: C.lime, lh: 1.45 })}>Tüm kanıt adımları tamam; görevi tamamlayabilirsin.</Text>}
          {error ? <Text testID="task-report-error" style={type(12, 500, { color: C.crit, lh: 1.45 })}>{error}</Text> : null}
        </>
      )}
    </Card></View>
  );
}

const REVIEW_TR = { unreviewed: ['İNCELEME BEKLİYOR', C.warn], verified: ['İNCELENDİ', C.lime], rejected: ['KABUL EDİLMEDİ', C.crit] } as const;
/** Report files the experts delivered for this task's services: site, request, review state, versions; the task stays open until the latest is reviewed. */
function ServiceReports({ t }: { t: TaskDetail }) {
  const sr = t.serviceReports;
  if (!sr || sr.reports.length === 0) return null;
  return (
    <View testID="task-reports"><Card border={sr.blocked ? tint.warn(0.3) : tint.lime(0.3)} style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 8 }}>
      <Eyebrow color={sr.blocked ? C.warn : C.lime}>SERVİS RAPORU</Eyebrow>
      {sr.reports.map(r => (
        <View key={r.documentId} testID={`task-report-${r.documentId}`} style={{ gap: 4 }}>
          <Text style={type(13, 600, { lh: 1.35 })}>{r.requestTitle}</Text>
          <Text style={type(11.5, 400, { color: C.t2, lh: 1.45 })}>Şube: {r.siteName} · Uzman: {r.providerName}{r.relation === 'equipment' ? ` · destekleyici ek, başka vaka: ${r.caseTitle ?? '—'}` : ''}</Text>
          {r.versions.map(v => (
            <Text key={v.version} style={type(11.5, v.isLatest ? 600 : 400, { color: v.isLatest ? C.t1 : C.t3, lh: 1.45 })}>
              Sürüm {v.version}{v.isLatest ? ' · SON SÜRÜM' : ' · önceki'} · <Text style={{ color: REVIEW_TR[v.reviewStatus][1] }}>{REVIEW_TR[v.reviewStatus][0]}</Text>{v.reviewNotes ? ` · ${v.reviewNotes}` : ''}
            </Text>
          ))}
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <GhostButton testID={`task-report-open-${r.documentId}`} label="Raporu belge kasasında aç" height={36} size={12} onPress={() => router.push(`/documents/${r.documentId}` as never)} />
            <GhostButton label="Servis talebi" height={36} size={12} onPress={() => router.push(`/service/${r.requestId}` as never)} />
          </View>
        </View>
      ))}
      <Text testID="task-reports-note" style={type(11.5, 500, { color: sr.blocked ? C.warn : C.lime, lh: 1.45 })}>
        {sr.blocked ? `Görev açık kalır: ${sr.reason ?? 'rapor dosyası incelenmedi.'} Teslim kabulü dosyanın doğrulandığı anlamına gelmez.` : t.status === 'open' ? 'Son rapor sürümü incelendi; görev diğer kanıtlar tamamlanınca kapatılabilir.' : 'Görev kapalı; sonradan gelen rapor revizyonları kapanış kaydını değiştirmez.'}
      </Text>
    </Card></View>
  );
}

function TaskWhy({ t, role }: { t: TaskDetail; role: string | null }) {
  const manager = role === 'owner' || role === 'hq_manager' || role === 'site_manager';
  const hasLimit = t.requirements.some(r => r.kind === 'measurement');
  return (
    <>
      <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 6 }}>
        <Eyebrow>NEDEN GEREKLİ</Eyebrow>
        <Text testID="task-why" style={type(13, 600, { lh: 1.4 })}>{t.rule.title ?? t.title}</Text>
        {t.rule.summary ? <Text style={type(12.5, 400, { color: C.t2, lh: 1.5 })}>{t.rule.summary}</Text> : null}
        {t.why?.text ? <Text testID="task-why-text" style={type(12.5, 500, { color: C.t1, lh: 1.5 })}>{t.why.text}</Text> : null}
        {t.why?.obligationId && role !== 'staff' ? <GhostButton testID="task-why-open" label="Yanıtı ve kaynağı aç" height={36} size={12} style={{ alignSelf: 'flex-start' }} onPress={() => router.push(`/obligation/${t.why!.obligationId}`)} /> : null}
        {t.basis?.note ? <Text testID="task-basis-note" style={type(11.5, 500, { color: C.warn, lh: 1.45 })}>{t.basis.note}</Text> : null}
        <Text testID="task-legal" style={type(11.5, 500, { color: t.legalBasis?.length ? C.t2 : C.warn, lh: 1.45 })}>
          {t.legalBasis?.length ? t.legalBasis.map(p => `${p.source_title}${p.issuer ? ` (${p.issuer})` : ''} · ${p.ref}${p.is_example ? ' · ÖRNEK KAYNAK' : ''}`).join(' · ')
            : 'Doğrulanmış yasal dayanak kaydı yok (örnek kural); bu görev yasal zorunluluk olarak sunulmaz.'}
        </Text>
      </Card>
      <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 5 }}>
        <Eyebrow>TARİHLER</Eyebrow>
        <Text testID="task-dates" style={type(12.5, 500, { color: C.t2, lh: 1.55 })}>
          {`Son tamamlanma: ${t.lastCompletedAt ? fmtDateTime(t.lastCompletedAt) : 'henüz tamamlanmadı'}
Bu kontrolün son tarihi: ${fmtDateTime(t.dueAt)}
Sonraki kontrol: ${t.nextDueAt ? fmtDateTime(t.nextDueAt) : 'planlanmış sonraki yok'}`}
        </Text>
      </Card>
      <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 5 }}>
        <Eyebrow>YAPILACAKLAR</Eyebrow>
        {t.requirements.map((r, i) => <Text key={i} style={type(12.5, 500, { color: C.t2, lh: 1.45 })}>{i + 1}. {REQ_TEXT(r)}</Text>)}
        <Text style={type(12.5, 500, { color: C.t2, lh: 1.45 })}>{t.requirements.length + 1}. Görevi tamamla; kanıt eksikse sunucu kapatmaz.</Text>
      </Card>
      <Card border={tint.warn(0.25)} style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 5 }}>
        <Eyebrow color={C.warn}>TAMAMLANMAZSA</Eyebrow>
        <Text testID="task-risk" style={type(12.5, 500, { color: C.t2, lh: 1.5 })}>{SEVERITY_RISK[t.severity]}{hasLimit ? ' Ölçüm limit dışı çıkarsa uygunsuzluk açılır ve takip gerekir.' : ''}</Text>
        <Text style={type(11.5, 500, { color: C.t3 })}>Olası ceza tutarı: modellenmedi (doğrulanmış ceza tablosu yok).</Text>
      </Card>
      <ServiceReports t={t} />
      {manager || (t.services?.length ?? 0) > 0 ? (
        <Card style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 8 }}>
          <Eyebrow>SERVİS</Eyebrow>
          {(t.services ?? []).length === 0 ? <Text style={type(12.5, 400, { color: C.t2, lh: 1.45 })}>Bu görev için servis talebi yok.</Text> : null}
          {(t.services ?? []).map(sv => (
            <Tap key={sv.id} testID={`task-service-${sv.id}`} onPress={() => router.push(`/service/${sv.id}`)}>
              <Text style={type(12.5, 600, { color: C.info })}>{sv.title} · {({ open: 'teklif bekliyor', awarded: 'iş verildi', completed: 'tamamlandı', cancelled: 'iptal' } as Record<string, string>)[sv.status] ?? sv.status} ›</Text>
            </Tap>
          ))}
          {manager && t.status === 'open' ? <GhostButton testID="task-find-service" label="Servis bul" height={40} size={12.5} color={C.lime} border={tint.lime(0.35)}
            onPress={() => router.push(`/service/new?taskId=${t.id}&siteId=${t.siteId ?? ''}&title=${encodeURIComponent(`${t.title}${t.equipment ? ` · ${t.equipment.name}` : ''}`)}` as never)} /> : null}
        </Card>
      ) : null}
    </>
  );
}

/** What the server already holds for this requirement, shown where it was entered. */
function Recorded({ text, bad }: { text: string; bad?: boolean }) {
  return <Text testID="req-recorded" style={[type(12.5, 700, { color: bad ? C.crit : C.lime, lh: 1.4 }), { marginTop: 8 }]}>{bad ? '⚠' : '✓'} {text}</Text>;
}

const labelOf = (k: string) => ({ photo: 'Fotoğraf', document: 'Belge', note: 'Not', checklist: 'Kontrol listesi', approval: 'Onay', device_record: 'Cihaz kaydı' } as Record<string, string>)[k] ?? k;

function RequirementCard({ r, t, instruments, role, onAdd, base }: {
  r: Requirement; t: TaskDetail; instruments: Instrument[]; role: string | null; base: string;
  onAdd: (label: string, path: string, body: unknown, file?: Op['file']) => void;
}) {
  const [value, setValue] = useState('');
  const [instrument, setInstrument] = useState<string | null>(instruments[0]?.id ?? null);
  const [note, setNote] = useState('');
  const [answers, setAnswers] = useState<Record<string, 'pass' | 'fail' | 'na'>>({});
  const [error, setError] = useState<string | null>(null);
  const path = `${base}/tasks/${t.id}`;
  const stored = (kind: string) => t.evidence.filter(e => e.kind === kind && e.status === 'stored').length;

  if (r.kind === 'measurement') {
    const limit = t.limits.find(l => l.quantity === r.quantity && l.equipmentType === t.equipment?.type);
    const num = Number(value.replace(',', '.'));
    const valid = value.trim() !== '' && Number.isFinite(num);
    const outside = valid && limit && ((limit.min !== null && num < limit.min) || (limit.max !== null && num > limit.max));
    return (
      <Card>
        <Eyebrow>ÖLÇÜM · ZORUNLU</Eyebrow>
        {t.measurements.filter(m => m.quantity === r.quantity).map(m => <Recorded key={m.id} bad={!m.within_limit} text={`Kaydedildi: ${String(m.value).replace('.', ',')} ${m.unit} · ${m.within_limit ? 'limit içinde' : 'LİMİT DIŞI'}`} />)}
        <Text style={[type(13, 600), { marginTop: 10 }]}>Ölçülen {quantityLabel(r.quantity)} ({r.unit})</Text>
        <Text style={[type(11.5, 400, { color: C.t3 }), { marginTop: 3 }]}>
          {limit ? `Kabul aralığı: ${limit.min ?? '—'} … ${limit.max ?? '—'} ${limit.unit}${LIMIT_BASIS[limit.basis] ?? ''}` : 'Bu ekipman için limit tanımlı değil; sunucu kaydı reddeder.'}
        </Text>
        <View style={{ marginTop: 10, gap: 4 }}>
          <ValueField testID="measure-value" label={`Ölçülen ${quantityLabel(r.quantity)}`} unit={r.unit} value={value} onChangeText={setValue} start={limit && limit.max !== null ? limit.max : 0} />
          {limit && limit.min !== null && limit.max !== null ? <RangeScale lo={limit.min} hi={limit.max} value={valid ? num : null} unit={limit.unit} /> : null}
          {valid && limit ? (outside ? <StatusTag tone="crit" label="Limit dışı · uygunsuzluk açılır" /> : <StatusTag tone="ok" label="Limit içinde" />) : null}
          <GhostButton testID="measure-save" label="Ölçümü kaydet" height={56} disabled={!valid} style={{ marginTop: 6 }}
            why={valid ? undefined : 'Kaydetmek için değeri gir.'}
            onPress={() => { onAdd(`ölçüm ${num} ${r.unit}`, `${path}/measurements`, { quantity: r.quantity, value: num, unit: r.unit, measuredAt: new Date().toISOString(), instrumentId: instrument }); setValue(''); }} />
        </View>
        {instruments.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
            {instruments.map(i => (
              <Tap key={i.id} onPress={() => setInstrument(i.id)} style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: instrument === i.id ? tint.lime(0.4) : C.bd }}>
                <Text style={type(11.5, 600, { color: instrument === i.id ? C.lime : C.t2 })}>{i.name}</Text>
              </Tap>
            ))}
          </View>
        )}
        {outside ? (
          <Rise duration={200} style={{ flexDirection: 'row', gap: 10, borderWidth: 1, borderColor: tint.crit(0.3), backgroundColor: tint.crit(0.08), borderRadius: 22, padding: 13, marginTop: 12 }}>
            <View style={{ marginTop: 1 }}><WarnIcon size={15} stroke={2.2} /></View>
            <View style={{ flex: 1 }}>
              <Text style={type(13, 600, { color: C.crit })}>Limit dışı — yine de kaydedebilirsin</Text>
              <Text style={[type(11.5, 400, { lh: 1.45, color: C.t2 }), { marginTop: 3 }]}>Kontrol "yapıldı, uygunsuz" olarak kapanır ve uygunsuzluk açılır. Gerçek değeri gir.</Text>
            </View>
          </Rise>
        ) : null}
      </Card>
    );
  }

  if (r.kind === 'photo' || r.kind === 'document') {
    // Browsers only offer the hashing API on secure pages (https or localhost).
    const insecureWeb = Platform.OS === 'web' && !globalThis.crypto?.subtle;
    const pick = async () => {
      setError(null);
      if (insecureWeb) { setError(INSECURE_WEB); return; }
      try {
        const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5, base64: true };
        let res = Platform.OS === 'web' ? await ImagePicker.launchImageLibraryAsync(opts) : await ImagePicker.launchCameraAsync(opts);
        if (res.canceled && Platform.OS !== 'web') res = await ImagePicker.launchImageLibraryAsync(opts);
        if (res.canceled) return;
        const a = res.assets[0]!;
        const b64 = a.base64 ?? (a.uri.startsWith('data:') ? a.uri.split(',')[1] : null);
        const mime = a.mimeType ?? (a.uri.startsWith('data:') ? a.uri.slice(5, a.uri.indexOf(';')) : 'image/jpeg');
        if (!b64) throw new Error('Fotoğraf okunamadı.');
        if (!['image/jpeg', 'image/png'].includes(mime)) throw new Error('Yalnızca JPEG veya PNG kabul edilir.');
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes);
        const sha256 = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
        onAdd(r.kind === 'photo' ? 'fotoğraf' : 'belge', `${path}/evidence`, { kind: r.kind, mime, sha256, sizeBytes: bytes.length }, { base64: b64, mime, sha256, size: bytes.length });
      } catch (e) { setError((e as Error).message); }
    };
    return (
      <Card>
        <Eyebrow>{r.kind === 'photo' ? 'FOTOĞRAF' : 'BELGE'} · EN AZ {r.min}</Eyebrow>
        {stored(r.kind) > 0 ? <Recorded text={`Kaydedildi: ${stored(r.kind)} ${r.kind === 'photo' ? 'fotoğraf' : 'belge'}`} /> : null}
        <View style={{ marginTop: 10 }}>
          <EvidenceStatus testID="photo-add" title={r.kind === 'photo' ? 'Fotoğraf' : 'Belge'} state={stored(r.kind) >= r.min ? 'stored' : 'missing'}
            detail={stored(r.kind) > 0 ? `${stored(r.kind)} kayıtlı · en az ${r.min}` : `En az ${r.min} ${r.kind === 'photo' ? 'fotoğraf' : 'belge'} gerekir`}
            actionLabel={Platform.OS === 'web' ? 'Fotoğraf seç' : 'Fotoğraf çek'} onPress={pick} />
        </View>
        <Text style={[type(11, 400, { color: C.t3, lh: 1.4 }), { marginTop: 8 }]}>Dosyanın özeti (SHA-256) cihazda hesaplanır; sunucu aynı özeti doğrulamadan kanıt saymaz.</Text>
        {insecureWeb ? <Text testID="insecure-web" style={[type(11.5, 600, { color: C.warn, lh: 1.45 }), { marginTop: 8 }]}>{INSECURE_WEB}</Text> : null}
        {error ? <ErrorBox message={error} /> : null}
      </Card>
    );
  }

  if (r.kind === 'checklist') {
    const all = r.items.every(i => answers[i.id]);
    return (
      <Card>
        <Eyebrow>KONTROL LİSTESİ</Eyebrow>
        {stored('checklist') > 0 ? <Recorded text="Kontrol listesi kaydedildi" /> : null}
        <View style={{ gap: 10, marginTop: 12 }}>
          {r.items.map(i => (
            <View key={i.id} style={{ gap: 6 }}>
              <Text style={type(13, 600)}>{i.label}{i.critical ? '  ·  kritik' : ''}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {([['pass', 'Uygun'], ['fail', 'Uygun değil'], ['na', 'Yok / uygulanmaz']] as const).map(([v, label]) => {
                  const on = answers[i.id] === v;
                  const bad = v === 'fail';
                  return (
                    <Tap key={v} testID={`check-${i.id}-${v}`} onPress={() => setAnswers(a => ({ ...a, [i.id]: v }))} style={{ flex: 1, minHeight: 44, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
                      borderColor: on ? (bad ? tint.crit(0.5) : tint.lime(0.45)) : C.bds, backgroundColor: on ? (bad ? tint.crit(0.12) : tint.lime(0.1)) : C.chip }}>
                      <Text style={[type(11.5, 600, { color: on ? (bad ? C.crit : C.lime) : C.t2 }), { textAlign: 'center' }]}>{label}</Text>
                    </Tap>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
        <GhostButton testID="check-save" label="Listeyi kaydet" disabled={!all} style={{ marginTop: 12 }} onPress={() => onAdd('kontrol listesi', `${path}/evidence`, { kind: 'checklist', answers })} />
      </Card>
    );
  }

  if (r.kind === 'note') {
    return (
      <Card>
        <Eyebrow>AÇIKLAMA {r.requiredWhen === 'nonconforming' ? '· SONUÇ UYGUNSUZSA ZORUNLU' : '· ZORUNLU'}</Eyebrow>
        {stored('note') > 0 ? <Recorded text="Not kaydedildi" /> : null}
        <View style={{ marginTop: 10 }}><Field testID="note-text" value={note} onChangeText={setNote} multiline placeholder="Ne gördün, ne yaptın?" /></View>
        <GhostButton testID="note-save" label="Notu kaydet" disabled={note.trim().length < 3} why={shortWhy(note, 3, 'Not')} style={{ marginTop: 10 }} onPress={() => { onAdd('not', `${path}/evidence`, { kind: 'note', text: note.trim() }); setNote(''); }} />
      </Card>
    );
  }

  if (r.kind === 'approval') {
    const mine = role === r.role;
    return (
      <Card>
        <Eyebrow>YETKİLİ ONAYI · {r.role}</Eyebrow>
        <Text style={[type(12.5, 400, { color: C.t2, lh: 1.5 }), { marginTop: 8 }]}>{mine ? 'Bu kontrolü sen onaylayabilirsin.' : 'Bu onayı yalnızca ilgili rol verebilir.'}</Text>
        {mine ? <GhostButton label="Onaylıyorum" style={{ marginTop: 10 }} onPress={() => onAdd('onay', `${path}/evidence`, { kind: 'approval', role: r.role })} /> : null}
      </Card>
    );
  }
  return null;
}
