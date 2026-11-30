import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { errorText } from '../api/client';
import { useSession } from '../api/session';
import { useApi } from '../api/useApi';
import { credentialLabel } from '../features/labels';
import { credTr } from './labels';
import { Badge, Btn, Callout, Failed, Field, Kv, ListDetail, Loading, NowBox, PanelHead, Search, Section, Seg, Zero, dateTimeTr, dayTr, useDesk, useWork, useWsState, waitFrom, waitLabel, type Col } from './kit';
import { Page } from './Shell';
import { FileView } from './FileView';
import { ScannerNote } from './ScannerNote';
import { DECISION_LABEL, SCAN_LABEL, usePollWhilePending, type DecisionRecord, type FileVersion, type ScanState } from '../features/scan';

type Doc = { id: string; profile_id: string; kind: string; credential_type: string | null; issuer: string; document_ref: string; valid_until: string | null; status: string; submitted_at: string; checked_at: string | null; file_mime: string | null; file_size: number | null; file_sha256: string | null; replaces_id: string | null; versions: FileVersion[]; decisions: DecisionRecord[]; file_scan: ScanState | null };
type Ver = Doc & { display_name: string; scope_note: string | null; profile_documents: Doc[] };
type Decided = { id: string; verificationId: string; expert: string; kind: string; credentialType: string | null; documentRef: string; decision: DecisionRecord['decision']; fileVersion: number | null; decidedAt: string; decidedBy: string };
type Record_ = Ver & { replaces: { id: string; versions: FileVersion[]; decisions: DecisionRecord[] } | null };
type Auth = { id: string; profile_id: string; category_code: string; category_name: string; display_name: string; status: string; requested_at: string; required_credentials: string[]; profile_documents: Doc[] };
type Queue = { verifications: Ver[]; authorizations: Auth[] };
type OpsRow = { id: string; title: string; waitingDays: number; responsible: string; nextAction: string; record: { type: string; id: string } };
type Ops = { lists: { openRequests: OpsRow[]; lateAppointments: OpsRow[]; rejectedReports: OpsRow[]; expiringApprovals: OpsRow[]; openComplaints: OpsRow[] }; counts: Record<string, number> };
type Item = { decided?: Decided; id: string; tab: string; title: string; sub: string; since: string | null; days?: number; responsible: string; next: string; kindLabel: string; ver?: Ver; auth?: Auth; ops?: OpsRow };

const KIND = (v: Doc) => (v.kind === 'identity' ? 'Kimlik belgesi' : v.kind === 'credential' ? credTr(v.credential_type) : 'İşletme kaydı');
const current = (d: Doc) => d.versions.find(f => f.sha256 === d.file_sha256) ?? null;
const ST: Record<string, [string, 'ok' | 'warn' | 'crit' | undefined]> = { verified: ['Doğrulandı', 'ok'], pending: ['Bekliyor', 'warn'], changes_requested: ['Düzeltme istendi', 'warn'], rejected: ['Reddedildi', 'crit'], expired: ['Süresi doldu', 'crit'] };
const TABS = [['belgeler', 'Uzman belgeleri'], ['kategoriler', 'Kategori başvuruları'], ['sikayetler', 'Hizmet şikâyetleri'], ['takip', 'Takip'], ['kararlar', 'Belge kararları']] as const;
const FOLLOW: [keyof Ops['lists'], string][] = [['openRequests', 'Teklif bekleyen talep'], ['lateAppointments', 'Geciken randevu'], ['rejectedReports', 'Revizyondaki rapor'], ['expiringApprovals', 'Biten ya da bitecek uzman onayı']];

