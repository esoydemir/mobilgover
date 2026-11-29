import { useApi } from '../api/useApi';
import { usePollWhilePending, type ScannerStatus } from '../features/scan';
import { Btn, Callout, dateTimeTr, dayTr } from './kit';

/** For the administrator: is the scan engine there, how old is its signature data, and what is waiting. */
export function ScannerNote() {
  const q = useApi<ScannerStatus>('/admin/scanner');
  const s = q.data;
  usePollWhilePending(!!s && (!s.engine.ready || s.files.pending > 0), q.reload, 10_000);
  if (!s) return q.error ? <Callout tone="warn" testid="scanner-note">Tarama durumu okunamadı: {q.error} <Btn size="sm" onClick={() => { void q.reload(); }}>Yeniden dene</Btn></Callout> : null;
  const e = s.engine;
  const queue = `bekleyen ${s.files.pending} · engellenen ${s.files.blocked}${s.files.oldestPendingAt ? ` · en eski bekleyen ${dateTimeTr(s.files.oldestPendingAt)}` : ''}`;
  // Nothing to act on: one quiet line, so the reviewer's room goes to the document.
  if (e.ready && !s.files.pending) return <p className="gh-scanline" data-testid="scanner-note">Dosya taraması hazır · {e.engine} · imza verisi {e.signatureVersion}{e.signatureDate ? ` (${dayTr(e.signatureDate.slice(0, 10))})` : ''} · engellenen {s.files.blocked}</p>;
  return (
    <Callout tone={!e.ready ? 'crit' : 'warn'} testid="scanner-note">
      {e.ready
        ? <><b>Dosya taraması hazır.</b> {e.engine} · imza verisi {e.signatureVersion}{e.signatureDate ? ` (${dayTr(e.signatureDate.slice(0, 10))})` : ''} · {queue}</>
        : <><b>Dosya taraması hazır değil.</b> {e.message} Dosya: {queue}. <Btn size="sm" onClick={() => { void q.reload(); }}>Yeniden denetle</Btn></>}
    </Callout>
  );
}
