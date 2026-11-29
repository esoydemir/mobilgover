import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { errorText } from '../../api/client';
import { useSession } from '../../api/session';
import { useApi } from '../../api/useApi';
import { Screen } from '../../components/Screen';
import { ErrorBox, Field, Loading } from '../../components/states';
import { Card, Eyebrow, FilterChip, GhostButton, Pill, PrimaryButton, Tap, shortWhy } from '../../components/ui';
import { useUi } from '../../state/app';
import { fmtDateTime } from '../../features/dates';
import { ExtractionCard, QrCard } from '../../features/Group4';
import { DOC_STATUS, DOC_TYPE, ISSUER_METHOD, STATUS_NOTE, fmtDay, fmtRange, issuerLine, type IssuerCheck } from '../../features/documents';
import { SCAN_LABEL, usePollWhilePending, useRetryScan, type ScanState } from '../../features/scan';
import { ACCEPTED, TYPE_LABEL, fileMeta, fmtSize, openEvidence, pickFile, uploadBytes, type Picked } from '../../features/files';
import { C, tint, type } from '../../theme';

type Version = { id: string; version: number; valid_from: string | null; valid_until: string | null; notes: string | null; review_status: 'unreviewed' | 'verified' | 'rejected';
  review_notes: string | null; reviewed_at: string | null; reviewed_by_name: string | null; uploaded_by_name: string; uploaded_at: string;
  issuer_check_method: string | null; issuer_check_ref: string | null; issuer_check_notes: string | null; issuer_checked_at: string | null; issuer_checked_by_name: string | null;
  evidence_id: string | null; file_status: string | null; mime: string | null; size_bytes: number | null; declared_sha256: string | null; file_rejection: string | null;
  canReview: boolean; reviewBlockedReason: string | null; canRecordIssuerCheck: boolean; canRetryUpload: boolean; isLatest: boolean; scan: ScanState | null };
type Origin = { requestId: string; requestTitle: string; requestStatus: string; jobStatus: string; siteName: string; providerName: string; taskId: string | null; taskTitle: string | null; taskDueAt: string | null; taskStatus: string | null };
type DocDetail = { id: string; docType: string; title: string; issuer: string | null; documentNo: string | null; siteId: string | null; siteName: string | null; equipmentName: string | null;
  issuerCheck: IssuerCheck; status: string; expiring: boolean; notYetValid: boolean; currentVersionId: string | null; validFrom: string | null; validUntil: string | null; expiryWarningDays: number;
  endKind?: 'dated' | 'none' | 'unknown'; infoNeeded?: boolean; reviewOn?: string | null; keepPurpose?: string | null;
  latestRejection?: { version: number; reason: string } | null; stillValid?: { version: number; validUntil: string | null; remainingDays: number | null } | null;
  satisfiesObligations?: { ref: string; name: string; purpose: string }[];
  maxUploadBytes: number; shares: { id: string; site_id: string; site_name: string }[]; versions: Version[];
  permissions: { write: boolean; review: boolean; share: boolean }; origin: Origin | null;
  uses: { id: string; kind: string; kindLabel: string; name: string; purpose: string; createdBy: string }[] };

const isDay = (v: string) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v);
const REVIEW: Record<string, [string, string]> = { unreviewed: ['İNCELEME BEKLİYOR', C.warn], verified: ['KURUM İÇİ İNCELENDİ', C.info], rejected: ['REDDEDİLDİ', C.crit] };
const typesText = ACCEPTED.document.map(m => TYPE_LABEL[m]).join(', ');
const fileName = (d: DocDetail, v: Version) => `${d.title} - surum ${v.version}${v.mime === 'application/pdf' ? '.pdf' : v.mime === 'image/png' ? '.png' : '.jpg'}`;