export function Market() {
  const { me } = useSession(); const { reload: reloadWork } = useWork(); const ok = (me?.platformRoles ?? []).includes('marketplace_reviewer');
  const [st, set] = useWsState('pazar', { tab: 'belgeler', q: '', tur: '' });
  const q = useApi<Queue>(ok ? '/admin/marketplace/queue' : null); const ops = useApi<Ops>(ok ? '/admin/marketplace/operations' : null);
  const decided = useApi<Decided[]>(ok ? '/admin/marketplace/decisions' : null);
  const reload = useCallback(async () => { await Promise.all([q.reload(), ops.reload(), decided.reload(), reloadWork()]); }, [q.reload, ops.reload, decided.reload, reloadWork]); // eslint-disable-line react-hooks/exhaustive-deps
  // A file waiting for its scan becomes readable without anyone reloading the page.
  usePollWhilePending(!!q.data?.verifications.some(v => v.file_scan?.status === 'pending'), q.reload);
  const tab = TABS.some(t => t[0] === st.tab) ? st.tab : 'belgeler';
  // A document left open can change underneath (new version, sent back to the scan): the open record is looked at again.
  usePollWhilePending(tab === 'belgeler' && !!st.sel, q.reload, 15_000);
  const all: Item[] = useMemo(() => [
    ...(q.data?.verifications ?? []).map((v): Item => ({ id: v.id, tab: 'belgeler', title: `${v.display_name} · ${KIND(v)}`, sub: `${v.issuer} · ${v.document_ref}`, since: v.submitted_at, responsible: 'Pazar yeri inceleyicisi (atanmadı)', next: v.file_scan && v.file_scan.status !== 'clean' ? SCAN_LABEL[v.file_scan.status] : 'Doğrula ya da reddet', kindLabel: KIND(v), ver: v })),
    ...(q.data?.authorizations ?? []).map((a): Item => ({ id: a.id, tab: 'kategoriler', title: `${a.display_name} · ${a.category_name}`, sub: `Başvuru ${dateTimeTr(a.requested_at)} · gerekli: kimlik + ${a.required_credentials.map(credentialLabel).join(', ') || 'ek belge yok'}`, since: a.requested_at, responsible: 'Pazar yeri inceleyicisi (atanmadı)', next: 'Onayla ya da reddet', kindLabel: 'Kategori başvurusu', auth: a })),
    ...(ops.data?.lists.openComplaints ?? []).map((r): Item => ({ id: r.id, tab: 'sikayetler', title: r.title, sub: '', since: null, days: r.waitingDays, responsible: r.responsible, next: r.nextAction, kindLabel: 'Hizmet şikâyeti', ops: r })),
    ...FOLLOW.flatMap(([k, l]) => (ops.data?.lists[k] ?? []).map((r): Item => ({ id: r.id, tab: 'takip', title: r.title, sub: l, since: null, days: r.waitingDays, responsible: r.responsible, next: r.nextAction, kindLabel: l, ops: r }))),
    ...(decided.data ?? []).map((d): Item => ({ id: d.id, tab: 'kararlar', title: `${d.expert} · ${d.kind === 'identity' ? 'Kimlik belgesi' : d.kind === 'credential' ? credTr(d.credentialType) : 'İşletme kaydı'}`,
      sub: `${d.documentRef} · ${DECISION_LABEL[d.decision]} · ${d.fileVersion ? `sürüm ${d.fileVersion}` : 'dosyasız'} · ${d.decidedBy}`, since: d.decidedAt, responsible: d.decidedBy, next: DECISION_LABEL[d.decision], kindLabel: 'Belge kararı', decided: d })),
  ], [q.data, ops.data, decided.data]);
  const n = (t: string) => all.filter(i => i.tab === t).length;
  const tur = tab === 'takip' ? FOLLOW.find(f => f[0] === st.tur) : undefined;
  const rows = all.filter(i => i.tab === tab && (!tur || i.sub === tur[1]) && (!st.q.trim() || `${i.title} ${i.sub}`.toLowerCase().includes(st.q.trim().toLowerCase()))).sort((a, b) => (tab === 'kararlar' ? +new Date(b.since!) - +new Date(a.since!) : (b.days ?? 0) - (a.days ?? 0) || +new Date(a.since ?? 0) - +new Date(b.since ?? 0)));
  const loading = (q.loading && !q.data) || (ops.loading && !ops.data);
  const next = (id: string) => { const i = rows.findIndex(r => r.id === id); const t = rows[i + 1] ?? rows[i - 1]; return t?.id ?? ''; };

  const cols: Col<Item>[] = [
    { key: 't', label: 'Kayıt', w: 'minmax(0,1fr)', render: r => <><div className="t">{r.title}</div>{r.sub ? <div className="s">{r.sub}</div> : null}</> },
    { key: 'w', label: 'Bekleme', w: '70px', render: r => (r.since ? waitFrom(r.since) : r.days !== undefined ? waitLabel(r.days * 1440) : '—') },
    { key: 'r', label: 'Sıra kimde', w: '170px', opt: true, render: r => <span style={{ color: /atanmadı/.test(r.responsible) ? 'var(--warn)' : undefined }}>{r.responsible}</span> },
    { key: 'n', label: 'Sıradaki işlem', w: '160px', opt: true, dim: true, render: r => r.next },
  ];
  const scope = q.data || ops.data ? `${n('belgeler')} belge · ${n('kategoriler')} kategori başvurusu · ${n('sikayetler')} şikâyet · ${n('takip')} takip kaydı · ${n('kararlar')} belge kararı` : 'Uzman belgeleri, kategori başvuruları ve hizmet takibi';

  return (
    <Page nav="pazar" title="Pazar Yönetimi" scope={<span data-testid="pazar-scope">{scope}</span>}
      tools={<><Seg label="Çalışma listesi" testid="pazar-tab" value={tab} onChange={v => set({ tab: v, sel: '', tur: '' })} items={TABS.map(([k, l]) => ({ key: k, label: l, n: n(k) }))} />
        <Search label="Bu listede ara" placeholder="Uzman ya da başlık ara" value={st.q} onChange={v => set({ q: v })} testid="pazar-search" />{tur ? <Btn size="sm" testid="pazar-tur-clear" onClick={() => set({ tur: '', sel: '' })}>{`Süzgeç: ${tur[1]} ✕`}</Btn> : null}</>}>
      {q.error && !q.data ? <Failed what="Pazar yeri kuyruğu" message={q.error} onRetry={reload} /> : null}
      {ok && tab === 'belgeler' ? <ScannerNote /> : null}
      <ListDetail queue={tab === 'belgeler' || tab === 'kararlar'} ws="pazar" label={TABS.find(t => t[0] === tab)![1]} rows={rows} rowId={r => r.id} cols={cols} selId={st.sel ?? ''} onSelect={id => set({ sel: id })} ready={!loading}
        empty={loading ? <Loading what="Kayıtlar" /> : <Zero title={tab === 'takip' ? 'Takip edilecek kayıt yok' : 'Bu listede bekleyen kayıt yok'} text={tab === 'takip' ? 'Başkasının sırasında bekleyen talep, randevu, rapor ve onay yok.' : 'Yeni başvuru geldiğinde burada görünür.'} />}
        panel={st.sel && rows.some(r => r.id === st.sel && r.decided) ? <DecidedPanel key={st.sel} item={rows.find(r => r.id === st.sel)!} />
          : st.sel && rows.some(r => r.id === st.sel) ? <MarketPanel key={st.sel} item={rows.find(r => r.id === st.sel)!} onStale={reload} onDone={async () => { const nx = next(st.sel!); await reload(); set({ sel: nx }); }} />
          : st.sel ? <div className="gh-empty-panel" data-testid="pazar-gone"><b>Bu kayıt artık bu listede yok.</b><p>Karara bağlanmış ya da başka biri işlemiş olabilir. Listeden sıradaki kaydı seç.</p></div> : null} panelTitle="Kayıt ayrıntısı" />
    </Page>
  );
}

