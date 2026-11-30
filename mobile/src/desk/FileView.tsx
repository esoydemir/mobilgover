import { useEffect, useState } from 'react';
import { API_URL } from '../api/client';
import { useSession } from '../api/session';
import { fileError, fmtSize, openFile, verificationFilePath } from '../features/files';
import { SCAN_LABEL, useRetryScan, type FileVersion } from '../features/scan';
import { Btn, Callout, Loading, dateTimeTr } from './kit';

const SHOWN_PAGES = 10;
type Page = { uri: string; sha: string | null };

/**
 * One version of a verification document, shown in place so the reviewer reads it beside the typed fields (and beside another
 * document). PDF pages arrive as pictures that fit the column or zoom in; the first ten come at once, the rest on request, and
 * the file itself opens with one click. A version that has not passed the scan shows why instead of any content.
 */
export function FileView({ id, file, label, onScanned }: { id: string; file: FileVersion; label: string; onScanned: () => unknown }) {
  const { token } = useSession();
  const [pages, setPages] = useState<Page[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [all, setAll] = useState(false);
  const { mime, sha256: sha, size, version, fileName } = file;
  const clean = file.scan.status === 'clean';
  const pdf = mime === 'application/pdf';
  const scan = useRetryScan(onScanned);
  const path = `${verificationFilePath(id, 'reviewer')}?v=${sha}`;
  useEffect(() => {
    let live = true; const made: string[] = [];
    setPages([]); setTotal(0); setError(null);
    if (!clean) return;
    const get = async (url: string) => {
      let res: Response;
      try { res = await fetch(`${API_URL}${url}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }); } catch { throw new Error('Bağlantı yok; belge yüklenemedi.'); }
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? 'Belge yüklenemedi.');
      const uri = URL.createObjectURL(await res.blob());
      if (!live) URL.revokeObjectURL(uri); else made.push(uri);
      return { uri, sha: res.headers.get('x-content-sha256'), count: Number(res.headers.get('x-page-count') ?? 1) };
    };
    (async () => {
      let count = 1;
      for (let n = 1; live && n <= Math.min(count, SHOWN_PAGES); n++) {
        const p = await get(pdf ? `/admin/marketplace/verifications/${id}/pages/${n}?v=${sha}` : path);
        if (!live) return;
        count = p.count; setTotal(count); setPages(list => [...list, { uri: p.uri, sha: p.sha }]);
      }
    })().catch(e => { if (live) { setError(fileError(e)); void onScanned(); } });
    return () => { live = false; made.forEach(u => URL.revokeObjectURL(u)); };
  }, [id, sha, token, pdf, attempt, clean, path]); // eslint-disable-line react-hooks/exhaustive-deps
  // The pages after the preview, on request; the ones already read stay on screen.
  useEffect(() => {
    if (!all || !pdf || total <= SHOWN_PAGES) return;
    let live = true; const made: string[] = [];
    (async () => {
      for (let n = SHOWN_PAGES + 1; live && n <= total; n++) {
        const res = await fetch(`${API_URL}/admin/marketplace/verifications/${id}/pages/${n}?v=${sha}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
        if (!res.ok) throw new Error(`Sayfa ${n} yüklenemedi.`);
        const uri = URL.createObjectURL(await res.blob());
        if (!live) { URL.revokeObjectURL(uri); return; }
        made.push(uri); setPages(list => [...list, { uri, sha }]);
      }
    })().catch(e => { if (live) { setError(fileError(e)); setAll(false); setPages(list => list.slice(0, SHOWN_PAGES)); } });
    return () => { live = false; made.forEach(u => URL.revokeObjectURL(u)); };
  }, [all, id, sha, token, pdf, total]);
  const open = () => { openFile(token, path, sha, { name: fileName ?? `belge.${pdf ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg'}` }).catch(e => { setError(fileError(e)); void onScanned(); }); };
  const limited = clean && total > SHOWN_PAGES && !all;
  const wanted = all ? total : Math.min(total, SHOWN_PAGES);
  const more = () => { setError(null); setAll(true); };
  return (
    <figure className="gh-file" data-testid="pazar-file" data-version={version} data-scan={file.scan.status} data-source-sha={pages[0]?.sha ?? ''}>
      <figcaption>
        <b>{label} · sürüm {version}</b>
        <span>{fileName ? `${fileName} · ` : ''}{pdf ? 'PDF' : mime === 'image/png' ? 'PNG' : 'JPEG'}{total > 1 ? ` · ${total} sayfa` : ''} · {fmtSize(size)} · {file.uploadedBy}, {dateTimeTr(file.uploadedAt)} · <span className="gh-mono" title={sha}>özet {sha.slice(0, 10)}</span></span>
        <span data-testid="pazar-file-scan">{SCAN_LABEL[file.scan.status]}{clean && file.scan.engine ? ` · ${file.scan.engine} · imza ${file.scan.signatureVersion ?? '—'} · ${dateTimeTr(file.scan.scannedAt!)}` : ''}</span>
      </figcaption>
      {!clean ? (
        <Callout tone={file.scan.status === 'blocked' ? 'crit' : 'warn'} testid="pazar-file-gate">
          {file.scan.message}
          {file.scan.status === 'pending' ? <> <Btn size="sm" testid="pazar-file-rescan" disabled={scan.busy} onClick={() => { void scan.retry(sha); }}>{scan.busy ? 'Deneniyor…' : 'Yeniden dene'}</Btn></> : null}
        </Callout>
      ) : null}
      {limited ? <p className="gh-file-limit" data-testid="pazar-file-limit"><b>{total} sayfanın yalnız ilk {SHOWN_PAGES} sayfası gösteriliyor.</b> <Btn size="sm" testid="pazar-file-all" onClick={more}>Kalan {total - SHOWN_PAGES} sayfayı da göster</Btn></p> : null}
      {error ? <Callout tone="crit" testid="pazar-file-error"><b>Dosya açılamadı: </b>{error} <Btn size="sm" onClick={() => setAttempt(a => a + 1)}>Yeniden dene</Btn></Callout> : null}
      {clean ? (
        <div className="gh-file-pages" data-zoom={zoom} tabIndex={0} aria-label={`${label}: sayfalar`}>
          {pages.map((p, i) => <img key={p.uri} data-page={i + 1} src={p.uri} alt={`${label}, sayfa ${i + 1}`} />)}
          {!error && (pages.length === 0 || pages.length < wanted) ? <Loading what="Belge" /> : null}
          {limited && pages.length >= SHOWN_PAGES ? <p className="gh-note">Önizleme burada durdu ({SHOWN_PAGES}/{total}). <Btn size="sm" onClick={more}>Kalan sayfaları göster</Btn></p> : null}
        </div>
      ) : null}
      {clean ? (
        <div className="gh-file-foot">
          <button type="button" onClick={() => setZoom(z => !z)} aria-pressed={zoom} data-testid="pazar-file-zoom">{zoom ? 'Sütuna sığdır' : 'Yakınlaştır'}</button>
          <button type="button" onClick={open} data-testid="pazar-file-open">Dosyanın kendisini aç ›</button>
        </div>
      ) : null}
    </figure>
  );
}
