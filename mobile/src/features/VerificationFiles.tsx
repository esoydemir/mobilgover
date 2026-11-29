import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSession } from '../api/session';
import { ErrorBox, SectionLabel } from '../components/states';
import { Card, GhostButton } from '../components/ui';
import { C, type } from '../theme';
import { fmtDateTime } from './dates';
import { TYPE_LABEL, fileError, fmtSize, openFile, pickFile, uploadVerificationBytes, verificationFilePath } from './files';
import { credentialLabel } from './labels';
import { DECISION_LABEL, SCAN_LABEL, usePollWhilePending, useRetryScan, type DecisionRecord, type FileVersion } from './scan';

export type Submission = { id: string; kind: string; credential_type: string | null; issuer: string; document_ref: string; valid_until: string | null; status: string; submitted_at: string;
  file_mime: string | null; file_size: number | null; file_sha256: string | null; replaces_id: string | null; versions: FileVersion[]; decisions: DecisionRecord[] };

export const submissionTitle = (s: { kind: string; credential_type: string | null }) =>
  (s.kind === 'identity' ? 'Kimlik belgesi' : s.kind === 'credential' ? credentialLabel(s.credential_type ?? '') : 'İşletme kaydı');
const STATE: Record<string, [string, string]> = { pending: ['İncelemede', C.warn], changes_requested: ['Düzeltme istendi', C.warn], verified: ['Doğrulandı', C.lime], rejected: ['Reddedildi', C.crit] };
const SCAN_COLOR = { pending: C.warn, clean: C.lime, blocked: C.crit };
const ext = (mime: string) => (mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg');

/** Who moves next, in one sentence. */
function nextStep(s: Submission, current: FileVersion | undefined) {
  if (s.status === 'verified') return 'Karar verildi. Belge yenilenirse yerine geçecek yeni başvuruyu gönder; bu onay yeni dosyaya geçmez.';
  if (s.status === 'rejected') return 'Karar verildi. Düzeltilmiş belge için yerine geçecek yeni başvuru gönderebilirsin.';
  if (s.status === 'changes_requested') return 'Sıra sende: istenen düzeltmeyi yapıp dosyayı bu başvuruya yeni sürüm olarak ekle.';
  if (!current) return 'Dosya eklenmedi: inceleyici yalnız yazdığın alanları görüyor. İstersen dosyayı bu başvuruya ekle.';
  if (current.scan.status === 'blocked') return 'Sıra sende: temiz bir kopyayı bu başvuruya yeni sürüm olarak ekle.';
  if (current.scan.status === 'pending') return 'Sıra taramada: tamamlanınca inceleyici dosyayı açabilir. Yeniden göndermene gerek yok.';
  return 'Sıra pazar yeri inceleyicisinde. Yanlış dosya gönderdiysen bu başvuruya yeni sürüm ekle.';
}

/** The expert's own applications: which file and version each one has, its scan state, what was decided and who moves next. */
export function MySubmissions({ q, onAdded, onRenew }: { q: { data: Submission[] | null; error: string | null; reload: () => Promise<unknown> }; onAdded: () => void; onRenew: (s: Submission) => void }) {
  const { token } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const waiting = !!q.data?.some(s => s.versions.some(v => v.sha256 === s.file_sha256 && v.scan.status === 'pending'));
  usePollWhilePending(waiting, q.reload);
  const scan = useRetryScan(q.reload);
  const run = async (id: string, fn: () => Promise<void>) => {
    setBusy(id); setError(null);
    try { await fn(); } catch (e) { setError({ id, text: fileError(e) }); } finally { setBusy(null); }
  };
  if (q.error && !q.data) return <ErrorBox message={q.error} onRetry={() => { void q.reload(); }} />;
  if (!q.data?.length) return null;
  const replaced = new Set(q.data.map(s => s.replaces_id).filter(Boolean));
  return (
    <>
      <SectionLabel>GÖNDERDİĞİN BELGELER</SectionLabel>
      {q.data.map(s => {
        const [label, color] = STATE[s.status] ?? [s.status, C.t2];
        const current = s.versions.find(v => v.sha256 === s.file_sha256);
        const last = s.decisions[s.decisions.length - 1];
        const open = s.status === 'pending' || s.status === 'changes_requested';
        const openVersion = (v: FileVersion) => run(s.id, () => openFile(token, `${verificationFilePath(s.id, 'owner')}?v=${v.sha256}`, v.sha256, { name: v.fileName ?? `belge.${ext(v.mime)}` }));
        const older = s.versions.filter(v => v !== current).reverse();
        return (
          <View key={s.id} testID={`ver-item-${s.id}`}>
            <Card style={{ gap: 7 }}>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Text style={[type(13.5, 600), { flex: 1 }]}>{submissionTitle(s)}</Text>
                <Text testID="ver-item-state" style={type(11.5, 700, { color })}>{label}</Text>
              </View>
              <Text style={type(12, 400, { color: C.t2, lh: 1.45 })}>Başvuru {s.document_ref} · {s.issuer} · {fmtDateTime(s.submitted_at)}{s.replaces_id ? ' · önceki başvurunun yerine' : ''}</Text>
              {current ? (
                <View testID="ver-item-file" style={{ gap: 4 }}>
                  <Text style={type(12.5, 600, { lh: 1.4 })}>Sürüm {current.version} · {current.fileName ?? `belge.${ext(current.mime)}`}</Text>
                  <Text style={type(11.5, 400, { color: C.t3 })}>{TYPE_LABEL[current.mime] ?? current.mime} · {fmtSize(current.size)} · yüklendi {fmtDateTime(current.uploadedAt)}</Text>
                  <Text testID="ver-item-scan" style={type(12, 700, { color: SCAN_COLOR[current.scan.status] })}>{SCAN_LABEL[current.scan.status]}</Text>
                  {current.scan.message ? <Text testID="ver-item-scan-why" style={type(12, 400, { color: C.t2, lh: 1.45 })}>{current.scan.message}</Text> : null}
                </View>
              ) : null}
              {last && (s.status !== 'pending' || last.decision === 'changes_requested') ? (
                <Text testID="ver-item-decision" style={type(12, 500, { color: C.t2, lh: 1.45 })}>{DECISION_LABEL[last.decision]} · {last.fileVersion ? `sürüm ${last.fileVersion}` : 'dosyasız'} · {fmtDateTime(last.decidedAt)}{last.notes ? ` · “${last.notes}”` : ''}</Text>
              ) : null}
              <Text testID="ver-item-next" style={type(12, 500, { color: open ? C.warn : C.t2, lh: 1.45 })}>{replaced.has(s.id) ? 'Bu başvurunun yerine yenisi gönderildi; buradaki karar yalnız bu dosya içindir.' : nextStep(s, current)}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {current && current.scan.status === 'clean' ? <GhostButton testID="ver-item-open" label="Dosyayı aç" height={38} size={12} disabled={busy === s.id} onPress={() => openVersion(current)} /> : null}
                {current && current.scan.status === 'pending' ? <GhostButton testID="ver-item-retry" label={scan.busy ? 'Deneniyor…' : 'Taramayı yeniden dene'} height={38} size={12} disabled={scan.busy} onPress={() => run(s.id, () => scan.retry(current.sha256))} /> : null}
                {open ? <GhostButton testID="ver-item-add" label={busy === s.id ? 'Yükleniyor…' : current ? `Yeni sürüm ekle (sürüm ${current.version + 1})` : 'Dosya ekle (PDF/JPEG/PNG)'} height={38} size={12} disabled={busy === s.id}
                  onPress={() => run(s.id, async () => { const f = await pickFile('document'); if (!f) return; try { await uploadVerificationBytes(token, s.id, f); onAdded(); } finally { await q.reload(); } })} /> : null}
                {!open && !replaced.has(s.id) ? <GhostButton testID="ver-item-renew" label="Yenisini gönder" height={38} size={12} onPress={() => onRenew(s)} /> : null}
                {older.length ? <GhostButton testID="ver-item-history" label={expanded === s.id ? 'Geçmişi gizle' : `Önceki sürümler (${older.length})`} height={38} size={12} onPress={() => setExpanded(expanded === s.id ? null : s.id)} /> : null}
              </View>
              {expanded === s.id ? older.map(v => (
                <View key={v.sha256} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <Text style={[type(11.5, 400, { color: C.t3, lh: 1.45 }), { flex: 1 }]}>Sürüm {v.version} · {v.fileName ?? 'belge'} · {fmtDateTime(v.uploadedAt)} · {SCAN_LABEL[v.scan.status]}</Text>
                  {v.scan.status === 'clean' ? <GhostButton label="Aç" height={32} size={11.5} disabled={busy === s.id} onPress={() => openVersion(v)} /> : null}
                </View>
              )) : null}
              {error?.id === s.id ? <ErrorBox message={error.text} /> : null}
            </Card>
          </View>
        );
      })}
      <Text style={type(11, 400, { color: C.t3, lh: 1.45 })}>Gönderilen sürümler silinmez ve değiştirilmez. Açık başvuruda yeni sürüm ekleyebilirsin. Dosyayı yalnız sen ve platform inceleyicisi açabilir; işletmeler yalnız kontrol sonucunu görür.</Text>
    </>
  );
}
