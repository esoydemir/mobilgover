import { useApi } from '../api/useApi';
import { usePollWhilePending, type ScannerStatus } from '../features/scan';
import { Btn, Callout, dateTimeTr, dayTr } from './kit';

/** For the administrator: is the scan engine there, how old is its signature data, and what is waiting. */
export function ScannerNote() {
  const q = useApi<ScannerStatus>('/admin/scanner');
  const s = q.data;
  // A healthy line can go stale too (engine stopped, update not loaded), so it is asked again, less often.
  usePollWhilePending(!!s, q.reload, s && (!s.engine.ready || s.files.pending > 0) ? 10_000 : 60_000);
  if (!s) return q.error ? <Callout tone="warn" testid="scanner-note">Tarama durumu okunamadı: {q.error} <Btn size="sm" onClick={() => { void q.reload(); }}>Yeniden dene</Btn></Callout> : null;
  const e = s.engine;
  const queue = `bekleyen ${s.files.pending} · engellenen ${s.files.blocked}${s.files.oldestPendingAt ? ` · en eski bekleyen ${dateTimeTr(s.files.oldestPendingAt)}` : ''}`;
  const loaded = `${e.engine} · imza verisi ${e.signatureVersion}${e.signatureDate ? ` (${dayTr(e.signatureDate.slice(0, 10))})` : ''}`;
  const basis = (
    <details data-testid="scanner-basis">
      <summary>Neye dayanıyor?</summary>
      Motorun yüklediği imza: {e.signatureVersion ?? 'okunamadı'}. İndirilen imza: {e.downloaded ? `${e.downloaded.version}, ${dateTimeTr(e.downloaded.downloadedAt)} tarihinde indi` : 'okunamadı'}.
      {' '}İmza yaşı: {e.signatureAgeDays === null ? 'okunamadı' : `${e.signatureAgeDays} gün`} (sınır {e.maxSignatureAgeDays ? `${e.maxSignatureAgeDays} gün` : 'tanımlı değil'}).
      {' '}Zararsız deneme örneği: {e.probe ? `${e.probe.ok ? 'tanındı' : 'tanınmadı'}, ${dateTimeTr(e.probe.at)}` : 'denenmedi'}.
      {' '}Son dosya sonucu: {s.files.lastVerdict ? `${dateTimeTr(s.files.lastVerdict.at)}, imza ${s.files.lastVerdict.signatureVersion}` : 'henüz yok'}. Denetim zamanı {dateTimeTr(e.checkedAt)}.
    </details>
  );
  // Nothing to act on: one quiet line, so the reviewer's room goes to the document.
  if (e.ready && !s.files.pending) return <div className="gh-scanline" data-testid="scanner-note">Dosya taraması hazır · {loaded} · engellenen {s.files.blocked}{basis}</div>;
  return (
    <Callout tone={!e.ready ? 'crit' : 'warn'} testid="scanner-note">
      {e.ready
        ? <><b>Dosya taraması hazır.</b> {loaded} · {queue}</>
        : <><b>Dosya taraması hazır değil.</b> {e.message} Dosya: {queue}. <Btn size="sm" onClick={() => { void q.reload(); }}>Yeniden denetle</Btn></>}
      {basis}
    </Callout>
  );
}
