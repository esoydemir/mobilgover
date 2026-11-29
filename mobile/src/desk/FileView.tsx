import { useEffect, useState } from 'react';
import { API_URL } from '../api/client';
import { useSession } from '../api/session';
import { fileError, fmtSize, openFile, verificationFilePath } from '../features/files';
import { Btn, Callout, Loading } from './kit';

const SHOWN_PAGES = 10;
type Page = { uri: string; sha: string | null };

/**
 * One verification document, shown in place so the reviewer reads it beside the typed fields (and beside another document).
 * PDF pages arrive as pictures that fit the column or zoom in; the file itself opens with one click.
 */
export function FileView({ id, mime, size, sha, label }: { id: string; mime: string; size: number | null; sha: string | null; label: string }) {
  const { token } = useSession();
  const [pages, setPages] = useState<Page[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState(false);
  const pdf = mime === 'application/pdf';
  useEffect(() => {
    let live = true; const made: string[] = [];
    setPages([]); setTotal(0); setError(null);
    const get = async (path: string) => {
      let res: Response;
      try { res = await fetch(`${API_URL}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }); } catch { throw new Error('Bağlantı yok; belge yüklenemedi.'); }
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? 'Belge yüklenemedi.');
      const uri = URL.createObjectURL(await res.blob());
      if (!live) URL.revokeObjectURL(uri); else made.push(uri);
      return { uri, sha: res.headers.get('x-content-sha256'), count: Number(res.headers.get('x-page-count') ?? 1) };
    };
    (async () => {
      let count = 1;
      for (let n = 1; live && n <= Math.min(count, SHOWN_PAGES); n++) {
        const p = await get(pdf ? `/admin/marketplace/verifications/${id}/pages/${n}` : verificationFilePath(id, 'reviewer'));
        if (!live) return;
        count = p.count; setTotal(count); setPages(list => [...list, { uri: p.uri, sha: p.sha }]);
      }
    })().catch(e => { if (live) setError(fileError(e)); });
    return () => { live = false; made.forEach(u => URL.revokeObjectURL(u)); };
  }, [id, sha, token, pdf, attempt]);
  const open = () => { openFile(token, verificationFilePath(id, 'reviewer'), id, { name: `belge.${pdf ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg'}` }).catch(e => setError(fileError(e))); };
  return (
    <figure className="gh-file" data-testid="pazar-file" data-source-sha={pages[0]?.sha ?? ''}>
      <figcaption><b>{label}</b><span>{pdf ? 'PDF' : mime === 'image/png' ? 'PNG' : 'JPEG'}{total > 1 ? ` · ${total} sayfa` : ''}{size ? ` · ${fmtSize(size)}` : ''}{sha ? <> · <span className="gh-mono" title={sha}>özet {sha.slice(0, 10)}</span></> : null}</span></figcaption>
      {total > SHOWN_PAGES ? <p className="gh-file-limit" data-testid="pazar-file-limit"><b>{total} sayfanın yalnız ilk {SHOWN_PAGES} sayfası burada.</b> Kalan {total - SHOWN_PAGES} sayfa için dosyanın kendisini aç.</p> : null}
      {error ? <Callout tone="crit" testid="pazar-file-error"><b>Dosya açılamadı: </b>{error} <Btn size="sm" onClick={() => setAttempt(a => a + 1)}>Yeniden dene</Btn></Callout> : null}
      <div className="gh-file-pages" data-zoom={zoom} tabIndex={0} aria-label={`${label}: sayfalar`}>
        {pages.map((p, i) => <img key={p.uri} src={p.uri} alt={`${label}, sayfa ${i + 1}`} />)}
        {!error && (pages.length === 0 || pages.length < Math.min(total, SHOWN_PAGES)) ? <Loading what="Belge" /> : null}
        {total > SHOWN_PAGES && pages.length >= SHOWN_PAGES ? <p className="gh-note">Önizleme burada biter ({SHOWN_PAGES}/{total}). Tamamı için dosyanın kendisini aç.</p> : null}
      </div>
      <div className="gh-file-foot">
        <button type="button" onClick={() => setZoom(z => !z)} aria-pressed={zoom} data-testid="pazar-file-zoom">{zoom ? 'Sütuna sığdır' : 'Yakınlaştır'}</button>
        <button type="button" onClick={open} data-testid="pazar-file-open">Dosyanın kendisini aç ›</button>
      </div>
    </figure>
  );
}