export default function DocumentRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { company, token } = useSession();
  const q = useApi<DocDetail>(company ? `/companies/${company.id}/documents/${id}` : null);
  const d = q.data;
  const [err, setErr] = useState<string | null>(null);
  const open = async (v: Version, download: boolean) => {
    setErr(null);
    try { await openEvidence(token, company!.id, v.evidence_id!, { download, name: fileName(d!, v) }); } catch (e) { setErr((e as Error).message); }
  };
  const st = d ? DOC_STATUS[d.status] ?? DOC_STATUS.no_file! : null;
  // A renewal that is uploaded but not reviewed: the status above still speaks for the older version.
  const waiting = d?.currentVersionId ? d.versions.find(v => v.isLatest && v.id !== d.currentVersionId && v.review_status === 'unreviewed') : undefined;
  const basisNo = d?.versions.find(v => v.id === d.currentVersionId)?.version;
  return (
    <Screen title="Belge" titleEn="Document" onRefresh={q.reload} refreshing={q.loading}>
      {q.error ? <ErrorBox message={q.error} onRetry={q.reload} /> : null}
      {!d || !st ? (q.error ? null : <Loading />) : (
        <>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Pill label={st[0]} fg={st[1]} bg={st[2]} />
            {d.expiring ? <Pill label="SÜRESİ YAKLAŞIYOR" fg={C.warn} bg={tint.warn(0.14)} /> : null}
            {d.notYetValid ? <Pill label="HENÜZ YÜRÜRLÜKTE DEĞİL" fg={C.info} bg={tint.info(0.14)} /> : null}
          </View>
          <Text style={type(23, 600, { ls: -0.03, lh: 1.15 })}>{d.title}</Text>
          <Text style={type(12.5, 400, { color: C.t2, lh: 1.5 })}>
            {DOC_TYPE[d.docType] ?? d.docType} · {d.equipmentName ? `Ekipman: ${d.equipmentName}` : d.siteName ? `Şube: ${d.siteName}` : 'İşletme geneli'}
            {d.issuer ? ` · ${d.issuer}` : ''}{d.documentNo ? ` · no ${d.documentNo}` : ''}
          </Text>
          <Card style={{ gap: 6 }}>
            <Eyebrow>DURUM VE GEÇERLİLİK</Eyebrow>
            <Text testID="doc-status-note" style={type(12.5, 400, { color: C.t2, lh: 1.5 })}>{STATUS_NOTE[d.status]}</Text>
            {waiting ? <Text testID="doc-pending-version" style={type(12.5, 600, { color: C.warn, lh: 1.45 })}>{waiting.file_status === 'stored' ? `Sürüm ${waiting.version} yüklendi, inceleme bekliyor.` : `Sürüm ${waiting.version} için dosya yüklenmesi tamamlanmadı.`} İncelenene kadar esas alınan sürüm {basisNo}.</Text> : null}
            {d.endKind === 'none' ? <Text testID="doc-end-none" style={type(12.5, 600, { color: C.t1, lh: 1.45 })}>Bu belgenin bitiş tarihi yok; süre aşımı uyarısı üretilmez.</Text> : null}
            {d.infoNeeded ? <Text testID="doc-end-unknown" style={type(12.5, 600, { color: C.warn, lh: 1.45 })}>Bitiş tarihi henüz bilinmiyor. İnceleyen kişi belgeden okuyup yazana ya da “bitişi yok” diyene kadar bilgi tamamlama listesinde kalır.</Text> : null}
            {d.reviewOn ? <Text style={type(12, 400, { color: C.t2, lh: 1.45 })}>Gözden geçirme tarihi: {fmtDay(d.reviewOn)} (bitişten ayrıdır)</Text> : null}
            {d.keepPurpose ? <Text style={type(12, 400, { color: C.t2, lh: 1.45 })}>Saklanma amacı: {d.keepPurpose}</Text> : null}
            {d.satisfiesObligations?.length ? <Text style={type(12, 400, { color: C.t2, lh: 1.45 })}>Karşıladığı yükümlülük: {d.satisfiesObligations.map(o => o.name).join(', ')}</Text> : <Text style={type(12, 400, { color: C.t3, lh: 1.45 })}>Şu an hiçbir yükümlülüğü karşılamak için kullanılmıyor.</Text>}
            {d.latestRejection ? <Text testID="doc-latest-rejection" style={type(12.5, 600, { color: C.crit, lh: 1.45 })}>{`Son sürüm (${d.latestRejection.version}) reddedildi: ${d.latestRejection.reason}`}</Text> : null}
            {d.stillValid ? <Text testID="doc-still-valid" style={type(12.5, 500, { color: C.t1, lh: 1.45 })}>{`Geçerli olan: sürüm ${d.stillValid.version}${d.stillValid.remainingDays !== null ? ` · ${d.stillValid.remainingDays} gün kaldı` : ' · süresiz'}.`}</Text> : null}
            {d.issuerCheck ? <Text testID="doc-issuer-line" style={type(12, 600, { color: C.t1, lh: 1.45 })}>{issuerLine(d.issuerCheck)}</Text> : null}
            {d.currentVersionId && d.validUntil ? (
              <Text style={type(13, 500, { lh: 1.5 })}>İncelenen sürüme göre {fmtRange(d.validFrom, d.validUntil)}. Bitişe {d.expiryWarningDays} gün kala ve bitince yöneticilere hatırlatma gider.</Text>
            ) : null}
          </Card>
          {d.origin ? <OriginCard o={d.origin} /> : null}
          {!d.permissions.write && !d.siteId ? <Text style={type(11.5, 400, { color: C.t3 })}>Bu işletme geneli belge şubenle paylaşıldı: yalnız okuyabilirsin.</Text> : null}
          {(d.status === 'expired' || d.expiring || d.status === 'no_file' || d.status === 'rejected') && d.permissions.write ? (
            <Card style={{ gap: 8 }}>
              <Eyebrow>UZMAN DESTEĞİ</Eyebrow>
              <Text style={type(12.5, 400, { color: C.t2, lh: 1.5 })}>Bu belgeyi yenilemek ya da eksiğini tamamlamak için doğrulanmış uzmandan teklif iste. Teklif kabul etmeden iş başlamaz.</Text>
              <PrimaryButton testID="doc-find-service" label="Servis bul" height={44} size={13.5} onPress={() => router.push(`/service/new?${d.siteId ? `siteId=${d.siteId}&` : ''}title=${encodeURIComponent(`${d.title} · yenileme / uygunluk desteği`)}` as Href)} />
            </Card>
          ) : null}
          {err ? <ErrorBox message={err} /> : null}
          <UsesCard d={d} onDone={q.reload} />
          {d.permissions.share ? <ShareCard d={d} onDone={q.reload} /> : null}
          {d.permissions.write ? <NewVersion docId={d.id} maxBytes={d.maxUploadBytes} onDone={q.reload} /> : null}
          {d.permissions.write ? <QrCard kind="document" refId={d.id} /> : null}
          {d.permissions.write ? <ExtractionCard documentId={d.id} versionId={d.versions.find(v => v.isLatest)?.id ?? null} reviewed={(d.versions.find(v => v.isLatest)?.review_status ?? 'unreviewed') !== 'unreviewed'} onApplied={q.reload} /> : null}
          <Eyebrow>SÜRÜMLER</Eyebrow>
          {d.versions.length === 0 ? <Text style={type(12.5, 400, { color: C.t2 })}>Henüz dosya yok.</Text> : null}
          {d.versions.map(v => <VersionRow key={v.id} v={v} d={d} current={v.id === d.currentVersionId} onOpen={open} onDone={q.reload} />)}
        </>
      )}
    </Screen>
  );
}

