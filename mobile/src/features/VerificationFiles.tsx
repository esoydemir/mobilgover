import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSession } from '../api/session';
import { ErrorBox, SectionLabel } from '../components/states';
import { Card, GhostButton } from '../components/ui';
import { C, type } from '../theme';
import { fmtDateTime } from './dates';
import { TYPE_LABEL, fileError, fmtSize, openFile, pickFile, uploadVerificationBytes, verificationFilePath } from './files';
import { credentialLabel } from './labels';

export type Submission = { id: string; kind: string; credential_type: string | null; issuer: string; document_ref: string; status: string; submitted_at: string; file_mime: string | null; file_size: number | null };

export const submissionTitle = (s: { kind: string; credential_type: string | null }) =>
  (s.kind === 'identity' ? 'Kimlik belgesi' : s.kind === 'credential' ? credentialLabel(s.credential_type ?? '') : 'İşletme kaydı');
const STATE: Record<string, [string, string]> = { pending: ['İncelemede', C.warn], verified: ['Doğrulandı', C.lime], rejected: ['Reddedildi', C.crit] };

/** The expert's own submissions: whether each has its file, and adding it while the record is still waiting. */
export function MySubmissions({ q, onAdded }: { q: { data: Submission[] | null; error: string | null; reload: () => Promise<unknown> }; onAdded: () => void }) {
  const { token } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const run = async (id: string, fn: () => Promise<void>) => {
    setBusy(id); setError(null);
    try { await fn(); } catch (e) { setError({ id, text: fileError(e) }); } finally { setBusy(null); }
  };
  if (q.error) return <ErrorBox message={q.error} onRetry={() => { void q.reload(); }} />;
  if (!q.data?.length) return null;
  return (
    <>
      <SectionLabel>GÖNDERDİĞİN BELGELER</SectionLabel>
      {q.data.map(s => {
        const [label, color] = STATE[s.status] ?? [s.status, C.t2];
        return (
          <View key={s.id} testID={`ver-item-${s.id}`}>
            <Card style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Text style={[type(13.5, 600), { flex: 1 }]}>{submissionTitle(s)}</Text>
                <Text style={type(11.5, 700, { color })}>{label}</Text>
              </View>
              <Text style={type(12, 400, { color: C.t2 })}>{s.issuer} · {s.document_ref} · {fmtDateTime(s.submitted_at)}</Text>
              {s.file_mime ? (
                <GhostButton testID="ver-item-open" label={`Dosyayı aç · ${TYPE_LABEL[s.file_mime] ?? s.file_mime} · ${fmtSize(s.file_size ?? 0)}`} height={38} size={12} style={{ alignSelf: 'flex-start' }} disabled={busy === s.id}
                  onPress={() => run(s.id, () => openFile(token, verificationFilePath(s.id, 'owner'), s.id, { name: `belge.${s.file_mime === 'application/pdf' ? 'pdf' : s.file_mime === 'image/png' ? 'png' : 'jpg'}` }))} />
              ) : s.status === 'pending' ? (
                <>
                  <Text style={type(12, 500, { color: C.warn, lh: 1.45 })}>Dosya eklenmedi: inceleyici yalnız yazdığın alanları görüyor.</Text>
                  <GhostButton testID="ver-item-add" label={busy === s.id ? 'Yükleniyor…' : 'Dosya ekle (PDF/JPEG/PNG)'} height={38} size={12} style={{ alignSelf: 'flex-start' }} disabled={busy === s.id}
                    onPress={() => run(s.id, async () => { const f = await pickFile('document'); if (!f) return; try { await uploadVerificationBytes(token, s.id, f); onAdded(); } finally { await q.reload(); } })} />
                </>
              ) : <Text style={type(12, 400, { color: C.t3 })}>Dosyasız karara bağlandı.</Text>}
              {error?.id === s.id ? <ErrorBox message={error.text} /> : null}
            </Card>
          </View>
        );
      })}
      <Text style={type(11, 400, { color: C.t3, lh: 1.45 })}>Eklenen dosya değiştirilmez. Belge yenilenirse yeni bir kayıt gönder. Dosyayı yalnız sen ve platform inceleyicisi açabilir; işletmeler yalnız kontrol sonucunu görür.</Text>
    </>
  );
}