function MarketPanel({ item, onDone, onStale }: { item: Item; onDone: () => Promise<void>; onStale: () => Promise<void> }) {
  const { call } = useSession(); const { toast } = useDesk(); const [note, setNote] = useState(''); const [until, setUntil] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [other, setOther] = useState('');
  // A refused decision means the record changed under the reviewer: show the current one next to the reason.
  const go = async (fn: () => Promise<unknown>, msg: string) => { setBusy(true); setError(null); try { await fn(); toast(msg); await onDone(); } catch (e) { setError(errorText(e)); await onStale(); } finally { setBusy(false); } };
  const v = item.ver; const a = item.auth; const o = item.ops;
  // The version this window shows stays put. A newer upload is announced, never swapped in silently under a half-written reason.
  const [shown, setShown] = useState<string | null>(v?.file_sha256 ?? null);
  const stale = !!v && v.file_sha256 !== shown;
  const file = v?.versions.find(f => f.sha256 === shown) ?? null;
  const latest = v ? current(v) : null;
  const gate = !v ? null : stale ? 'Güncel sürümü açmadan karar verilemez.' : file && file.scan.status !== 'clean' ? `${SCAN_LABEL[file.scan.status]}: karar kapalı.` : null;
  const openLatest = () => { setShown(v!.file_sha256); setNote(''); setError(null); };
  const missing = a ? [!(a.profile_documents ?? []).some(d => d.kind === 'identity' && d.status === 'verified') ? 'Kimlik belgesi' : null, ...a.required_credentials.filter(c => !(a.profile_documents ?? []).some(d => d.credential_type === c && d.status === 'verified')).map(credentialLabel)].filter(Boolean) as string[] : [];
  const docs = (v ?? a)?.profile_documents ?? [];
  const picked = docs.find(d => d.id === other && current(d));
  const history = (list: Doc[]) => (
    <ul className="gh-hist" data-testid="pazar-docs">{list.map(d => { const [l, t] = ST[d.status] ?? [d.status, undefined]; return (
      <li key={d.id}><span className="w">{dateTimeTr(d.submitted_at)}</span><span><b>{KIND(d)}</b> · {d.issuer} · <span className="gh-mono">{d.document_ref}</span> <Badge tone={t}>{l}</Badge>{d.valid_until ? ` · ${dayTr(d.valid_until)} tarihine kadar` : ''}{' '}
        {current(d) ? <Btn size="sm" testid={`pazar-file-show-${d.id}`} onClick={() => setOther(other === d.id ? '' : d.id)}>{other === d.id ? 'Dosyayı kapat' : v ? 'Yan yana aç' : 'Dosyayı aç'}</Btn> : <span style={{ color: 'var(--ink2)' }}>· dosya yok</span>}</span></li>); })}</ul>);
  const why = (need: number) => (note.trim().length < need ? `Gerekçe en az ${need} karakter olmalı (şu an ${note.trim().length}).` : null);
  const documents = v ? (
    <div className="gh-ver-docs" data-testid="pazar-files" data-stale={stale}>
      {stale ? <Callout tone="crit" testid="pazar-stale"><b>{latest ? `Uzman yeni bir dosya yükledi (sürüm ${latest.version}).` : 'Bu başvurunun dosyası değişti.'}</b> Ekrandaki {file ? `sürüm ${file.version}` : 'kayıt'} artık güncel değil; bu pencereden karar kaydedilmez. <Btn size="sm" kind="pri" testid="pazar-open-latest" onClick={openLatest}>{latest ? `Yeni sürümü aç (sürüm ${latest.version})` : 'Güncel kaydı aç'}</Btn></Callout> : null}
      {file ? <FileView key={file.sha256} id={v.id} file={file} label={`İncelenen: ${KIND(v)} · ${v.document_ref}`} onScanned={onStale} />
        : <Callout tone="warn" testid="pazar-nofile"><b>Bu kayda belge dosyası eklenmemiş. </b>Yalnız uzmanın yazdığı alanları görüyorsun; belgeyi uygulama dışından kontrol ettiysen yöntemi gerekçeye yaz.</Callout>}
      {picked ? <FileView key={`${picked.id}-${current(picked)!.sha256}`} id={picked.id} file={current(picked)!} label={`Karşılaştırılan: ${KIND(picked)} · ${picked.document_ref}`} onScanned={onStale} /> : null}
    </div>
  ) : null;
  return (
    <div className={v ? 'gh-ver' : 'gh-plain'}>
      <PanelHead eyebrow={<Badge tone="info">{item.kindLabel}</Badge>} title={item.title} badges={<Badge tone="warn">{v || a ? `${item.since ? waitFrom(item.since) : ''} bekliyor` : `${item.days ?? 0} gündür bekliyor`}</Badge>} />
      {documents}
      <div className="gh-panel-scroll" data-testid="pazar-detail">
        {/* Belge kaydında alanlar en üstte: dosyanın yanında, kaydırmadan karşılaştırılır. */}
        {v ? (
          <Section no={1} title="Başvuru alanları — dosyayla karşılaştır">
            <Kv rows={[['Belge no', <span className="gh-mono">{v.document_ref}</span>], ['Geçerlilik', v.valid_until ? `${dayTr(v.valid_until)} tarihine kadar` : 'Süre belirtilmemiş'], ['Düzenleyen', v.issuer], ['Uzman', v.display_name], ['Belge türü', KIND(v)], ['Sunuş tarihi', dateTimeTr(v.submitted_at)], ['Kayıt kodu', <span className="gh-mono">{v.id.slice(0, 8)}</span>], ['Not', v.scope_note]]} />
            <Callout tone="info">Karar yalnız ekranda açık olan sürüme yazılır. Uzman bu başvuruya yeni sürüm eklerse önce onu açman istenir; eski sürümler ve kararlar silinmez.</Callout>
            {v.replaces_id ? <Replaced id={v.replaces_id} /> : null}
          </Section>
        ) : null}
        <NowBox testid="pazar-now"
          why={v ? `Uzman bu belgeyi ${dateTimeTr(v.submitted_at)} tarihinde sundu; henüz kontrol edilmedi. Sıra pazar yeri inceleyicisinde.`
            : a ? `${dateTimeTr(a.requested_at)} tarihli kategori başvurusu karar bekliyor. Sıra pazar yeri inceleyicisinde.${missing.length ? ` Onay için eksik doğrulanmış belge: ${missing.join(', ')}.` : ''}`
              : item.tab === 'takip' ? `${item.kindLabel}: sıra ${o!.responsible} tarafında. Sıradaki adım: ${o!.nextAction}` : `Hizmet şikâyeti ${o!.waitingDays} gündür karar bekliyor. Sıra: ${o!.responsible}.`}
          can={v ? (gate ? [gate, ...(file?.scan.status === 'blocked' && !stale ? ['Sıra uzmanda: temiz bir kopyayı bu başvuruya yeni sürüm olarak eklemeli.'] : [])]
            : ['Kontrol yöntemini yazıp belgeyi doğrulayabilir ya da reddedebilirsin.', 'Dosya eksik ya da okunmuyorsa neyin düzeltileceğini yazıp düzeltme isteyebilirsin.'])
            : a ? (missing.length ? ['Gerekçe yazıp başvuruyu reddedebilirsin. Onay, eksik belge doğrulanana kadar kapalı.'] : ['Gerekçe ve bitiş tarihi yazıp onaylayabilir ya da reddedebilirsin.'])
              : item.tab === 'sikayetler' ? ['Gerekçe yazıp şikâyeti karara bağlayabilirsin.'] : []} />
        {v ? (
          <>
            <VersionHistory versions={v.versions} decisions={v.decisions} currentSha={v.file_sha256} id={v.id} onScanned={onStale} />
            <Section no={3} title="Aynı uzmanın diğer belgeleri">
              {docs.length === 0 ? <div className="gh-note" data-testid="pazar-nodocs">Bu uzmanın başka belge kaydı yok.</div> : history(docs)}
            </Section>
            <Btn kind="ghost" size="sm" onClick={() => router.push(`/denetim?entity=${v.id}` as never)}>Denetim kaydında aç ›</Btn>
          </>
        ) : null}
        {a ? (
          <>
            <Section no={1} title="Başvuru">
              <Kv rows={[['Uzman', a.display_name], ['Kategori', a.category_name], ['Başvuru tarihi', dateTimeTr(a.requested_at)], ['Gerekli belgeler', `Kimlik + ${a.required_credentials.map(credentialLabel).join(', ') || 'ek belge yok'}`]]} />
            </Section>
            <Section no={2} title="Dayanacağı belgeler">
              {docs.length === 0 ? <div className="gh-note">Uzmanın hiç belge kaydı yok.</div> : history(docs)}
              {picked ? <div className="gh-files"><FileView key={`${picked.id}-${current(picked)!.sha256}`} id={picked.id} file={current(picked)!} label={`${KIND(picked)} · ${picked.document_ref}`} onScanned={onStale} /></div> : null}
              {missing.length ? <Callout tone="warn" testid="pazar-missing"><b>Eksik doğrulanmış belge: </b>{missing.join(', ')}. Onay için önce Uzman belgeleri listesinde bu belgeler doğrulanmalı.</Callout> : <Callout tone="ok">Gerekli belgelerin hepsi doğrulanmış.</Callout>}
            </Section>
          </>
        ) : null}
        {o ? (
          <Section no={1} title="Kayıt ve sıra">
            <Kv rows={[['Kayıt', o.title], ['Bekleme', `${o.waitingDays} gün`], ['Sıra kimde', o.responsible], ['Sıradaki adım', o.nextAction]]} />
            <Callout tone="info">Sorumluluk bu sistemde kişiye değil role atanır; bu yüzden burada kişi adı yok.{item.tab === 'takip' ? ' Takip kayıtları başkasının sırasındaki işleri hatırlatır; bu ekrandan karara bağlanmaz.' : ''}</Callout>
          </Section>
        ) : null}
        {error ? <Callout tone="crit" testid="pazar-error"><b>İşlem yapılamadı: </b>{error}</Callout> : null}
      </div>
      {v || a || item.tab === 'sikayetler' ? (
        <div className="gh-actbar" data-testid="pazar-decision">
          {a && !missing.length ? <Field label="Onay bitiş tarihi (YYYY-AA-GG) — dayandığı belgelerin bitişini geçemez" value={until} onChange={setUntil} testid="auth-valid-until" placeholder="ör. 2027-10-31" /> : null}
          <Field label={v ? 'Kontrol yöntemi ve gerekçe (en az 5 karakter)' : a ? 'Karar gerekçesi (en az 5 karakter)' : 'Karar gerekçesi (en az 10 karakter)'} value={note} onChange={setNote} multiline testid="pazar-reason" />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {v ? (<>
              <Btn kind="pri" testid="ver-approve" disabled={busy || !!gate || !!why(5)} onClick={() => go(() => call('POST', `/admin/marketplace/verifications/${v.id}/decide`, { decision: 'verified', checkMethod: note.trim(), notes: '', fileSha256: shown }), file ? `Sürüm ${file.version} doğrulandı` : 'Belge doğrulandı')}>{file ? `Doğrula (sürüm ${file.version})` : 'Doğrula'}</Btn>
              <Btn kind="dng" testid="ver-reject" disabled={busy || !!gate || !!why(5)} onClick={() => go(() => call('POST', `/admin/marketplace/verifications/${v.id}/decide`, { decision: 'rejected', checkMethod: note.trim(), notes: note.trim(), fileSha256: shown }), 'Belge reddedildi')}>Reddet</Btn>
              <Btn testid="ver-changes" disabled={busy || !!gate || !!why(10)} title="Gerekçeye neyin düzeltileceğini yaz (en az 10 karakter)" onClick={() => go(() => call('POST', `/admin/marketplace/verifications/${v.id}/decide`, { decision: 'changes_requested', checkMethod: '', notes: note.trim(), fileSha256: shown }), 'Düzeltme istendi; uzman yeni sürüm ekleyebilir')}>Düzeltme iste</Btn>
            </>) : null}
            {a ? (<>
              <Btn kind="pri" testid="auth-approve" disabled={busy || !!why(5) || !/^\d{4}-\d{2}-\d{2}$/.test(until) || missing.length > 0} onClick={() => go(() => call('POST', `/admin/marketplace/authorizations/${a.id}/decide`, { decision: 'approved', reason: note.trim(), validUntil: until }), 'Kategori onaylandı')}>Onayla</Btn>
              <Btn kind="dng" testid="auth-reject" disabled={busy || !!why(5)} onClick={() => go(() => call('POST', `/admin/marketplace/authorizations/${a.id}/decide`, { decision: 'rejected', reason: note.trim() }), 'Başvuru reddedildi')}>Reddet</Btn>
            </>) : null}
            {o && item.tab === 'sikayetler' ? <Btn kind="pri" testid={`ops-resolve-${o.id}`} disabled={busy || !!why(10)} onClick={() => go(() => call('POST', `/admin/marketplace/complaints/${o.id}/resolve`, { resolution: note.trim() }), 'Şikâyet karara bağlandı')}>Karara bağla</Btn> : null}
          </div>
          {(() => { const w = [gate, why(item.tab === 'sikayetler' ? 10 : 5), a && missing.length ? 'Onay için eksik doğrulanmış belge var.' : null, a && !missing.length && !/^\d{4}-\d{2}-\d{2}$/.test(until) ? 'Onay için bitiş tarihi gerekli.' : null].filter(Boolean); return w.length ? <div className="gh-why" data-testid="pazar-why">Pasif: {w.join(' ')}</div> : null; })()}
        </div>
      ) : null}
    </div>
  );
}