const JOB_TR: Record<string, string> = { scheduled: 'Planlandı', checked_in: 'Uzman girişi yapıldı', report_submitted: 'Rapor geldi, teslim kabulü bekliyor', revision_requested: 'Revizyon istendi',
  accepted: 'Teslim kabul edildi', cancelled: 'İptal' };
/** A service report in the vault says which site, task and service request it belongs to. */
function OriginCard({ o }: { o: Origin }) {
  return (
    <View testID="doc-origin"><Card border={tint.info(0.3)} style={{ gap: 6 }}>
      <Eyebrow color={C.info}>SERVİS RAPORU · BAĞLAM</Eyebrow>
      <Text testID="doc-origin-site" style={type(12.5, 600)}>Şube: {o.siteName}</Text>
      {o.taskId ? (
        <Tap testID="doc-origin-task" onPress={() => router.push(`/task/${o.taskId}` as Href)}>
          <Text style={type(12.5, 600, { color: C.info })}>Görev: {o.taskTitle ?? 'bağlı görev'}{o.taskDueAt ? ` · son tarih ${fmtDateTime(o.taskDueAt)}` : ''} →</Text>
        </Tap>
      ) : <Text style={type(12.5, 400, { color: C.t2 })}>Görev: bağlı görev yok</Text>}
      <Tap testID="doc-origin-request" onPress={() => router.push(`/service/${o.requestId}` as Href)}>
        <Text style={type(12.5, 600, { color: C.info })}>Servis talebi: {o.requestTitle} →</Text>
      </Tap>
      <Text style={type(12, 400, { color: C.t2, lh: 1.45 })}>Uzman: {o.providerName} · {JOB_TR[o.jobStatus] ?? o.jobStatus}</Text>
      <Text style={type(11.5, 400, { color: C.t3, lh: 1.45 })}>Teslimi kabul etmek bu dosyayı doğrulamaz: dosyayı yüklemeyen biri incelemeli. Bağlı görev dosya doğrulanana kadar açık kalır.</Text>
    </Card></View>
  );
}

