/**
 * Masaüstü yönetim: tek stil sayfası. Renkler CSS değişkeni (açık/koyu tema), düzen CSS ızgarası.
 * Yönergeler: sakin, kırık beyaz yüzeyler; ince ayırıcılar; GoverHub yeşili yalnız birincil işlem ve seçim; risk rengi yanında her zaman metin.
 * Cam, büyük gölge ve süs yok. Odak, seçim ve üzerine gelme üç ayrı görünümdür.
 */
export const DESK_CSS = `
@font-face{font-family:GHGeist;font-weight:100 900;font-display:swap;src:url(/fonts/geist-latin.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212}
@font-face{font-family:GHGeist;font-weight:100 900;font-display:swap;src:url(/fonts/geist-latin-ext.woff2) format("woff2");unicode-range:U+0100-0130,U+0132-02BA,U+1E00-1E9F}
.gh{--bg:#F3F6F9;--surface:#FFFFFF;--sunk:#E9EDF2;--ink:#14161B;--ink2:#3B4250;--ink3:#566072;--line:#E4E9F0;--line2:#D3DAE4;
  --accent:#0D0E11;--accent-ink:#FFFFFF;--accent-line:#0D0E11;--green:#1F6B33;--sel:#FFFFFF;--sel-bar:#1B4FC4;--hover:rgba(20,30,50,.05);
  --crit:#B3261E;--crit-bg:#FDE8E8;--warn:#7D5700;--warn-bg:#FDF0CF;--info:#1B4FC4;--info-bg:#E7F0FF;--ok:#22680F;--ok-bg:#E2F5DF;--focus:#1B4FC4;--shadow:0 10px 34px rgba(60,80,120,.09);--glass:rgba(255,255,255,.82);
  --wrap:rgba(255,255,255,.38);--card:rgba(255,255,255,.9);--cool:#B9DCF6;--warm:#F3D9CB;--neutral:#EEF4FA;--side:linear-gradient(170deg,rgba(185,220,246,.72),rgba(255,255,255,.5) 45%,rgba(243,217,203,.82));
  color-scheme:light;}
.gh[data-theme=dark]{--bg:#15181E;--surface:#1B1E25;--sunk:#0F1115;--ink:#F2F4F8;--ink2:#C3C9D4;--ink3:#99A2B2;--line:#2C313C;--line2:#414857;
  --accent:#F4F6FA;--accent-ink:#0D0E11;--accent-line:#F4F6FA;--green:#7FD694;--sel:#272C37;--sel-bar:#93BEFA;--hover:rgba(240,244,250,.06);
  --crit:#FF958C;--crit-bg:rgba(255,149,140,.14);--warn:#F7C455;--warn-bg:rgba(247,196,85,.14);--info:#93BEFA;--info-bg:rgba(147,190,250,.14);--ok:#7FD694;--ok-bg:rgba(127,214,148,.14);--focus:#93BEFA;--shadow:0 12px 34px rgba(0,0,0,.35);--glass:rgba(27,30,37,.84);
  --wrap:rgba(255,255,255,.03);--card:rgba(32,36,45,.92);--cool:#17314A;--warm:#3A2620;--neutral:#1C222B;--side:linear-gradient(170deg,rgba(23,49,74,.75),rgba(27,30,37,.7) 45%,rgba(58,38,32,.75));
  color-scheme:dark;}
.gh,.gh *{box-sizing:border-box}
.gh{position:fixed;inset:0;z-index:5;display:grid;grid-template-columns:236px minmax(0,1fr);background:var(--bg);color:var(--ink);
  font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-feature-settings:"tnum" 1;-webkit-font-smoothing:antialiased}
.gh button,.gh input,.gh textarea,.gh select{font:inherit;color:inherit}
.gh :focus{outline:none}
.gh :focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:6px}
.gh a{color:var(--info)}
.gh-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}

/* kenar çubuğu */
.gh-side{display:flex;flex-direction:column;background:var(--sunk);border-right:1px solid var(--line);min-height:0}
.gh-brand{display:flex;align-items:center;gap:10px;padding:16px 16px 12px}
.gh-logo{width:30px;height:30px;border-radius:9px;background:var(--accent);color:var(--accent-ink);display:grid;place-items:center;font-weight:800;font-size:16px}
.gh-brand b{font-size:15px;letter-spacing:-.01em}.gh-brand small{display:block;color:var(--ink3);font-size:11.5px;margin-top:-2px}
.gh-nav{padding:6px 10px;display:flex;flex-direction:column;gap:2px;overflow:auto;flex:1}
.gh-nav a,.gh-nav button.gh-navi{display:flex;align-items:center;gap:10px;min-height:38px;padding:0 10px;border-radius:9px;color:var(--ink2);text-decoration:none;border:0;background:transparent;cursor:pointer;text-align:left;width:100%}
.gh-nav a:hover{background:var(--hover);color:var(--ink)}
.gh-nav a[aria-current=page]{background:var(--surface);color:var(--ink);font-weight:600;box-shadow:inset 3px 0 0 var(--sel-bar),0 0 0 1px var(--line)}
.gh-nav .gh-cnt{margin-left:auto;font-size:12px;font-variant-numeric:tabular-nums;color:var(--ink2);background:var(--hover);padding:1px 7px;border-radius:999px;min-width:22px;text-align:center}
.gh-nav a[aria-current=page] .gh-cnt{background:var(--sel);color:var(--ink)}
.gh-navlabel{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink3);padding:12px 10px 4px}
.gh-side-foot{border-top:1px solid var(--line);padding:10px;display:flex;flex-direction:column;gap:6px}
.gh-user{font-size:12.5px;color:var(--ink2);padding:2px 8px}.gh-user b{display:block;color:var(--ink);font-size:13px}
.gh-roles{display:flex;flex-wrap:wrap;gap:4px;padding:2px 8px 0}
.gh-mini{display:flex;gap:6px;padding:0 2px}
.gh-mini button{flex:1;min-height:32px;border:1px solid var(--line2);background:var(--surface);border-radius:8px;cursor:pointer;font-size:12.5px;color:var(--ink2)}
.gh-mini button:hover{background:var(--hover);color:var(--ink)}

/* ana sütun */
.gh-col{display:flex;flex-direction:column;min-width:0;min-height:0;position:relative;background:var(--bg)}
.gh-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:14px 22px 12px;border-bottom:1px solid var(--line);background:var(--bg)}
.gh-head h1{margin:0;font-size:20px;letter-spacing:-.015em;line-height:1.2}
.gh-scope{color:var(--ink2);font-size:13px}
.gh-head .gh-grow{flex:1}
.gh-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 22px;border-bottom:1px solid var(--line);background:var(--bg)}
.gh-page{flex:1;display:flex;flex-direction:column;min-height:0;min-width:0;background:var(--bg)}
.gh-work{flex:1;min-height:0;display:flex;position:relative;background:var(--bg)}
.gh-cell .gh-badge{white-space:normal;border-radius:8px}
.gh-search input{width:170px}
.gh-select{max-width:150px;height:34px;padding:0 8px;border:1px solid var(--line2);border-radius:9px;background:var(--surface);font-size:13px}
.gh-now{border:1px solid var(--line2);border-radius:10px;padding:12px 14px;margin:12px 0;background:var(--bg)}
.gh-now h3{margin:0 0 4px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink3)}
.gh-now p{margin:0 0 4px;font-size:14px;line-height:1.5}
.gh-now ul{margin:4px 0 0;padding-left:18px;font-size:14px;line-height:1.6}
.gh-listwrap{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}
.gh-list{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;background:var(--bg)}
.gh-panel{width:clamp(430px,44%,660px);flex:none;border-left:1px solid var(--line);background:var(--surface);display:flex;flex-direction:column;min-height:0;min-width:0}
.gh-panel-scroll{flex:1;min-height:0;overflow:auto;padding:0 22px 18px}
.gh-panel-head{padding:16px 22px 12px;border-bottom:1px solid var(--line);display:flex;gap:12px;align-items:flex-start;background:var(--surface)}
.gh-panel-head h2{margin:0;font-size:17px;line-height:1.3;letter-spacing:-.01em;overflow-wrap:anywhere}
.gh-actbar{border-top:1px solid var(--line);background:var(--surface);padding:10px 22px 12px;display:flex;flex-direction:column;gap:7px;max-height:46%;overflow:auto;flex:none}
.gh-actbar .gh-field{margin:0}
.gh-actbar .gh-field textarea{min-height:52px}
.gh-tools .gh-seg button{padding:0 9px}
.gh-empty-panel{margin:auto;max-width:360px;padding:30px;text-align:center;color:var(--ink2)}
.gh-pre{padding:20px 22px}

/* satırlar */
.gh-rowhead{display:grid;gap:12px;padding:8px 22px;font-size:11.5px;letter-spacing:.05em;text-transform:uppercase;color:var(--ink3);border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--bg);z-index:2}
.gh-row{display:grid;gap:12px;align-items:start;padding:11px 22px;border-bottom:1px solid var(--line);cursor:pointer;position:relative;background:transparent;text-align:left;width:100%;border-left:0;border-right:0;border-top:0;color:inherit}
.gh-row:hover{background:var(--hover)}
.gh-row[aria-selected=true]{background:var(--sel);box-shadow:inset 3px 0 0 var(--sel-bar)}
.gh-row:focus-visible{outline:2px solid var(--focus);outline-offset:-2px;border-radius:0}
.gh-row .t{font-weight:600;line-height:1.35;overflow-wrap:anywhere}
.gh-row .s{color:var(--ink2);font-size:12.5px;margin-top:2px;overflow-wrap:anywhere}
.gh-cell{font-size:13px;min-width:0;overflow-wrap:anywhere}
.gh-cell.dim{color:var(--ink2)}
.gh-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}

/* parçalar */
.gh-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:0 14px;border-radius:9px;border:1px solid var(--line2);background:var(--surface);color:var(--ink);cursor:pointer;font-weight:550;white-space:nowrap}
.gh-btn:hover:not(:disabled){background:var(--hover)}
.gh-btn.pri{background:var(--accent);border-color:var(--accent-line);color:var(--accent-ink);font-weight:650}
.gh-btn.pri:hover:not(:disabled){filter:brightness(.96);background:var(--accent)}
.gh-btn.dng{color:var(--crit);border-color:color-mix(in srgb,var(--crit) 40%,transparent)}
.gh-btn.sm{min-height:30px;padding:0 10px;font-size:13px;border-radius:8px}
.gh-btn.ghost{border-color:transparent;background:transparent;color:var(--ink2)}
.gh-btn:disabled{opacity:.5;cursor:not-allowed}
.gh-iconbtn{width:34px;height:34px;padding:0;flex:none}
.gh-seg{display:inline-flex;border:1px solid var(--line2);border-radius:9px;overflow:hidden;background:var(--surface)}
.gh-seg button{border:0;background:transparent;min-height:32px;padding:0 12px;cursor:pointer;color:var(--ink2);border-right:1px solid var(--line);font-size:13px;display:inline-flex;gap:6px;align-items:center}
.gh-seg button:last-child{border-right:0}
.gh-seg button:hover{background:var(--hover);color:var(--ink)}
.gh-seg button[aria-pressed=true]{background:var(--sel);color:var(--ink);font-weight:650;box-shadow:inset 0 -2px 0 var(--sel-bar)}
.gh-seg .n{font-variant-numeric:tabular-nums;color:var(--ink3);font-size:12px}
.gh-seg button[aria-pressed=true] .n{color:var(--ink)}
.gh-search{position:relative;display:flex;align-items:center}
.gh-search svg{position:absolute;left:9px;color:var(--ink3);pointer-events:none}
.gh-search input{height:34px;width:min(280px,100%);padding:0 10px 0 32px;border:1px solid var(--line2);border-radius:9px;background:var(--surface)}
.gh-search input::placeholder{color:var(--ink3)}
.gh-field{display:flex;flex-direction:column;gap:5px;margin:10px 0}
.gh-field label{font-size:12.5px;font-weight:600;color:var(--ink)}
.gh-field .hint{font-size:12px;color:var(--ink2)}
.gh-field input,.gh-field textarea,.gh-field select{border:1px solid var(--line2);border-radius:9px;background:var(--bg);padding:8px 10px;min-height:36px;width:100%}
.gh-field textarea{min-height:76px;resize:vertical;line-height:1.45}
.gh-field input:focus-visible,.gh-field textarea:focus-visible,.gh-field select:focus-visible{outline-offset:0;border-radius:9px}
.gh-badge{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;background:var(--hover);color:var(--ink2);white-space:nowrap;line-height:1.5}
.gh-badge.crit{background:var(--crit-bg);color:var(--crit)}.gh-badge.warn{background:var(--warn-bg);color:var(--warn)}
.gh-badge.info{background:var(--info-bg);color:var(--info)}.gh-badge.ok{background:var(--ok-bg);color:var(--ok)}
.gh-badge.ex{background:transparent;border:1px dashed var(--warn);color:var(--warn)}
.gh-sec{padding:16px 0 4px;border-top:1px solid var(--line)}
.gh-sec:first-of-type{border-top:0}
.gh-sec h3{margin:0 0 8px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink3);display:flex;gap:8px;align-items:center}
.gh-sec h3 .no{display:grid;place-items:center;width:18px;height:18px;border-radius:999px;background:var(--hover);color:var(--ink2);font-size:11px;letter-spacing:0}
.gh-kv{display:grid;grid-template-columns:minmax(110px,150px) minmax(0,1fr);gap:6px 14px;margin:0}
.gh-kv dt{color:var(--ink2);font-size:13px}.gh-kv dd{margin:0;overflow-wrap:anywhere}
.gh-note{font-size:13px;color:var(--ink2);line-height:1.5}
.gh-callout{border:1px solid var(--line2);border-left-width:3px;border-radius:8px;padding:9px 12px;font-size:13px;line-height:1.5;background:var(--bg);margin:8px 0}
.gh-callout.warn{border-left-color:var(--warn);background:var(--warn-bg)}.gh-callout.crit{border-left-color:var(--crit);background:var(--crit-bg)}
.gh-callout.info{border-left-color:var(--info);background:var(--info-bg)}.gh-callout.ok{border-left-color:var(--sel-bar);background:var(--ok-bg)}
.gh-why{font-size:12.5px;color:var(--warn);margin-top:3px}
.gh-diff{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.gh-diff>div{border:1px solid var(--line);border-radius:9px;padding:10px 12px;background:var(--bg);font-size:13px;line-height:1.55;overflow-wrap:anywhere}
.gh-diff>div.new{border-color:var(--accent-line)}
.gh-diff h4{margin:0 0 4px;font-size:11.5px;letter-spacing:.05em;text-transform:uppercase;color:var(--ink3)}
.gh-site{border:1px solid var(--line);border-radius:9px;padding:9px 12px;margin:6px 0;background:var(--bg)}
.gh-site b{font-weight:600}
.gh-from{display:inline-block;font-size:11.5px;padding:1px 7px;border-radius:5px;font-weight:600;margin-right:6px}
.gh-from.official{background:var(--ok-bg);color:var(--ok)}.gh-from.plan{background:var(--info-bg);color:var(--info)}.gh-from.example{background:var(--warn-bg);color:var(--warn)}
.gh-hist{list-style:none;margin:0;padding:0}
.gh-hist li{display:grid;grid-template-columns:132px minmax(0,1fr);gap:12px;padding:7px 0;border-bottom:1px solid var(--line);font-size:13px}
.gh-hist li:last-child{border-bottom:0}.gh-hist .w{color:var(--ink2)}
.gh-plain{display:contents}
.gh-ver{display:flex;flex-direction:column;flex:1;min-height:0}
.gh-ver-docs{display:flex;gap:12px;padding:12px 16px;flex:0 1 56%;min-height:170px;overflow:auto}
.gh-ver>.gh-panel-scroll{min-height:120px}
.gh-ver-docs>.gh-callout{align-self:flex-start;flex:1}
.gh-ver-docs[data-stale=true]{flex-direction:column}.gh-ver-docs[data-stale=true]>.gh-callout{align-self:stretch;flex:none}.gh-ver-docs[data-stale=true]>.gh-file{flex:1 0 360px}
.gh-scanline{margin:0;padding:5px 22px;font-size:12px;color:var(--ink2);border-bottom:1px solid var(--line)}
[data-testid="scanner-basis"]{display:inline;margin-left:8px}
[data-testid="scanner-basis"]>summary{display:inline;cursor:pointer;text-decoration:underline}
[data-testid="scanner-basis"][open]{display:block;margin:4px 0 0}
.gh-files{display:flex;height:clamp(300px,52vh,620px);margin:12px 0}
.gh-file{margin:0;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--bg);display:flex;flex-direction:column;min-width:0;min-height:0;flex:1 1 0}
.gh-file figcaption{display:grid;gap:2px;padding:8px 12px;font-size:12.5px;background:var(--surface);border-bottom:1px solid var(--line);overflow-wrap:anywhere}.gh-file figcaption span{color:var(--ink2)}
.gh-file-pages{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:8px;padding:8px}.gh-file-pages img{width:100%;max-width:640px;align-self:center;height:auto;display:block;background:#fff;border:1px solid var(--line)}
.gh-file-pages[data-zoom=true] img{width:240%;max-width:1200px;align-self:flex-start;flex:none}
.gh-file-limit{margin:0;padding:7px 12px;font-size:12.5px;background:var(--warn-bg);color:var(--warn);border-bottom:1px solid var(--line)}
.gh-file-foot{display:flex;flex-wrap:wrap;border-top:1px solid var(--line);background:var(--surface)}
.gh-file-foot button{padding:8px 12px;font:inherit;font-size:12.5px;text-decoration:underline;cursor:pointer;color:var(--ink);background:none;border:0}
@media (min-width:1100px){
  .gh-ver{display:grid;grid-template-columns:minmax(0,1fr) clamp(300px,37%,420px);grid-template-rows:auto minmax(0,1fr) auto}
  .gh-ver>.gh-panel-head{grid-column:1/-1;padding-top:14px!important;padding-right:56px}
  .gh-ver-docs{grid-column:1;grid-row:2/4;min-height:0}
  .gh-ver>.gh-panel-scroll{min-height:0;grid-column:2;grid-row:2;padding:0 16px 12px;border-left:1px solid var(--line)}
  .gh-ver>.gh-panel-scroll .gh-kv{grid-template-columns:90px minmax(0,1fr)}.gh-ver>.gh-panel-scroll .gh-hist li{grid-template-columns:minmax(0,1fr);gap:3px}
  .gh-ver>.gh-actbar{grid-column:2;grid-row:3;max-height:none;padding:8px 16px;gap:5px;border-left:1px solid var(--line)}.gh-ver>.gh-actbar .gh-field textarea{min-height:40px;height:44px}.gh-ver>.gh-actbar .gh-why{font-size:12px;margin-top:0;line-height:1.35}
}
.gh-state{padding:34px 22px;max-width:560px}
.gh-state h2{margin:0 0 6px;font-size:16px}.gh-state p{margin:0 0 12px;color:var(--ink2)}
.gh-state.err h2{color:var(--crit)}.gh-state.lock h2{color:var(--ink)}
.gh-spin{display:inline-block;width:16px;height:16px;border:2px solid var(--line2);border-top-color:var(--sel-bar);border-radius:50%;animation:ghs .8s linear infinite;vertical-align:-3px;margin-right:8px}
@keyframes ghs{to{transform:rotate(360deg)}}
.gh-skel{height:14px;border-radius:6px;background:linear-gradient(90deg,var(--hover),var(--line),var(--hover));background-size:200% 100%;animation:ghk 1.2s ease-in-out infinite;margin:10px 22px}
@keyframes ghk{0%{background-position:200% 0}100%{background-position:-200% 0}}
.gh-toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:10px 16px;border-radius:10px;font-size:13.5px;z-index:20;max-width:min(560px,92vw)}
.gh-prio{margin:16px 22px 0;border:1px solid var(--line);border-radius:12px;background:var(--surface)}
.gh-prio h2{margin:0;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink3);padding:12px 16px 4px}
.gh-prio .rule{padding:0 16px 8px;color:var(--ink2);font-size:12.5px}
.gh-prio-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:14px;align-items:center;padding:11px 16px;border-top:1px solid var(--line)}
.gh-prio-item:first-of-type{border-top:1px solid var(--line)}
.gh-prio-item.first{background:var(--sel)}
.gh-prio-item .why{font-size:12.5px;color:var(--ink2);margin-top:2px}
.gh-areas{display:flex;flex-direction:column;gap:6px;padding:14px 22px 0}
.gh-arearow{display:grid;grid-template-columns:250px minmax(0,1fr);gap:6px;align-items:start}
.gh-chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center;min-height:38px}
.gh-arearow .gh-area{color:inherit;text-decoration:none}
.gh-counter{text-decoration:none;color:inherit}
.gh-counter b{font-variant-numeric:tabular-nums}
.gh-counter.zero{color:var(--ink3)}
.gh-area{display:flex;gap:8px;align-items:baseline;border:1px solid var(--line);border-radius:10px;padding:7px 12px;background:var(--surface);font-size:13px}
.gh-area b{font-size:16px;font-variant-numeric:tabular-nums}
.gh-area.bad{border-color:var(--crit)}.gh-area.lock{color:var(--ink3);background:transparent}
.gh-grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.gh-back{display:none}
.gh-kbd{font-size:11.5px;color:var(--ink3);padding:6px 22px;border-top:1px solid var(--line)}
.gh-kbd kbd{font:inherit;border:1px solid var(--line2);border-radius:4px;padding:0 4px;background:var(--surface)}
.gh-tbl{width:100%;border-collapse:collapse;font-size:13px}
.gh-tbl th{font-size:11.5px;letter-spacing:.05em;text-transform:uppercase;color:var(--ink3);text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
.gh-tbl td{padding:8px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}

/* ───── ortak tasarım dili: ışıklı zemin, iç içe yüzeyler, klasörlü cam kenar çubuğu, tek koyu karar düğmesi ───── */
.gh{font-family:GHGeist,-apple-system,"Segoe UI",system-ui,sans-serif;grid-template-columns:272px minmax(0,1fr);gap:16px;padding:18px;
  background:radial-gradient(60% 70% at 0% 15%,var(--cool),transparent 70%),radial-gradient(55% 65% at 100% 95%,var(--warm),transparent 70%),radial-gradient(50% 55% at 62% 0%,var(--neutral),transparent 70%),var(--sunk)}
.gh h1,.gh h2,.gh h3,.gh b,.gh .t{font-weight:600}
.gh-side{background:var(--side);border-right:0;border-radius:28px;box-shadow:var(--shadow);-webkit-backdrop-filter:blur(50px) saturate(1.9);backdrop-filter:blur(50px) saturate(1.9)}
.gh-brand{padding:20px 18px 12px}.gh-logo{width:42px;height:42px;border-radius:13px;background:#03132B;color:#E6EF00;font-size:21px;font-weight:600}.gh-brand b{font-size:17px}
.gh-navlabel{text-transform:none;letter-spacing:0;font-size:12.5px}
.gh-nav{padding:6px 12px;gap:3px}
.gh-nav a,.gh-nav button.gh-navi{min-height:44px;border-radius:14px;color:var(--ink);gap:11px;flex:none}
.gh-nav a[aria-current=page]{background:var(--card);box-shadow:var(--shadow)}
.gh-nav a[aria-current=page] .gh-cnt{background:var(--accent);color:var(--accent-ink)}
.gh-folder{position:relative;width:22px;height:16px;flex:none;margin-top:3px;border-radius:3px 5px 5px 5px;background:#fff;box-shadow:0 1px 4px rgba(30,40,70,.22)}
.gh-folder::before{content:"";position:absolute;left:0;top:-3px;width:10px;height:5px;border-radius:3px 3px 0 0;background:#fff}
.gh-folder::after{content:"";position:absolute;left:8px;top:5px;width:6px;height:6px;border-radius:6px;background:var(--dot,#566072)}
.gh-nav a.gh-sub{min-height:34px;padding-left:44px;font-size:13px;color:var(--ink2)}
.gh-side-foot{border-top:0;padding:14px}
.gh-mini button{border:0;border-radius:999px;background:var(--card);min-height:38px}
.gh-col{background:var(--wrap);border-radius:36px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.55),var(--shadow);overflow:hidden}
.gh[data-theme=dark] .gh-col{box-shadow:inset 0 0 0 1px rgba(255,255,255,.07),var(--shadow)}
.gh-page,.gh-work,.gh-list,.gh-head,.gh-tools{background:transparent}
.gh-head{border-bottom:0;padding:22px 26px 10px}.gh-head h1{font-size:30px;letter-spacing:-.045em}
.gh-tools{border-bottom:0;padding:4px 26px 12px}
.gh-select{height:40px;border:0;border-radius:999px;box-shadow:var(--shadow)}
.gh-search input{height:42px;border:0;border-radius:999px;box-shadow:var(--shadow);padding-left:38px}.gh-search svg{left:14px}
.gh-btn{min-height:42px;padding:0 18px;border:0;border-radius:999px;background:var(--card);box-shadow:0 4px 14px rgba(60,80,120,.1);font-weight:500}
.gh-btn.pri{background:var(--accent);color:var(--accent-ink);font-weight:600}.gh-btn.pri:hover:not(:disabled){background:var(--accent);filter:brightness(1.18)}
.gh-btn.sm{min-height:34px;padding:0 13px;border-radius:999px}.gh-btn.ghost{background:transparent;box-shadow:none}.gh-btn.dng{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--crit) 40%,transparent)}
.gh-btn:active:not(:disabled){transform:scale(.97)}.gh-iconbtn{width:42px;height:42px;padding:0}
.gh-seg{border:0;border-radius:999px;padding:4px;background:var(--card);box-shadow:var(--shadow);flex-wrap:wrap}
.gh-seg button{border:0;border-radius:999px;min-height:34px;padding:0 13px}
.gh-seg button[aria-pressed=true]{background:var(--accent);color:var(--accent-ink);box-shadow:none}.gh-seg button[aria-pressed=true] .n{color:var(--accent-ink)}
.gh-rowhead{border-bottom:0;background:var(--glass);margin:0 14px;padding-left:18px;padding-right:18px;border-radius:999px;text-transform:none;letter-spacing:0;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}
.gh-row{margin:8px 14px;width:calc(100% - 28px);padding:15px 18px;border:0;border-radius:24px;background:var(--card);box-shadow:0 6px 22px rgba(60,80,120,.07)}
.gh-row:hover{background:var(--surface);box-shadow:var(--shadow)}
.gh-row[aria-selected=true]{background:var(--surface);box-shadow:0 0 0 2px var(--accent),var(--shadow)}
.gh-panel{margin:10px 12px 12px 4px;border-left:0;border-radius:32px;box-shadow:var(--shadow);overflow:hidden}
.gh-panel-head{border-bottom:0;padding:22px 26px 12px}.gh-panel-head h2{font-size:22px;letter-spacing:-.03em}
.gh-panel-scroll{padding-left:26px;padding-right:26px}
.gh-actbar{border-top:0;box-shadow:0 -10px 30px rgba(60,80,120,.08)}
.gh-field input,.gh-field textarea,.gh-field select{border:1px solid var(--line2);border-radius:16px;background:var(--surface);padding:10px 14px;min-height:42px}
.gh-field input:focus-visible,.gh-field textarea:focus-visible,.gh-field select:focus-visible{border-radius:16px}
.gh-sec{border-top:0}.gh-sec h3,.gh-basis h3,.gh-prio h2,.gh-now h3,.gh-tbl th,.gh-diff h4{text-transform:none;letter-spacing:0;font-size:13px}
.gh-now,.gh-basis,.gh-site,.gh-diff>div{border:0;border-radius:20px;background:var(--bg)}.gh-diff>div.new{box-shadow:inset 0 0 0 2px var(--ok)}
.gh-callout{border:0;border-radius:18px;padding:12px 16px}
.gh-file{border-radius:22px}
.gh-prio{margin:8px 14px 0;border:0;border-radius:30px;background:var(--card);box-shadow:var(--shadow);padding:6px}
.gh-prio-item,.gh-prio-item:first-of-type{border-top:0;border-radius:22px}.gh-prio-item.first{background:var(--bg)}
.gh-area{border:0;border-radius:999px;background:var(--card);box-shadow:var(--shadow);padding:10px 18px}.gh-area.bad{box-shadow:inset 0 0 0 2px var(--crit)}
.gh-arearow{align-items:center}
.gh-hero{position:relative;flex:none;margin:6px 14px 12px;height:236px;border-radius:32px;overflow:hidden;background:var(--surface);box-shadow:var(--shadow)}
.gh-hero-img{position:absolute;inset:0}.gh-hero-img>div{width:100%;height:100%}
.gh[data-theme=dark] .gh-hero-img{filter:brightness(.55) saturate(.8)}
.gh-hello{position:absolute;left:14px;top:14px;bottom:14px;width:min(380px,calc(100% - 28px));display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;padding:20px 24px;border-radius:24px;background:#0D0E11;color:#fff}
.gh-hello small{color:#C3C9D4;font-size:13px}.gh-hello h2{margin:0;font-size:27px;line-height:1.12;letter-spacing:-.04em}
.gh-hello button{min-height:42px;padding:0 20px;border:0;border-radius:999px;background:#fff;color:#0D0E11;font-weight:600;cursor:pointer}
.gh-toast{border-radius:999px}
.gh-state{margin:14px;border-radius:30px;background:var(--card);box-shadow:var(--shadow)}
@media (prefers-reduced-transparency:reduce){.gh-side,.gh-rowhead{-webkit-backdrop-filter:none;backdrop-filter:none;background:var(--surface)}}

/* ayrıntı paneli açıkken liste dar kalır: ikincil sütunlar gizlenir, kritik sütunlar (başlık, durum, bekleme) kalır */
@media (min-width:1181px){.gh-work[data-panel=open] .gh-row,.gh-work[data-panel=open] .gh-rowhead{grid-template-columns:var(--colsc)!important}.gh-work[data-panel=open] [data-opt]{display:none}}
/* Mevzuat: kayıt (okuma) ve işlem sütunu. Dar pencerede tek akış: başlık, neden bekliyor ve dayanak, metin, karar. */
.gh-leg{flex:1;min-height:0;display:flex;flex-direction:column;overflow:auto}
.gh-leg>div,.gh-leg-actscroll{display:contents}
.gh-leg .gh-panel-head{order:1}.gh-leg-top{order:2;padding:0 22px}.gh-leg .gh-panel-scroll{order:3;flex:none;overflow:visible}.gh-leg-decide{order:4;padding:0 22px 18px}
.gh-leg .gh-actbar{order:5;position:sticky;bottom:0;max-height:none}
.gh-basis{border:1px solid var(--line);border-radius:10px;padding:10px 14px 12px;margin:12px 0;background:var(--bg)}
.gh-basis h3{margin:0 0 6px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink3)}
.gh-basis .gh-kv{grid-template-columns:76px minmax(0,1fr);font-size:13px}
@media (min-width:1280px){
  .gh-work.queue .gh-listwrap{flex:none;width:clamp(300px,25%,420px)}
  .gh-work.queue[data-panel=closed] .gh-listwrap{flex:1;width:auto}
  .gh-work.queue[data-panel=open] .gh-panel{flex:1;width:auto}
  .gh-work.queue[data-panel=open] .gh-rowhead{display:none}
  .gh-work.queue[data-panel=open] .gh-row{grid-template-columns:minmax(0,1fr)!important;gap:5px;padding:11px 16px}
  .gh-work.queue[data-panel=open] .gh-kbd{display:none}
  .gh-leg{display:grid;grid-template-columns:minmax(0,1fr) clamp(320px,36%,440px);grid-template-rows:minmax(0,1fr);overflow:hidden}
  .gh-leg>.gh-leg-doc{display:block;overflow:auto;min-height:0;overscroll-behavior:contain;scroll-padding-top:110px}
  .gh-leg>.gh-leg-act{display:flex;flex-direction:column;min-height:0;border-left:1px solid var(--line);background:var(--sunk)}
  .gh-work.queue .gh-panel{position:relative}
  .gh-work.queue .gh-panel>div:first-child:not(.gh-leg){position:absolute;right:4px;top:4px;z-index:5;padding:0!important}
  .gh-leg .gh-basis{margin:36px 0 8px}.gh-leg .gh-now{margin:8px 0;padding:10px 12px}.gh-leg .gh-now p,.gh-leg .gh-now ul{font-size:13px}
  .gh-leg .gh-actbar .gh-field textarea{min-height:40px}.gh-leg .gh-actbar .gh-why{font-size:12px;margin-top:0;line-height:1.35}
  .gh-leg-actscroll{display:block;flex:1;min-height:0;overflow:auto}
  .gh-leg-top,.gh-leg-decide{padding:0 16px}.gh-leg-decide{padding-bottom:16px}
  .gh-leg .gh-panel-head{position:sticky;top:0;z-index:3;background:var(--glass);-webkit-backdrop-filter:blur(16px) saturate(1.5);backdrop-filter:blur(16px) saturate(1.5);padding-top:14px!important}
  .gh-leg .gh-panel-scroll{padding:0 22px 24px}
  .gh-leg .gh-actbar{position:static;max-height:50%;padding:6px 16px 10px;gap:5px}
  .gh-leg .gh-diff{grid-template-columns:1fr}
}
@media (min-width:1700px){.gh-leg .gh-diff{grid-template-columns:1fr 1fr}}

/* geniş masaüstü: satırlar gereksiz uzamasın */
@media (min-width:1800px){.gh-work:not(.queue) .gh-panel{width:clamp(520px,36%,760px)}.gh-listwrap .gh-list>*{max-width:1280px}}
/* dar pencere: kenar çubuğu simge şeridi, ayrıntı tam sayfa */
@media (max-width:1180px){.gh{grid-template-columns:76px minmax(0,1fr);gap:10px;padding:10px}.gh-nav a.gh-sub{display:none}.gh-panel{margin:0;border-radius:0}.gh-brand b,.gh-brand small,.gh-nav a span.l,.gh-navlabel,.gh-user,.gh-roles,.gh-nav .gh-cnt{display:none}
  .gh-nav a{justify-content:center;padding:0}.gh-brand{justify-content:center;padding:14px 0}.gh-mini{flex-direction:column}.gh-mini button span{display:none}
  .gh-panel{position:absolute;inset:0;width:auto;z-index:4;border-left:0}.gh-back{display:inline-flex}}
@media (max-width:760px){.gh{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}.gh-col{border-radius:24px}.gh-nav a{flex:none}.gh-side{flex-direction:row;border-right:0;border-bottom:1px solid var(--line);overflow-x:auto}
  .gh-brand{padding:6px 10px}.gh-nav{flex-direction:row;padding:4px 6px;overflow:visible;flex:1}.gh-nav a{min-width:44px}.gh-side-foot{border-top:0;flex-direction:row;padding:4px 8px}
  .gh-head,.gh-tools{padding-left:14px;padding-right:14px}.gh-row,.gh-rowhead{padding-left:14px;padding-right:14px}.gh-rowhead{display:none!important}.gh-diff{grid-template-columns:1fr}.gh-kv{grid-template-columns:1fr}
  .gh-row{grid-template-columns:1fr!important}.gh-grid2{grid-template-columns:1fr}.gh-panel-scroll,.gh-panel-head,.gh-actbar{padding-left:14px;padding-right:14px}.gh-hist li{grid-template-columns:1fr;gap:2px}}
@media (prefers-reduced-motion:reduce){.gh-spin,.gh-skel{animation:none}}
`;