const decisionLine = (d: DecisionRecord) => `${DECISION_LABEL[d.decision]} · ${d.fileVersion ? `sürüm ${d.fileVersion}` : 'dosyasız'} · ${d.decidedBy ?? ''} · ${dateTimeTr(d.decidedAt)}`;

/** Every version that was sent and every decision with the version it was taken on. Opening an older version never changes what is being decided. */
function VersionHistory({ id, versions, decisions, currentSha, onScanned }: { id: string; versions: FileVersion[]; decisions: DecisionRecord[]; currentSha: string | null; onScanned: () => unknown }) {
  const [open, setOpen] = useState('');
  const picked = versions.find(f => f.sha256 === open);
  return (
    <Section no={2} title="Dosya sürümleri ve kararlar">
      {versions.length === 0 ? <div className="gh-note" data-testid="pazar-noversions">Bu başvuruya dosya eklenmemiş; tarama ya da inceleme durumu yoktur.</div> : (
        <ul className="gh-hist" data-testid="pazar-versions">{[...versions].reverse().map(f => (
          <li key={f.sha256}><span className="w">{dateTimeTr(f.uploadedAt)}</span><span><b>Sürüm {f.version}</b>{f.sha256 === currentSha ? ' (güncel)' : ''} · {f.fileName ?? 'belge'} · {f.uploadedBy} · <span className="gh-mono" title={f.sha256}>{f.sha256.slice(0, 10)}</span> · {SCAN_LABEL[f.scan.status]}{' '}
            <Btn size="sm" testid={`pazar-version-${f.version}`} onClick={() => setOpen(open === f.sha256 ? '' : f.sha256)}>{open === f.sha256 ? 'Kapat' : 'Bu sürümü göster'}</Btn></span></li>))}</ul>)}
      {decisions.length ? <ul className="gh-hist" data-testid="pazar-decisions">{decisions.map(d => (
        <li key={d.decidedAt}><span className="w">{dateTimeTr(d.decidedAt)}</span><span><b>{decisionLine(d)}</b>{d.checkMethod ? ` · yöntem: ${d.checkMethod}` : ''}{d.notes ? ` · “${d.notes}”` : ''}</span></li>))}</ul> : null}
      {picked ? <div className="gh-files"><FileView key={picked.sha256} id={id} file={picked} label="Geçmişten" onScanned={onScanned} /></div> : null}
    </Section>
  );
}