/** Company-wide document: which sites may read it (read only). */
function ShareCard({ d, onDone }: { d: DocDetail; onDone: () => void }) {
  const { company, call } = useSession();
  const [error, setError] = useState<string | null>(null);
  const sites = company?.sites ?? [];
  if (sites.length === 0) return null;
  const toggle = async (siteId: string, share: boolean) => {
    setError(null);
    try { await call('POST', `/companies/${company!.id}/documents/${d.id}/shares`, { siteId, share }); onDone(); } catch (e) { setError(errorText(e)); }
  };
  return (
    <Card style={{ gap: 8 }}>
      <Eyebrow>ŞUBELERLE PAYLAŞIM (YALNIZ OKUMA)</Eyebrow>
      <Text style={type(11.5, 400, { color: C.t3, lh: 1.45 })}>Seçilen şubenin yöneticisi belgeyi görür ve açar; değiştiremez, inceleyemez. Paylaşımı kaldırabilirsin; geçmişte kalır.</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
        {sites.map(s => {
          const on = d.shares.some(x => x.site_id === s.id);
          return <FilterChip key={s.id} testID={`doc-share-${s.id}`} label={on ? `✓ ${s.name}` : s.name} px={12} active={on} onPress={() => toggle(s.id, !on)} />;
        })}
      </View>
      {error ? <ErrorBox message={error} /> : null}
    </Card>
  );
}