/** What the application this one replaces was decided on: nothing of it carries over. */
function Replaced({ id }: { id: string }) {
  const q = useApi<Record_>(`/admin/marketplace/verifications/${id}`);
  const last = q.data?.decisions[q.data.decisions.length - 1];
  return (
    <Callout tone="warn" testid="pazar-replaces"><b>Yenileme başvurusu. </b>{last ? `Yerine geçtiği başvurudaki karar: ${decisionLine(last)}.` : 'Yerine geçtiği başvuru okunuyor…'} O karar eski dosyaya aittir; bu dosya için ayrıca karar vermelisin.</Callout>
  );
}

/** A decided application read back later: who decided, in which application, on which version of the file. */
function DecidedPanel({ item }: { item: Item }) {
  const d = item.decided!;
  const q = useApi<Record_>(`/admin/marketplace/verifications/${d.verificationId}`);
  const r = q.data;
  const seen = r?.versions.find(f => f.version === d.fileVersion);
  return (
    <div className={seen ? 'gh-ver' : 'gh-plain'}>
      <PanelHead eyebrow={<Badge tone="info">Belge kararı</Badge>} title={item.title} badges={<Badge tone={ST[d.decision]?.[1]}>{DECISION_LABEL[d.decision]}</Badge>} />
      {seen ? <div className="gh-ver-docs"><FileView id={d.verificationId} file={seen} label="Karar bu dosyaya verildi" onScanned={q.reload} /></div> : null}
      <div className="gh-panel-scroll" data-testid="pazar-decided">
        <Section no={1} title="Karar">
          <Kv rows={[['Karar veren', d.decidedBy], ['Başvuru', <span className="gh-mono">{d.documentRef} · {d.verificationId.slice(0, 8)}</span>], ['Dosya sürümü', d.fileVersion ? `Sürüm ${d.fileVersion}${seen ? ` · ${seen.fileName ?? 'belge'}` : ''}` : 'Dosyasız karar'],
            ['Dosya özeti', seen ? <span className="gh-mono">{seen.sha256}</span> : null], ['Karar', `${DECISION_LABEL[d.decision]} · ${dateTimeTr(d.decidedAt)}`]]} />
        </Section>
        {q.error ? <Callout tone="crit">{q.error}</Callout> : null}
        {r ? <VersionHistory id={r.id} versions={r.versions} decisions={r.decisions} currentSha={r.file_sha256} onScanned={q.reload} /> : <Loading what="Başvuru" />}
        <Btn kind="ghost" size="sm" onClick={() => router.push(`/denetim?entity=${d.verificationId}` as never)}>Denetim kaydında aç ›</Btn>
      </div>
    </div>
  );
}