function NewVersion({ docId, maxBytes, onDone }: { docId: string; maxBytes: number; onDone: () => void }) {
  const { company, token, call } = useSession();
  const { showToast } = useUi();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [noEnd, setNoEnd] = useState(false); // "this document has no end date" is a statement, not an empty box
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Registered on the server but the bytes did not arrive: retry the same upload.
  const [pending, setPending] = useState<{ evidenceId: string; version: number } | null>(null);
  if (!open) return <GhostButton testID="doc-version-open" label="Yeni sürüm / dosya ekle" height={42} size={12.5} style={{ alignSelf: 'flex-start' }} onPress={() => setOpen(true)} />;
  const pick = async () => { setError(null); try { const f = await pickFile('document', maxBytes); if (f) { setFile(f); setPending(null); } } catch (e) { setError((e as Error).message); } };
  const finish = (version: number) => {
    showToast(`Sürüm ${version} yüklendi`, 'İnceleme bekliyor; incelenene kadar geçerli sayılmaz.');
    setOpen(false); setFile(null); setFrom(''); setUntil(''); setNotes(''); setPending(null);
    onDone();
  };
  const upload = async (evidenceId: string, version: number) => {
    try { await uploadBytes(token, company!.id, evidenceId, file!); finish(version); }
    catch (e) {
      setPending({ evidenceId, version });
      setError(`Yükleme tamamlanmadı: ${errorText(e) === 'Beklenmeyen bir hata oluştu.' ? (e as Error).message : errorText(e)} Sürüm kaydı duruyor; "Yüklemeyi yeniden dene"ye bas.`);
      onDone();
    }
  };
  const save = async () => {
    setBusy(true); setError(null);
    try {
      if (pending) { await upload(pending.evidenceId, pending.version); return; }
      const r = await call<{ evidenceId: string; version: number }>('POST', `/companies/${company!.id}/documents/${docId}/versions`,
        { validFrom: from || null, validUntil: noEnd ? null : until || null, ...(noEnd ? { endKind: 'none' } : {}), notes: notes.trim() || null, file: fileMeta(file!) });
      await upload(r.evidenceId, r.version);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Card style={{ gap: 10 }}>
      <Eyebrow>YENİ SÜRÜM</Eyebrow>
      <Text testID="doc-file-rules" style={type(11.5, 400, { color: C.t3, lh: 1.45 })}>Kabul edilen türler: {typesText}. En fazla {fmtSize(maxBytes)}. {Platform.OS === 'web' ? '' : 'Telefonda dosya seçici açılır (Dosyalar, Drive, İndirilenler).'}</Text>
      <GhostButton testID="doc-file-pick" label={file ? `Seçildi: ${file.name} · ${TYPE_LABEL[file.mime] ?? file.mime} · ${fmtSize(file.bytes.length)}` : 'Dosya seç'} height={40} size={12} style={{ alignSelf: 'flex-start' }} onPress={pick} disabled={busy || !!pending} />
      {!pending ? (
        <>
          <Field label="Geçerlilik başlangıcı (YYYY-AA-GG, isteğe bağlı)" testID="doc-valid-from" value={from} onChangeText={setFrom} placeholder="2026-01-15" />
          <Field label="Geçerlilik sonu (YYYY-AA-GG; bilmiyorsan boş bırak, “bitiş bilinmiyor” kalır)" testID="doc-valid-until" value={noEnd ? '' : until} onChangeText={setUntil} editable={!noEnd} placeholder="2027-01-15" />
          <GhostButton testID="doc-no-end" label={noEnd ? '● Bu belgenin bitiş tarihi yok (süresiz)' : 'Bu belgenin bitiş tarihi yok (süresiz)'} height={36} size={12} style={{ alignSelf: 'flex-start' }} onPress={() => { setNoEnd(v => !v); setUntil(''); }} />
          <Field label="Not (isteğe bağlı)" value={notes} onChangeText={setNotes} multiline />
          <Text style={type(11, 400, { color: C.t3, lh: 1.45 })}>Tarihleri belgede yazdığı gibi gir; inceleyen kişi belgeyle karşılaştırıp onaylar ya da düzeltir.</Text>
        </>
      ) : null}
      {error ? <ErrorBox message={error} /> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <PrimaryButton testID="doc-version-save" label={busy ? 'Yükleniyor…' : pending ? 'Yüklemeyi yeniden dene' : 'Yükle ve incelemeye gönder'} glow={false} height={44} size={12.5} style={{ flex: 1 }}
          disabled={busy || !file || !isDay(from) || (!noEnd && !isDay(until))} onPress={save} />
        <GhostButton label="Vazgeç" height={44} size={12.5} onPress={() => { setOpen(false); setPending(null); setError(null); }} />
      </View>
    </Card>
  );
}

/** A version whose file never arrived (e.g. the connection dropped): the uploader picks the same file again. */
function RetryUpload({ v, docTitle, onDone }: { v: Version; docTitle: string; onDone: () => void }) {
  const { company, token } = useSession();
  const { showToast } = useUi();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setError(null); setBusy(true);
    try {
      const f = await pickFile('document');
      if (!f) return;
      if (f.sha256 !== v.declared_sha256) { setError('Seçtiğin dosya bu sürüm için kaydedilen dosya değil. Aynı dosyayı seç ya da yeni sürüm ekle.'); return; }
      await uploadBytes(token, company!.id, v.evidence_id!, f);
      showToast('Dosya yüklendi', `${docTitle} · sürüm ${v.version} incelemeye hazır.`);
      onDone();
    } catch (e) { setError(errorText(e) === 'Beklenmeyen bir hata oluştu.' ? (e as Error).message : errorText(e)); } finally { setBusy(false); }
  };
  return (
    <View style={{ gap: 6 }}>
      <GhostButton testID={`doc-retry-${v.version}`} label={busy ? 'Yükleniyor…' : 'Aynı dosyayı yeniden yükle'} height={34} size={11.5} color={C.warn} border={tint.warn(0.35)} style={{ alignSelf: 'flex-start' }} disabled={busy} onPress={retry} />
      {error ? <ErrorBox message={error} /> : null}
    </View>
  );
}

function VersionRow({ v, d, current, onOpen, onDone }: { v: Version; d: DocDetail; current: boolean; onOpen: (v: Version, download: boolean) => void; onDone: () => void }) {
  const { company, call } = useSession();
  const { showToast } = useUi();
  const [mode, setMode] = useState<'review' | 'issuer' | null>(null);
  const scan = useRetryScan(onDone);
  usePollWhilePending(v.scan?.status === 'pending', onDone);
  const [notes, setNotes] = useState('');
  const [until, setUntil] = useState(v.valid_until ?? '');
  const [noEnd, setNoEnd] = useState(false);
  const [method, setMethod] = useState<string>('barcode_query');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/companies/${company!.id}/documents/${d.id}/versions/${v.id}`;
  const run = async (fn: () => Promise<unknown>, ok: string, sub: string) => {
    setBusy(true); setError(null);
    try { await fn(); showToast(ok, sub); setMode(null); onDone(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const [label, color] = REVIEW[v.review_status]!;
  return (
    <View testID={`doc-version-${v.version}`} style={{ borderWidth: 1, borderColor: current ? tint.lime(0.35) : v.canReview ? tint.warn(0.35) : C.bd, borderRadius: 16, padding: 12, gap: 5 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Text testID={`doc-version-title-${v.version}`} style={[type(12.5, 600), { flex: 1 }]}>Sürüm {v.version}{v.isLatest && (d.versions.length > 1 || d.origin) ? ' · SON SÜRÜM' : ''}{!v.isLatest ? ' · önceki sürüm' : ''}{current ? ' · esas alınan sürüm' : ''}</Text>
        <Text style={type(10, 700, { ls: 0.08, color: v.issuer_check_method ? C.lime : color })}>
          {v.file_status !== 'stored' && v.review_status === 'unreviewed' ? (v.file_status === 'rejected' ? 'DOSYA REDDEDİLDİ' : 'DOSYA YÜKLENMEDİ') : v.issuer_check_method ? 'KURUMDAN DOĞRULANDI' : label}
        </Text>
      </View>
      <Text style={type(11.5, 400, { color: C.t3 })}>{fmtRange(v.valid_from, v.valid_until, (v as { end_kind?: string }).end_kind)} · {v.uploaded_by_name}, {fmtDateTime(v.uploaded_at)}
        {v.mime ? ` · ${TYPE_LABEL[v.mime] ?? v.mime}` : ''}{v.size_bytes ? ` · ${fmtSize(Number(v.size_bytes))}` : ''}</Text>
      {v.notes ? <Text style={type(12, 400, { color: C.t2 })}>{v.notes}</Text> : null}
      {v.file_rejection ? <Text style={type(12, 400, { color: C.crit })}>Dosya reddedildi: {v.file_rejection}</Text> : null}
      {v.review_notes ? <Text style={type(12, 400, { color: v.review_status === 'rejected' ? C.crit : C.t2, lh: 1.45 })}>Kurum içi inceleme: {v.review_notes} · {v.reviewed_by_name}</Text> : null}
      {v.issuer_check_method ? (
        <Text style={type(12, 400, { color: C.t2, lh: 1.45 })}>Düzenleyen kurumla doğrulama (uygulama sorgulamadı): kaydeden {v.issuer_checked_by_name} · {ISSUER_METHOD[v.issuer_check_method]} · ref. {v.issuer_check_ref}
          {v.issuer_check_notes ? ` · ${v.issuer_check_notes}` : ''}{v.issuer_checked_at ? ` · ${fmtDateTime(v.issuer_checked_at)}` : ''}</Text>
      ) : null}
      {v.scan && v.scan.status !== 'clean' ? <Text testID={`doc-scan-${v.version}`} style={type(12, 500, { color: v.scan.status === 'blocked' ? C.crit : C.warn, lh: 1.45 })}>{v.scan.message}</Text>
        : v.scan ? <Text testID={`doc-scan-${v.version}`} style={type(11, 400, { color: C.t3 })}>{SCAN_LABEL.clean}</Text> : null}
      {v.reviewBlockedReason ? <Text style={type(11.5, 400, { color: C.t3 })}>{v.reviewBlockedReason}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 7, flexWrap: 'wrap', marginTop: 3 }}>
        {v.scan?.status === 'pending' ? <GhostButton testID={`doc-file-rescan-${v.version}`} label={scan.busy ? 'Deneniyor…' : 'Taramayı yeniden dene'} height={34} size={11.5} disabled={scan.busy} onPress={() => { void scan.retry(v.declared_sha256!); }} /> : null}
        {v.evidence_id && v.scan?.status === 'clean' ? <GhostButton testID={`doc-file-open-${v.version}`} label="Aç" height={34} size={11.5} onPress={() => onOpen(v, false)} /> : null}
        {v.evidence_id && v.scan?.status === 'clean' ? <GhostButton testID={`doc-file-download-${v.version}`} label={Platform.OS === 'web' ? 'İndir' : 'Kaydet / paylaş'} height={34} size={11.5} onPress={() => onOpen(v, true)} /> : null}
        {v.canReview && !mode ? <GhostButton testID={`doc-review-open-${v.version}`} label="Kurum içi incele" height={34} size={11.5} color={C.lime} border={tint.lime(0.35)} onPress={() => setMode('review')} /> : null}
        {v.canRecordIssuerCheck && !mode ? <GhostButton testID={`doc-issuer-open-${v.version}`} label="Kurum doğrulamasını kaydet" height={34} size={11.5} onPress={() => setMode('issuer')} /> : null}
      </View>
      {v.canRetryUpload ? <RetryUpload v={v} docTitle={d.title} onDone={onDone} /> : null}
      {mode === 'review' ? (
        <View style={{ gap: 8, marginTop: 4 }}>
          <Text style={type(11.5, 400, { color: C.t3, lh: 1.45 })}>Kurum içi inceleme: belgeyi aslıyla karşılaştır. Bu, düzenleyen kurumun doğrulaması değildir.</Text>
          <Field label="Belgedeki geçerlilik sonu (gerekirse düzelt; okuyamıyorsan boş bırak, “bitiş bilinmiyor” kalır)" testID={`doc-review-until-${v.version}`} value={noEnd ? '' : until} onChangeText={setUntil} editable={!noEnd} />
          <GhostButton testID={`doc-review-no-end-${v.version}`} label={noEnd ? '● Belgede bitiş tarihi yok (süresiz)' : 'Belgede bitiş tarihi yok (süresiz)'} height={36} size={12} style={{ alignSelf: 'flex-start' }} onPress={() => { setNoEnd(x => !x); setUntil(''); }} />
          <Field label="Neyi kontrol ettin?" testID={`doc-review-notes-${v.version}`} value={notes} onChangeText={setNotes} multiline placeholder="ör. Seri no ve tarih belgeyle aynı." />
          {error ? <ErrorBox message={error} /> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <PrimaryButton testID={`doc-review-ok-${v.version}`} label={busy ? 'Kaydediliyor…' : 'İncelendi'} glow={false} height={40} size={12.5} style={{ flex: 1 }} disabled={busy || notes.trim().length < 5 || (!noEnd && !isDay(until))}
              onPress={() => run(() => call('POST', `${base}/review`, { decision: 'verified', notes: notes.trim(), validUntil: noEnd ? null : until || null, ...(noEnd ? { endKind: 'none' } : {}) }), 'Kurum içi incelendi', 'Resmî doğrulama değildir; kurumla doğruladıysan ayrıca kaydet.')} />
            <GhostButton testID={`doc-review-reject-${v.version}`} label="Reddet" height={40} size={12.5} color={C.crit} border={tint.crit(0.3)} disabled={busy || notes.trim().length < 5} why={shortWhy(notes, 5, 'Not')}
              onPress={() => run(() => call('POST', `${base}/review`, { decision: 'rejected', notes: notes.trim() }), 'Belge reddedildi', 'Yükleyene bildirildi.')} />
            <GhostButton label="Vazgeç" height={40} size={12.5} onPress={() => setMode(null)} />
          </View>
        </View>
      ) : null}
      {mode === 'issuer' ? (
        <View style={{ gap: 8, marginTop: 4 }}>
          <Text style={type(11.5, 400, { color: C.t3, lh: 1.45 })}>Belgeyi düzenleyen kurumla nasıl doğruladığını kaydet. Uygulama kurumu kendisi sorgulamaz; bu kayıt yöntem ve referansla senin beyanındır.</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
            {Object.entries(ISSUER_METHOD).map(([k, l]) => <FilterChip key={k} testID={`doc-issuer-method-${k}`} label={l} px={12} active={method === k} onPress={() => setMethod(k)} />)}
          </View>
          <Field label="Referans (barkod no, yazı tarihi ve sayısı vb.)" testID={`doc-issuer-ref-${v.version}`} value={ref} onChangeText={setRef} />
          <Field label="Not (isteğe bağlı)" value={notes} onChangeText={setNotes} multiline />
          {error ? <ErrorBox message={error} /> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <PrimaryButton testID={`doc-issuer-save-${v.version}`} label={busy ? 'Kaydediliyor…' : 'Kaydet'} glow={false} height={40} size={12.5} style={{ flex: 1 }} disabled={busy || ref.trim().length < 3}
              onPress={() => run(() => call('POST', `${base}/issuer-check`, { method, reference: ref.trim(), notes: notes.trim() || null }), 'Kurum doğrulaması kaydedildi', 'Durum: düzenleyen kurumdan doğrulandı.')} />
            <GhostButton label="Vazgeç" height={40} size={12.5} onPress={() => setMode(null)} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** What this document is used for: a check, a piece of equipment, an obligation, each with a purpose. */
function UsesCard({ d, onDone }: { d: DocDetail; onDone: () => void }) {
  const { company, call } = useSession();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'task_template' | 'equipment' | 'obligation'>('task_template');
  const [ref, setRef] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');
  const [error, setError] = useState<string | null>(null);
  const choices = useApi<{ templates: { code: string; title: string }[]; equipment: { id: string; name: string }[]; obligations: { code: string; title: string }[] }>(
    open && d.permissions.write ? `/companies/${company!.id}/documents/${d.id}/use-choices` : null);
  if (!d.uses.length && !d.permissions.write) return null;
  const opts: [string, string][] = !choices.data ? [] : kind === 'task_template' ? choices.data.templates.map(t => [t.code, t.title])
    : kind === 'equipment' ? choices.data.equipment.map(e => [e.id, e.name]) : choices.data.obligations.map(o => [o.code, o.title]);
  const run = async (body: unknown) => { setError(null); try { await call('POST', `/companies/${company!.id}/documents/${d.id}/uses`, body); setOpen(false); setRef(null); setPurpose(''); onDone(); } catch (e) { setError(errorText(e)); } };
  return (
    <Card style={{ gap: 8 }}>
      <Eyebrow>NE İÇİN KULLANILIYOR</Eyebrow>
      {d.uses.length === 0 ? <Text style={type(12, 400, { color: C.t3 })}>Henüz bir göreve, ekipmana ya da yükümlülüğe bağlanmadı.</Text> : null}
      {d.uses.map(u => (
        <View key={u.id} testID={`doc-use-${u.id}`} style={{ gap: 2, borderTopWidth: 1, borderTopColor: C.bd, paddingTop: 6 }}>
          <Text style={type(12.5, 600)}>{u.kindLabel}: {u.name}</Text>
          <Text style={type(12, 400, { color: C.t2, lh: 1.45 })}>Amaç: {u.purpose}</Text>
          {d.permissions.write ? <Text onPress={() => run({ op: 'remove', linkId: u.id })} style={type(11.5, 500, { color: C.crit })}>Bağı kaldır</Text> : null}
        </View>
      ))}
      {d.permissions.write && !open ? <GhostButton testID="doc-use-open" label="Kullanım amacı ekle" height={36} size={12} style={{ alignSelf: 'flex-start' }} onPress={() => setOpen(true)} /> : null}
      {open ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {([['task_template', 'Kontrol'], ['equipment', 'Ekipman'], ['obligation', 'Yükümlülük']] as const).map(([k, l]) =>
              <FilterChip key={k} testID={`doc-use-kind-${k}`} label={l} px={11} active={kind === k} onPress={() => { setKind(k); setRef(null); }} />)}
          </View>
          {!choices.data ? <Loading /> : opts.length === 0 ? <Text style={type(12, 400, { color: C.t3 })}>Bu şubede seçilecek kayıt yok.</Text> : (
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {opts.map(([v, l]) => <FilterChip key={v} testID={`doc-use-ref-${v}`} label={l} px={11} active={ref === v} onPress={() => setRef(v)} />)}
            </View>
          )}
          <Field label="Amaç" testID="doc-use-purpose" value={purpose} onChangeText={setPurpose} placeholder="ör. Sıcaklık ölçümünde kullanılan termometrenin kalibrasyon kanıtı" />
          {error ? <ErrorBox message={error} /> : null}
          <PrimaryButton testID="doc-use-save" label="Kaydet" glow={false} height={40} size={12} disabled={!ref || purpose.trim().length < 5} onPress={() => run({ op: 'add', kind, ref, purpose: purpose.trim() })} />
        </View>
      ) : null}
    </Card>
  );
}
