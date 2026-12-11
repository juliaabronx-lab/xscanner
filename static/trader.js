// xScanner trader layout: Pulse board, token page, watchlist, wallet tracker. Read-only: no keys, no swaps, no orders.
// Data: /api/pulse (incremental), /api/token, /api/trades, /api/dev, /api/wallet, /api/quotes. Ideas (three columns, filters, presets,
// token page layout) follow Axiom's public docs; no code or assets are copied and no Axiom API is called.
(()=>{
'use strict';
const LS=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}};
const LSs=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const now=()=>Date.now()/1000;
const ageS=s=>{if(s==null||!isFinite(s))return'—';s=Math.max(0,Math.floor(s));if(s<60)return s+'s';if(s<3600)return Math.floor(s/60)+'m';if(s<86400)return Math.floor(s/3600)+'h '+(Math.floor(s/60)%60)+'m';return Math.floor(s/86400)+'d'};
const shortMint=m=>{if(!m)return'';return /pump$/i.test(m)&&m.length>10?m.slice(0,4)+'...pump':m.slice(0,4)+'...'+m.slice(-4)};
const mcTier=mc=>{if(mc==null||!isFinite(+mc))return'';mc=+mc;return mc<3e4?'mc-cyn':mc<1.5e5?'mc-gld':'mc-grn'};
const ringCls=(r,col)=>{if(r.bd==='flagged'||r.ebl)return'ring-risk';if(col==='migrated'||r.d==='pumpswap')return'ring-mig';if(col==='final'||(r.cv!=null&&r.cv>=70))return'ring-final';return'ring-new'};
const chartH=()=>window.innerWidth<700?Math.max(300,Math.round(window.innerHeight*0.5)):Math.max(420,Math.round(window.innerHeight*0.62));   /* axiom-pro: taller chart (phone ~420 of 844, desktop ~560 of 900) */
function paintSol(v){if(v>0)try{window.XS_SOL=+v}catch(e){}const px=(v>0?+v:window.XS_SOL);const t=px?('SOL $'+Number(px).toLocaleString('en-US',{maximumFractionDigits:2})):'';const a=$('#solPillTxt')||$('#solPill'),b=$('#dockSolTxt')||$('#dockSol');if(a)a.textContent=t||'SOL';const wrap=$('#dockSol');if(b)b.textContent=t;if(wrap){wrap.style.visibility=px?'visible':'hidden';wrap.classList.toggle('dt-wait',!px)}const pill=$('#solPill');if(pill){pill.style.visibility=px?'visible':'';pill.classList.toggle('dt-wait',!px)}}window.paintSol=paintSol;

const num=v=>v==null||v===''||!isFinite(+v)?null:+v;
const pc1=v=>v==null?'—':`<span class="${v>=0?'up':'dn'}">${v>=0?'+':''}${Math.abs(v)>=1000?Math.round(v).toLocaleString():(+v).toFixed(1)}%</span>`;
const pTxt=(v,d=1)=>v==null?'—':(+v).toFixed(d)+'%';
// ui29: one empty-state pattern (title 15/600, one line 13/muted, one ghost CTA, optional suggestions)
function emptyState(title,line,cta,extra){return `<div class="ui-empty"><b>${esc(title)}</b><p>${esc(line)}</p>${cta||''}${extra||''}</div>`}
function suggestHTML(){try{const rows=[...P.rows.values()].filter(r=>r.st&&r.mc!=null&&(r.lq||0)>=1000).sort((a,b)=>(b.v1||0)-(a.v1||0)).slice(0,3);
  if(!rows.length)return'';return `<div class="ui-suggest"><small class="muted">Busy on Pulse right now</small>${rows.map(r=>`<div class="ui-sg"><a href="/token/${esc(r.m)}" data-tok="${esc(r.m)}">$${esc(symOf(r))}</a><span class="mono">${usd(r.mc)}</span><button type="button" class="ghost sm" data-star="${esc(r.m)}" aria-label="Watch ${esc(symOf(r))}">Watch</button></div>`).join('')}</div>`}catch(e){return''}}
const hostOk=u=>{try{const x=new URL(u);return x.protocol==='https:'||x.protocol==='http:'}catch(e){return false}};
const ext=(u,t,cls='')=>hostOk(u)?`<a class="${cls}" href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${t}</a>`:'';
const WSOL='So11111111111111111111111111111111111111112';
const B58=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const toast=(msg,cls='')=>{let b=document.getElementById('toasts');if(!b){b=document.createElement('div');b.id='toasts';document.body.appendChild(b)}
  const t=document.createElement('div');t.className='toast '+cls;t.innerHTML=msg;b.appendChild(t);setTimeout(()=>t.classList.add('out'),6500);setTimeout(()=>t.remove(),7200)};
window.toast=toast;
const symOf=r=>r.s||r.sym||'?';
const SC=['feed','narr','risk','paper','xfeed'];
const isP=v=>v==='pulse'||v==='trend';
function navSync(){const sc=SC.includes(view);const h=$('#scHead');if(h)h.classList.toggle('hidden',!sc);const n=$('#scNav');if(n)n.classList.toggle('on',sc);
  $$('#subtabs button').forEach(b=>b.classList.toggle('on',b.dataset.v===view))}
const kvRow=(k,v,extra='')=>`<div class="kvr"><span class="kk">${k}</span><span class="kvv">${v}</span>${extra?`<span class="kx">${extra}</span>`:''}</div>`;
const addrCell=(a,kind='account')=>a?`<code class="addr" title="${esc(a)}">${esc(a)}</code>`:'—';
const addrBtns=(a,kind='account')=>a?`<button class="cpy mini" data-cp="${esc(a)}" title="Copy" aria-label="Copy">${ICO.copy}</button><a class="xl" href="https://solscan.io/${kind}/${esc(a)}" target="_blank" rel="noopener noreferrer" title="Open in Solscan">Solscan ↗</a>`:'';
const dateS=t=>t?new Date(t*1000).toLocaleString('en-GB',{timeZone:'Asia/Kuala_Lumpur',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' MYT':'—';
// fix20: every token image carries a letter avatar as its background, so a slow, blank or broken logo never shows an
// empty ring on first paint (tremps / DLUP98 / DRILL); after two failed loads the avatar itself becomes the image.
const SVGNS='http:/'+'/www.w3.org/2000/svg';
const _avC=['#6c7cff','#14ab7d','#f3ba2f','#e8578a','#38bdf8','#a78bfa','#fb923c','#22c55e'];
function avatarUri(m,sym){const t=String(sym||m||'?').replace(/^\$/,'').replace(/[^A-Za-z0-9]/g,'').slice(0,1).toUpperCase()||'?';
  let h=0;for(const ch of String(m||sym||''))h=(h*31+ch.charCodeAt(0))>>>0;const c=_avC[h%_avC.length];
  return 'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="${SVGNS}" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="${c}"/><text x="32" y="43" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="30" fill="#0b0d12" fill-opacity=".85">${t}</text></svg>`)}
/* wn1: the token page avatar always goes through same-origin /api/img (direct ipfs.io logos hit ERR_BLOCKED_BY_RESPONSE.NotSameOrigin) */
const tokImgDirect=(r,cls='pimgi')=>{const u=cls!=='tkimg'&&r.img&&hostOk(r.img)?r.img:imgUrl(r.m,symOf(r));const av=avatarUri(r.m,symOf(r));
  return `<img class="${cls}" src="${esc(u)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="background:#1c2130 url(&quot;${esc(av)}&quot;) center/cover no-repeat" data-fb="${esc(imgUrl(r.m,symOf(r)))}" data-av="${esc(av)}" onerror="if(!this.dataset.f){this.dataset.f=1;this.src=this.dataset.fb}else if(this.dataset.f==='1'){this.dataset.f=2;this.src=this.dataset.av}else{this.style.visibility='hidden'}">`};
const jupLink=m=>'https://jup.ag/swap/SOL-'+m;
const axLink=(r)=>'https://axiom.trade/meme/'+(r.p||r.m)+'?chain=sol';
const phLink=(r)=>'https://photon-sol.tinyastro.io/en/lp/'+(r.p||r.m);

// ===================================================================== watchlist store (localStorage)
const W={list:LS('xs_watch_v1',[]),alerts:LS('xs_watch_alerts_v1',[]),cfg:LS('xs_watch_cfg_v1',{pct:20,notify:false}),q:{},unseen:0,timer:null};
const saveW=()=>{LSs('xs_watch_v1',W.list);LSs('xs_watch_alerts_v1',W.alerts.slice(0,60));LSs('xs_watch_cfg_v1',W.cfg)};
const isWatched=m=>W.list.some(x=>x.m===m);
function toggleWatch(m,info){
  const i=W.list.findIndex(x=>x.m===m);
  if(i>=0){W.list.splice(i,1);toast('Removed $'+esc(info?.s||'')+' from your watchlist')}
  else{W.list.unshift({m,s:info?.s||'?',n:info?.n||'',ref:info?.px||null,added:Math.floor(now()),px0:info?.px||null});toast('★ Watching $'+esc(info?.s||'')+' — alerts at ±'+W.cfg.pct+'%')}
  saveW();paintStars();if(view==='watch')renderWatch();watchPoll(true)}
function paintStars(){$$('[data-star]').forEach(b=>{const on=isWatched(b.dataset.star);b.classList.toggle('on',on);b.textContent=on?'★':'☆';b.title=on?'Remove from watchlist':'Add to watchlist'});
  const n=W.unseen;const bd=$('#wNavBadge');if(bd){bd.textContent=n;bd.classList.toggle('hidden',!n)}}
document.addEventListener('click',e=>{const b=e.target.closest('[data-star]');if(!b)return;e.preventDefault();e.stopPropagation();
  const m=b.dataset.star;const r=P.rows.get(m)||(TK.cur&&TK.cur.mint===m?{s:TK.cur.symbol,n:TK.cur.name,px:TK.cur.market?.px}:null)||{};toggleWatch(m,{s:symOf(r),n:r.n||r.name,px:r.px});});
async function watchPoll(force){
  if(!W.list.length||document.hidden&&!force)return;
  try{const j=await api('/api/quotes?mints='+W.list.slice(0,30).map(x=>x.m).join(','));W.q=j.quotes||{};W.t=j.t}catch(e){return}
  for(const w of W.list){const q=W.q[w.m];if(!q||!q.px)continue;if(!w.ref){w.ref=q.px;w.px0=w.px0||q.px;continue}
    if(!w.px0)w.px0=q.px;if(q.sym&&w.s==='?')w.s=q.sym;
    const mv=(q.px/w.ref-1)*100;
    if(Math.abs(mv)>=W.cfg.pct){const a={t:Math.floor(now()),m:w.m,s:w.s,from:w.ref,to:q.px,pct:mv};W.alerts.unshift(a);w.ref=q.px;W.unseen++;
      const msg=`$${esc(w.s)} ${mv>=0?'▲':'▼'} ${Math.abs(mv).toFixed(1)}% (${fmtPx(a.from)} → ${fmtPx(a.to)})`;toast(`<b>Watchlist alert</b> ${msg}`,mv>=0?'up':'dn');
      if(W.cfg.notify&&window.Notification&&Notification.permission==='granted'){try{new Notification('xScanner: $'+w.s+' '+(mv>=0?'up ':'down ')+Math.abs(mv).toFixed(1)+'%',{body:fmtPx(a.from)+' → '+fmtPx(a.to)+' · read-only alert, not advice',tag:'xs-'+w.m})}catch(e){}}}}
  saveW();paintStars();if(view==='watch')renderWatch()}
function renderWatch(){
  $('#wlCount').textContent=W.list.length?`(${W.list.length})`:'';$('#wlPct').value=String(W.cfg.pct);$('#wlNotif').checked=!!W.cfg.notify;
  $('#wlList').innerHTML=W.list.length?`<div class="tablewrap"><table class="wltab"><thead><tr><th>Token</th><th>Price</th><th>5m</th><th>1h</th><th>24h</th><th>MCap</th><th>Since added</th><th></th></tr></thead><tbody>`+W.list.map(w=>{const q=W.q[w.m]||{};
    const since=q.px&&w.px0?(q.px/w.px0-1)*100:null;
    return `<tr><td><a href="/token/${esc(w.m)}" class="tl" data-tok="${esc(w.m)}">${tokImg(w.m,w.s,'timg')}<b>$${esc(w.s)}</b></a> <small class="muted">${esc(shortCa(w.m))}</small></td><td>${q.px?fmtPx(q.px):'—'}</td><td>${pc1(q.pc5)}</td><td>${pc1(q.pc1)}</td><td>${pc1(q.pc24)}</td><td>${usd(q.mc)}</td><td>${pc1(since)}</td><td><button class="linkbtn" data-star="${esc(w.m)}">★</button></td></tr>`}).join('')+`</tbody></table></div>`
    :emptyState('Nothing on your watchlist yet','Star a token on Pulse, or paste a CA above.',`<a class="ghost" href="/#pulse" data-go="pulse">Open Pulse</a>`,suggestHTML());
  $('#wlAlerts').innerHTML=W.alerts.length?W.alerts.slice(0,30).map(a=>`<div class="alrt ${a.pct>=0?'up':'dn'}"><b>$${esc(a.s)}</b> ${a.pct>=0?'▲':'▼'} ${Math.abs(a.pct).toFixed(1)}% <small class="muted">${fmtPx(a.from)} → ${fmtPx(a.to)} · ${ageS(now()-a.t)} ago</small></div>`).join(''):`<p class="muted ui-empty-line">No alerts yet. You get one when a watched coin moves ±${esc(W.cfg.pct)}% from the last alert price, while this page is open.</p>`;
  paintStars()}
$('#wlPct').onchange=e=>{W.cfg.pct=+e.target.value;saveW()};
$('#wlNotif').onchange=async e=>{if(e.target.checked){if(!window.Notification){e.target.checked=false;toast('This browser has no notification support.');return}
  const p=await Notification.requestPermission();W.cfg.notify=p==='granted';e.target.checked=W.cfg.notify;if(!W.cfg.notify)toast('Notifications are blocked in the browser settings.')}else W.cfg.notify=false;saveW()};
$('#wlClear').onclick=()=>{W.alerts=[];W.unseen=0;saveW();renderWatch()};
$('#wlAdd').onsubmit=async e=>{e.preventDefault();const v=$('#wlIn').value.trim(),m=(typeof extractMint==='function'?extractMint(v):v);const box=$('#wlMsg');
  if(!B58.test(m||'')){box.className='searchmsg warn';box.textContent='That is not a Solana token address (32-44 letters/numbers).';return}
  box.className='searchmsg hidden';try{const j=await api('/api/quotes?mints='+m);const q=(j.quotes||{})[m];if(!q){box.className='searchmsg warn';box.textContent='No quote came back (the token may have no pair yet, or price sources are rate-limited). Try again in a minute.';return}
    if(!isWatched(m))toggleWatch(m,{s:q.sym,n:q.name,px:q.px});$('#wlIn').value=''}catch(err){box.className='searchmsg err';box.textContent='Could not look that token up: '+err.message}};

// ===================================================================== PULSE
const P={capSt:{},wsFail:0,rows:new Map(),cols:{new:[],final:[],migrated:[]},ver:0,h:'',busy:false,els:new Map(),seg:'new',warming:true,okAt:0,first:true,src:null,filt:null,stale:0};
const DEF_F={minLiq:0,minMc:0,maxMc:0,maxTop10:0,maxDev:0,maxAge:0,minHolders:0,minTx:0,hideBundled:false,hasSocials:false,lpOff:[]};
const BUILTIN={'All':{},'Hide dust':{minLiq:1000},'Clean':{minLiq:3000,maxTop10:30,maxDev:5,hideBundled:true},'Fresh + socials':{maxAge:30,hasSocials:true,minLiq:2000},'Active':{minLiq:5000,minTx:40,minHolders:60},'Low cap':{maxMc:30000,minLiq:2500,hideBundled:true}};
// launchpads: lpOff lists the launchpads the viewer switched OFF; [] = every launchpad (default). No hidden minimum liquidity any more.
P.filt={...DEF_F,...LS('xs_pulse_filters_v1',{})};if(!Array.isArray(P.filt.lpOff))P.filt.lpOff=[];
P.lps={};
let presets=LS('xs_pulse_presets_v1',{});
let activePreset=LS('xs_pulse_active_v1','All');
const fNum=v=>{v=parseFloat(v);return isFinite(v)&&v>0?v:0};
function passes(r){const F=P.filt,age=r.cr?now()-r.cr:null;
  if(F.minLiq&&(r.lq??0)<F.minLiq)return false;
  if(F.minMc&&(r.mc??0)<F.minMc)return false;
  if(F.maxMc&&r.mc!=null&&r.mc>F.maxMc)return false;
  if(F.maxTop10&&(r.t10??r.t10x)!=null&&(r.t10??r.t10x)>F.maxTop10)return false;
  if(F.maxDev&&r.dv!=null&&r.dv>F.maxDev)return false;
  if(F.maxAge&&age!=null&&age>F.maxAge*60)return false;
  if(F.minHolders&&(r.h??0)<F.minHolders)return false;
  if(F.minTx&&((r.b1||0)+(r.s1||0))<F.minTx)return false;
  if(F.hideBundled&&(r.bd==='flagged'||r.ebl))return false;
  if(F.hasSocials&&!(r.tw||r.tg||r.web))return false;
  if(F.lpOff&&F.lpOff.length&&F.lpOff.includes(r.lpi||'other'))return false;
  return true}
function filtCount(){return Object.entries(P.filt).filter(([k,v])=>Array.isArray(v)?v.length>0:(v&&v!==DEF_F[k])).length}
function paintFilters(){const f=$('#pFilters');try{paintLp()}catch(e){}for(const [k,v] of Object.entries(P.filt)){const el=f.elements[k];if(!el)continue;if(el.type==='checkbox')el.checked=!!v;else el.value=v||''}
  const n=filtCount(),b=$('#pFiltN');b.textContent=n;b.classList.toggle('hidden',!n);try{paintColFilt()}catch(e){}}
function paintPresets(){const names=[...Object.keys(BUILTIN),...Object.keys(presets)];
  $('#pPresets').innerHTML=names.map(n=>`<button type="button" data-p="${esc(n)}" class="${n===activePreset?'on':''}">${esc(n)}${presets[n]?` <i data-del="${esc(n)}" title="Delete preset">×</i>`:''}</button>`).join('')}
function setFilters(o,name){P.filt={...DEF_F,...o};activePreset=name||'';LSs('xs_pulse_filters_v1',P.filt);LSs('xs_pulse_active_v1',activePreset);paintFilters();paintPresets();renderAll()}
$('#pPresets').onclick=e=>{const d=e.target.closest('[data-del]');if(d){e.stopPropagation();delete presets[d.dataset.del];LSs('xs_pulse_presets_v1',presets);if(activePreset===d.dataset.del)activePreset='';paintPresets();return}
  const b=e.target.closest('[data-p]');if(!b)return;const n=b.dataset.p;setFilters(BUILTIN[n]||presets[n]||{},n)};
$('#pFiltBtn').onclick=()=>{const f=$('#pFilters'),open=f.classList.toggle('hidden')===false;$('#pFiltBtn').setAttribute('aria-expanded',open);$$('[data-colfilt]').forEach(b=>b.setAttribute('aria-expanded',open?'true':'false'));if(open){paintLp();const d=$('#pDispBox');if(d)d.classList.remove('hidden')}};
// fix20: the global Display / Filters / Quick Buy bar is gone; each column's gear opens the one filter + display form.
document.addEventListener('click',e=>{const g=e.target.closest&&e.target.closest('[data-colfilt]');if(!g)return;e.preventDefault();
  const f=$('#pFilters'),open=f.classList.toggle('hidden')===false;$$('[data-colfilt]').forEach(b=>b.setAttribute('aria-expanded',open?'true':'false'));
  if(open){try{f.querySelector('input,select').focus({preventScroll:true})}catch(_){}}});
function paintColFilt(){const n=filtCount();$$('[data-colfilt]').forEach(b=>{b.classList.toggle('on',n>0);b.dataset.n=n?String(n):'';b.title=n?('Filters and display ('+n+' active)'):'Filters and display'})}
$('#pFilters').addEventListener('input',e=>{const el=e.target;if(!el.name)return;P.filt[el.name]=el.type==='checkbox'?el.checked:fNum(el.value);activePreset='';LSs('xs_pulse_filters_v1',P.filt);LSs('xs_pulse_active_v1','');paintPresets();
  const n=filtCount(),b=$('#pFiltN');b.textContent=n;b.classList.toggle('hidden',!n);try{paintColFilt()}catch(e){}clearTimeout(P.ft);P.ft=setTimeout(renderAll,120)});
$('#pFReset').onclick=()=>setFilters({}, 'All');
// ---- launchpad filter: one chip per launchpad currently on the board (server `lps`), ALL on by default
let lpKey='';
function paintLp(){const box=$('#pLpBox');if(!box)return;const ids=Object.keys(P.lps||{}).sort((a,b)=>(P.lps[b].c-P.lps[a].c)||a.localeCompare(b));
  const off=new Set(P.filt.lpOff||[]);const key=ids.map(k=>k+':'+P.lps[k].c+':'+(off.has(k)?0:1)).join('|');if(key===lpKey)return;lpKey=key;
  const on=ids.filter(k=>!off.has(k)).length;
  box.innerHTML=`<div class="lp-head"><b>Launchpads</b><span class="muted">${ids.length?on+' of '+ids.length+' shown':'none on the board yet'}</span><button type="button" class="ghost" data-lpall>All</button><button type="button" class="ghost" data-lpnone>None</button></div>`+
    `<div class="lp-chips">${ids.map(k=>`<label class="lpchip${off.has(k)?'':' on'}" title="${esc(P.lps[k].n)}: ${P.lps[k].c} on the board"><input type="checkbox" data-lp="${esc(k)}"${off.has(k)?'':' checked'}><i class="lpdot" style="--h:${lpHue(k)}"></i>${esc(P.lps[k].n)} <small>${P.lps[k].c}</small><button type="button" class="lponly" data-lponly="${esc(k)}" title="Only ${esc(P.lps[k].n)}">only</button></label>`).join('')}</div>`}
const LP_SHORT={pumpfun:'pump.fun',letsbonk:'LetsBonk',launchlab:'LaunchLab',bags:'Bags',boop:'Boop',daos:'Daos',easya:'EasyA',tokenmill:'TokenMill'};
const lpShort=r=>LP_SHORT[r.lpi]||r.lpn;
function lpHue(k){let h=0;for(const c of String(k))h=(h*31+c.charCodeAt(0))%360;return h}
function setLpOff(arr){P.filt.lpOff=arr;activePreset='';LSs('xs_pulse_filters_v1',P.filt);LSs('xs_pulse_active_v1','');lpKey='';paintLp();paintPresets();
  const n=filtCount(),b=$('#pFiltN');b.textContent=n;b.classList.toggle('hidden',!n);try{paintColFilt()}catch(e){}renderAll()}
document.addEventListener('click',e=>{const t=e.target;if(!t.closest||!t.closest('#pLpBox'))return;
  const all=Object.keys(P.lps||{});
  if(t.closest('[data-lpall]')){setLpOff([]);return}
  if(t.closest('[data-lpnone]')){setLpOff(all);return}
  const only=t.closest('[data-lponly]');if(only){e.preventDefault();setLpOff(all.filter(k=>k!==only.dataset.lponly));return}});
document.addEventListener('change',e=>{const c=e.target;if(!c.dataset||c.dataset.lp==null)return;const off=new Set(P.filt.lpOff||[]);if(c.checked)off.delete(c.dataset.lp);else off.add(c.dataset.lp);setLpOff([...off])});
$('#pFSave').onclick=()=>{const n=(prompt('Name this preset (saved in this browser only):')||'').trim().slice(0,20);if(!n)return;if(BUILTIN[n]){toast('That name is built in.');return}
  presets[n]={...P.filt};LSs('xs_pulse_presets_v1',presets);activePreset=n;LSs('xs_pulse_active_v1',n);paintPresets();toast('Saved preset “'+esc(n)+'”')};
$('#pSeg').onclick=e=>{const b=e.target.closest('button');if(!b)return;P.seg=b.dataset.c;paintSeg()};
function paintSeg(){$$('#pSeg button').forEach(b=>b.classList.toggle('on',b.dataset.c===P.seg));$$('.pcol').forEach(c=>c.classList.toggle('on',c.dataset.c===P.seg))}
$('#pSrcBtn').onclick=()=>{const b=$('#pSrcBox');b.classList.toggle('hidden');paintSrc()};
function paintSrc(){const s=P.src;if(!s)return;const nm={gecko:'GeckoTerminal (new pools, launchpad pool lists, curve progress)',dexscreener:'DexScreener (price, liquidity, volume, buys/sells, socials)',jupiter:'Jupiter (holders, top-10 %, dev %)',rpc:'Solana RPC (bonding curve %, snipers)',rugcheck:'RugCheck (bundle check, via the scanner)'};
  $('#pSrcBox').innerHTML=Object.entries(nm).map(([k,t])=>{const x=s[k]||{};const st=x.cooling_s>0?`<b class="dn">rate-limited, retry in ${esc(x.cooling_s)}s</b>`:x.last_ok_s!=null?`<b class="up">ok</b> · last ${esc(x.last_ok_s)}s ago`:x.errors?`<b class="dn">${esc(x.last_error||'error')}</b>`:'<span class="muted">not used yet</span>';
    return `<div><span>${t}</span><span>${st}</span></div>`}).join('')+`<p class="muted">Free public APIs rate-limit shared servers, so a source can pause for a while; its fields then show — until it is back.</p>`}

const chipCls=(v,a,b)=>v==null?'na':v>=b?'red':v>=a?'amb':'grn';
function pulseQBuyOn(){try{return localStorage.getItem('xs_pulse_qbuy_v1')!=='0'}catch(e){return true}}
function pulseQBuyAmt(col){
  if(col){const el=document.querySelector('.pcol[data-c="'+col+'"] [data-colamt]');if(el&&+el.value>0)return +el.value}
  const el=document.getElementById('pqAmt');if(el&&el.value!==''&&+el.value>0)return +el.value;
  try{const v=+localStorage.getItem('xs_pulse_qbuy_amt_v1');if(v>0)return v}catch(e){}
  return 0.1}

function bustPulseRows(){if(P&&P.els)P.els.forEach(el=>{if(el)el._v=null})}
function paintQBuy(){
  const on=pulseQBuyOn();
  const btn=document.getElementById('pqBuyBtn'),wrap=document.getElementById('pqAmtWrap'),inp=document.getElementById('pqAmt');
  if(btn){btn.classList.toggle('on',on);btn.setAttribute('aria-pressed',on?'true':'false')}
  if(wrap)wrap.classList.toggle('hidden',!on);
  if(inp&&!inp.dataset.bound){inp.dataset.bound='1';inp.value=String(pulseQBuyAmt());
    inp.addEventListener('change',()=>{const v=+inp.value||0.1;try{localStorage.setItem('xs_pulse_qbuy_amt_v1',String(v))}catch(e){};bustPulseRows();if(typeof renderAll==='function')renderAll()})}
}
function rowHTML(r,col){
  // ui29: terminal row. Ticker is the hero; risk chips only when a value exists; Quick Buy is hover / opt-in; one dash for a missing value.
  const cv=r.cv,mcc=r.d==='pumpswap'||col==='migrated',t10=r.t10!=null?r.t10:r.t10x;
  const b1=r.b1,s1=r.s1,tot=(b1||0)+(s1||0),bp=tot?Math.round((b1||0)/tot*100):null;
  const lvl=(v,a,b)=>v>=b?'bad':v>=a?'warn':'ok';
  const chips=[];
  if(t10!=null)chips.push(`<span class="rchip ${lvl(t10,20,35)}" title="Top 10 holders share (excluding the pool)">Top10 ${esc(pTxt(t10,0))}</span>`);
  if(r.dv!=null)chips.push(`<span class="rchip ${lvl(r.dv,3,10)}" title="Dev wallet holding">Dev ${esc(pTxt(r.dv,1))}</span>`);
  if(r.sn!=null)chips.push(`<span class="rchip ${lvl(r.sn,5,15)}" title="Supply bought in the first blocks after launch">Sniper ${esc(pTxt(r.sn,r.sn<10?1:0))}</span>`);
  if(r.bd==='flagged'||r.ebl)chips.push(`<span class="rchip bad" title="Bundle: RugCheck insider clusters or ${esc(r.ebm||4)}+ txs in one block">Bundle${r.ebl&&r.bd!=='flagged'?' '+esc(r.ebm||4)+'+':''}</span>`);
  else if(r.bd==='elevated')chips.push('<span class="rchip warn" title="Bundle risk elevated (RugCheck)">Bundle risk</span>');
  else if(r.bd==='ok')chips.push('<span class="rchip ok" title="No bundle found by RugCheck">No bundle</span>');
  const soc=[r.tw?ext(r.tw,'𝕏','soc'):'',r.tg?ext(r.tg,'TG','soc'):'',r.web?ext(r.web,'Web','soc'):''].join('');
  const curve=!mcc?`<i class="cvline" title="${cv!=null?(r.cvs==='chain'?'Bonding curve progress, read from the chain':r.cvs==='gecko'?'Launchpad curve progress reported by GeckoTerminal':'Estimated from market cap')+' · '+Math.round(Math.min(100,cv))+'%':'Curve progress unavailable'}"><i style="width:${cv!=null?Math.min(100,cv):0}%" class="${cv!=null&&cv>=70?'hot':''}"></i></i>`:'';
  const txt=(b1==null&&s1==null)?'<span class="na">—</span>':`<i class="up">${esc(b1??0)}</i><span class="sl">/</span><i class="dn">${esc(s1??0)}</i>`;
  return `<div class="pimg ${ringCls(r,col)}">${tokImgDirect(r)}<button class="star" data-star="${esc(r.m)}" aria-label="Watch"></button></div>
    <div class="pmain">
     <div class="ptop"><b class="psym">$${esc(String(symOf(r)).replace(/^\$+/,''))}</b><span class="pname">${esc(r.n||'')}</span><button class="cpy mini" data-cp="${esc(r.m)}" title="Copy CA ${esc(shortMint(r.m))}" aria-label="Copy contract address">${ICO.copy}</button><span class="qlinks"><a href="${esc(jupLink(r.m))}" target="_blank" rel="noopener noreferrer" title="Opens Jupiter. xScanner never trades for you." data-noopen>Jup</a><a href="${esc(axLink(r))}" target="_blank" rel="noopener noreferrer" data-noopen>Ax</a><a href="${esc(phLink(r))}" target="_blank" rel="noopener noreferrer" data-noopen>Ph</a></span></div>
     <div class="psub"><span class="page" data-cr="${esc(r.cr||'')}" data-created-at="${esc(r.cr||'')}" data-mg="${esc(r.mg||'')}" data-col="${col}">${ageS(r.cr?now()-r.cr:null)}</span>${r.pc5!=null?`<span class="p5" title="5 minute change">${pc1(r.pc5)}</span>`:''}${r.h!=null?`<span class="pholds" title="Holders">${esc(r.h.toLocaleString())} holders</span>`:''}${soc?`<span class="psoc">${soc}</span>`:''}${r.lpn?`<span class="lptag" style="--h:${lpHue(r.lpi||'other')}" title="Launchpad: ${esc(r.lpn)}"><i class="lpdot"></i>${esc(lpShort(r))}</span>`:''}</div>
     ${window.XSN?`<div class="pnarr">${XSN.slot(r.m)}</div>`:''}
     ${chips.length?`<div class="pchips">${chips.join('')}</div>`:''}
    </div>
    <div class="pmets"><b class="mcv ${mcTier(r.mc)}" title="Market cap"><span class="ml">MC</span>${usd(r.mc)}</b><span class="pvl"><span class="ml">V</span>${usd(r.v1)} <span class="ml">L</span>${usd(r.lq)}</span><span class="p1h" title="1 hour change">${r.pc1!=null?pc1(r.pc1):'<span class="na">—</span>'}</span><span class="ptx" title="Buys / sells in the last hour"><span class="ml">TX</span>${txt}</span>${bp!=null?`<i class="txbar" title="Buy share of 1h txs: ${bp}%"><i style="width:${bp}%"></i></i>`:''}${pulseQBuyOn()?`<button type="button" class="pqbuy" data-qbuy="${esc(r.m)}" data-sym="${esc(symOf(r))}" data-px="${esc(r.px||'')}" data-col="${col}" data-noopen title="Paper buy ${pulseQBuyAmt(col)} SOL (simulation only)">⚡ Buy ${pulseQBuyAmt(col)}</button>`:''}</div>
  ${curve}`
}
function rowEl(r,col){let el=P.els.get(r.m);
  if(!el){el=document.createElement('article');el.className='prow';el.dataset.m=r.m;el.tabIndex=0;el.setAttribute('role','link');el.setAttribute('aria-label','Open '+symOf(r));P.els.set(r.m,el);if(!P.first)el.classList.add('pin')}
  if(el._v!==r.v||el._col!==col||el._qb!==pulseQBuyOn()||el._qba!==pulseQBuyAmt()){const prevMc=el._mc;el.innerHTML=rowHTML(r,col);el._v=r.v;el._col=col;el._qb=pulseQBuyOn();el._qba=pulseQBuyAmt();
    if(prevMc!=null&&r.mc!=null&&prevMc!==r.mc){el.classList.remove('fl-up','fl-dn');void el.offsetWidth;el.classList.add(r.mc>prevMc?'fl-up':'fl-dn')}
    el._mc=r.mc}
  return el}
function renderCol(c){
  const list=$(`.pcol[data-c="${c}"] .plist`);const ids=P.cols[c]||[];const vis=[];
  for(const m of ids){const r=P.rows.get(m);if(r&&passes(r))vis.push(r)}
  if(c==='final'){const fe=!P.warming&&!ids.length;const bd=$('#pBoard'),fn=$('#pFinalNote');if(bd)bd.classList.toggle('final-empty',fe);if(fn)fn.classList.toggle('hidden',!fe)}
  const cnt=$(`.pcol[data-c="${c}"] .pcnt`);cnt.textContent=vis.length===ids.length?ids.length:`${vis.length}/${ids.length}`;
  $(`#pSeg [data-c="${c}"] b`).textContent=vis.length;
  if(P.warming&&!ids.length){list.innerHTML=skelRows(7);return}
  if(list.querySelector('.skel-row'))list.innerHTML='';
  // ws1: mount at most a window of rows per column (grows by 40 as the column scrolls), so a busy feed never bloats the DOM
  const capSt=P.capSt[c]||(P.capSt[c]=window.XSStream?XSStream.capList(list,{cap:40,step:40,onGrow:()=>renderCol(c)}):null);
  const want=(capSt?vis.slice(0,capSt.cap):vis).map(r=>rowEl(r,c));
  // reconcile order without rebuilding every row
  let cur=list.firstElementChild;
  for(const el of want){if(cur===el){cur=cur.nextElementSibling;continue}list.insertBefore(el,cur)}
  while(cur){const nx=cur.nextElementSibling;cur.remove();cur=nx}
  if(capSt)capSt.place(vis.length);
  if(!vis.length){let e=list.querySelector('.pempty');if(!e){e=document.createElement('div');e.className='pempty muted';list.appendChild(e)}
    if(ids.length){const n=filtCount();e.innerHTML='';e.append(`${ids.length} ${ids.length===1?'token is':'tokens are'} hidden by ${n} active ${n===1?'filter':'filters'}. `);const b=document.createElement('button');b.type='button';b.className='linkbtn';b.textContent='Reset filters';b.onclick=()=>setFilters({},'All');e.appendChild(b)}
    else e.textContent=c==='final'?'The live feed has nothing in the final stretch right now.':c==='migrated'?'The live feed has no fresh migrations yet. They appear here as they happen.':'The live feed has no new launches yet…'}
  else list.querySelector('.pempty')?.remove()}
function skelRows(n){return Array.from({length:n},(_,i)=>`<div class="prow skel-row" aria-hidden="true" style="animation-delay:${i*120}ms"><div class="pimg"><div class="skel pimgi"></div></div><div class="pmain"><div class="skel skel-line short"></div><div class="skel skel-line mid"></div></div><div class="pmets"><div class="skel skel-line sk-mc"></div><div class="skel skel-line sk-sm"></div></div></div>`).join('')}
function renderAll(){if(view==='trend'){trendRender();P.first=false;return}for(const c of ['new','final','migrated'])renderCol(c);paintStars();P.first=false}
document.addEventListener('click',e=>{const row=e.target.closest('.prow[data-m]');if(!row)return;
  const cp=e.target.closest('[data-cp]');if(cp){e.stopPropagation();copyCa(cp.dataset.cp,cp);return}
  const qb=e.target.closest('[data-qbuy]');if(qb){e.preventDefault();e.stopPropagation();const amt=pulseQBuyAmt(qb.dataset.col);if(window.paperQuickBuy)window.paperQuickBuy({mint:qb.dataset.qbuy,symbol:qb.dataset.sym,name:'',px:qb.dataset.px?+qb.dataset.px:null,sol:amt});return}
  if(e.target.closest('[data-star],[data-noopen],a,.psoc,.pqbuy'))return;
  openToken(row.dataset.m)});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.classList&&e.target.classList.contains('prow'))openToken(e.target.dataset.m)});
setInterval(()=>{if(view==='trend'&&!document.hidden&&P.okAt){const s=Math.round(Date.now()/1000-P.okAt);$('#tLiveTxt').textContent=P.warming?'warming up…':`live · updated ${s<=1?'just now':s+'s ago'}`;$('#tLiveDot').className=s>20?'stale':'on'}if(view!=='pulse'||document.hidden)return;if(!window.XSStream){const t=now();$$('.page').forEach(el=>{const cr=+el.dataset.cr;if(cr)el.textContent=ageS(t-cr)})}
  if(P.okAt){const s=Math.round(Date.now()/1000-P.okAt);$('#pLiveTxt').textContent=P.warming?'warming up…':pulseWsOn()?pulseLatTxt():`live · updated ${s<=1?'just now':s+'s ago'}`;$('#pLiveDot').className=s>20&&!pulseWsOn()?'stale':'on'}},1000);
function applyPulse(j){
  P.okAt=now();P.src=j.sources;P.warming=!!j.warming;P.sol=j.sol_usd;if(j.sol_usd)paintSol(j.sol_usd);
  for(const r of j.rows||[])P.rows.set(r.m,r);
  if(j.cols){P.cols=j.cols;P.h=j.h}
  P.ver=j.ver;if(j.lps){P.lps=j.lps;try{paintLp()}catch(e){}}
  const missing=Object.values(P.cols).flat().some(m=>!P.rows.has(m));
  if((j.rows&&j.rows.length)||j.cols||P.first)renderAll();
  if(!$('#pSrcBox').classList.contains('hidden'))paintSrc();
  return missing}
const liveMsg=(t,cls)=>{const a=$('#pLiveTxt'),b=$('#tLiveTxt'),d=$('#pLiveDot'),e=$('#tLiveDot');if(a)a.textContent=t;if(b)b.textContent=t;if(d)d.className=cls;if(e)e.className=cls;const dd=$('#dockLiveDot'),dt=$('#dockLiveTxt');if(dd)dd.className=cls;if(dt)dt.textContent=t||'Live'};
async function pulsePoll(){
  if(P.busy||document.hidden||!isP(view))return;P.busy=true;
  try{const j=await api(`/api/pulse?since=${P.ver}&h=${encodeURIComponent(P.h)}`);
    const missing=applyPulse(j);
    if(missing&&P.ver)P.ver=0;
  }catch(e){liveMsg('offline · retrying','stale')}
  finally{P.busy=false}}
// Live board: one server-sent-events stream (/api/pulse/stream) instead of a poll every few seconds.
// Polling stays as the fallback: no EventSource, the server refuses a stream (cap reached), or the stream keeps failing.
let pulseTimer=null,pulseES=null,pulseMiss=0,pulseErr=0,pulseGen=0;
function pulsePollStart(){if(pulseTimer)return;pulsePoll();pulseTimer=setInterval(pulsePoll,P.warming?1500:3000)}
function pulseOpen(){
  if(pulseES||pulseTimer||document.hidden||!isP(view))return;
  // start from what we already hold (one compressed GET first), so the stream only sends changes
  const es=pulseES=new EventSource('/api/pulse/stream?since='+(P.ver||0)+'&h='+encodeURIComponent(P.h||''));
  es.onmessage=ev=>{
    try{
      pulseErr=0;
      const missing=applyPulse(JSON.parse(ev.data));
      if(!missing){pulseMiss=0;return}
      if(++pulseMiss<=2){P.ver=0;pulseStop();pulseConnect()}   // a row we never received: reconnect from a full snapshot
      else{pulseStop();P.ver=0;pulsePollStart()}
    }catch(e){liveMsg('offline · retrying','stale')}
  };
  es.onerror=()=>{
    liveMsg('reconnecting…','stale');
    pulseErr++;
    if(es.readyState===2||pulseErr>=3){pulseStop();P.ver=0;pulsePollStart()}   // refused (503) or unreliable: poll instead
  };
}
// ws1: WebSocket push (/ws/stream) is preferred: board deltas + compact price ticks pushed the moment the server has them,
// buffered in stream.js and applied once per animation frame. SSE and then polling stay as fallbacks.
let pulseWs=false,pulseWsBound=false;
const pulseWsOn=()=>pulseWs&&window.XSStream&&XSStream.state()==='open';
function pulseLatTxt(){const l=XSStream.latency();return 'live · stream'+(l.avg!=null?' '+Math.max(0,Math.round(l.avg))+'ms':'')}
function pulseApplyTicks(map){
  // direct DOM: no innerHTML rebuild for a price-only change; just the MC text, its colour tier and a flash
  for(const [m,px,mc,v1] of map.values()){const r=P.rows.get(m);if(!r)continue;const prev=r.mc;
    if(px!=null)r.px=px;if(mc!=null)r.mc=mc;if(v1!=null)r.v1=v1;
    const el=P.els.get(m);if(!el||!el.isConnected||mc==null)continue;
    const b=el.querySelector('.mcv');if(b){const tn=b.lastChild;const t=usd(mc);if(tn&&tn.nodeType===3){if(tn.nodeValue!==t)tn.nodeValue=t}else XSStream.setText(b,t);b.className='mcv '+mcTier(mc)}
    if(prev!=null&&prev!==mc)XSStream.flash(el,mc>prev);el._mc=mc}
  if(view==='trend'){clearTimeout(P.trT);P.trT=setTimeout(()=>{try{trendRender()}catch(e){}},250)}
  P.okAt=now()}
function pulseWsStart(){
  const X=window.XSStream;if(!X||!X.supported()||P.wsFail>=3)return false;
  if(!pulseWsBound){pulseWsBound=true;
    X.on('pulse',(d,f)=>{if(!pulseWs)return;P.wsFail=0;const missing=applyPulse(d);
      if(missing){if(++pulseMiss<=2){P.ver=0;X.unsubscribe(['pulse']);X.subscribe(['pulse'])}else{pulseStop();P.wsFail=3;pulseConnect()}}else pulseMiss=0});
    X.on('ticks',m=>{if(pulseWs)pulseApplyTicks(m)});
    X.on('state',st=>{if(!pulseWs)return;
      if(st==='open'){liveMsg(pulseLatTxt(),'on');return}
      if(st==='reconnecting'){liveMsg('reconnecting…','stale');if(++P.wsFail>=3&&!P.okAt){pulseStop();pulseConnect()}}
      if(st==='unsupported'){P.wsFail=3;pulseStop();pulseConnect()}});
    X.startAges('.page[data-created-at]',ms=>ms<1000?X.fmtAge(ms):ageS(ms/1000))}
  pulseWs=true;X.subscribe(['pulse']);return true}
function pulseConnect(){
  if(pulseES||pulseTimer||pulseWs||document.hidden||!isP(view))return;
  if(pulseWsStart())return;
  if(!window.EventSource||pulseErr>=3){pulsePollStart();return}
  if(P.ver){pulseOpen();return}
  const g=++pulseGen;pulsePoll().then(()=>{if(g===pulseGen)pulseOpen()},()=>{if(g===pulseGen)pulseOpen()})
}
function pulseStart(){pulseStop();bindQBuy();if(view==='pulse'){paintFilters();paintPresets();paintSeg();paintQBuy();if(P.first)for(const c of ['new','final','migrated'])renderCol(c)}else trendRender();pulseConnect()}
function bindQBuy(){const btn=document.getElementById('pqBuyBtn');if(!btn||btn.dataset.bound)return;btn.dataset.bound='1';
  btn.addEventListener('click',e=>{e.preventDefault();const on=!pulseQBuyOn();try{localStorage.setItem('xs_pulse_qbuy_v1',on?'1':'0')}catch(e){};paintQBuy();bustPulseRows();if(typeof renderAll==='function')renderAll();if(window.toast)window.toast(on?'Quick Buy on — paper simulation only.':'Quick Buy off.');else if(typeof toast==='function')toast(on?'Quick Buy on — paper simulation only.':'Quick Buy off.')})}
function pulseStop(){pulseGen++;clearInterval(pulseTimer);pulseTimer=null;if(pulseES){pulseES.close();pulseES=null}
  if(pulseWs){pulseWs=false;try{XSStream.unsubscribe(['pulse'])}catch(e){}}}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){if(isP(view))pulseStop();return}
  if(isP(view))pulseConnect();
  watchPoll(true);if(view==='wallets')walletsRefresh()});

// ===================================================================== TRENDING (ranked view of the Pulse universe)
const TR={k:LS('xs_trend_k_v1','v1'),dust:LS('xs_trend_dust_v1',true)};
const trVal={v1:r=>r.v1,pc5:r=>r.pc5,pc1:r=>r.pc1,tx:r=>(r.b1==null&&r.s1==null)?null:(r.b1||0)+(r.s1||0),v24:r=>r.v24,mc:r=>r.mc};
function trendRender(){
  const body=$('#trBody');if(!body)return;
  $$('#trSort button').forEach(b=>b.classList.toggle('on',b.dataset.k===TR.k));$('#trDust').checked=!!TR.dust;
  if(P.warming&&!P.rows.size){body.innerHTML=Array.from({length:8},()=>'<tr class="skel-tr"><td colspan="8"><div class="skel" style="height:22px"></div></td></tr>').join('');return}
  const f=trVal[TR.k]||trVal.v1;
  const rows=[...P.rows.values()].filter(r=>r.st&&(!TR.dust||(r.lq||0)>=1000)&&f(r)!=null).sort((a,b)=>f(b)-f(a)).slice(0,50);
  body.innerHTML=rows.length?rows.map((r,i)=>{
    const t10=r.t10!=null?r.t10:r.t10x;
    const lv=(v,a,b)=>v>=b?'bad':v>=a?'warn':'ok';
    const chips=`<div class="tr-info">${t10!=null?`<span class="rchip ${lv(t10,20,35)}" title="Top 10 holders share">Top10 ${esc(pTxt(t10,0))}</span>`:''}${r.dv!=null?`<span class="rchip ${lv(r.dv,3,10)}" title="Dev holding">Dev ${esc(pTxt(r.dv,1))}</span>`:''}${r.h!=null?`<span class="tr-h">${esc(r.h.toLocaleString())} holders</span>`:''}${t10==null&&r.dv==null&&r.h==null?'<span class="na">—</span>':''}</div>`;
    const sk=TR.k==='mc'?usd(r.mc):TR.k==='v24'?usd(r.v24):TR.k==='tx'?esc(String((r.b1||0)+(r.s1||0))):usd(r.v1);
    return `<tr class="trr" data-m="${esc(r.m)}"><td class="mono mut">${i+1}</td>
   <td><span class="tcell">${tokImgDirect(r,'timg')}<span class="tnm"><b>$${esc(String(symOf(r)).replace(/^\$+/,''))}</b><small>${esc(r.n||'')} · ${r.cr?ageS(now()-r.cr):'—'} · <span class="msfx" title="${esc(r.m)}">…${esc(String(r.m).slice(-4))}</span></small></span><button class="cpy mini" data-cp="${esc(r.m)}" title="Copy CA" aria-label="Copy contract address">${ICO.copy}</button></span></td>
   <td class="mono tr-mc">${usd(r.mc)}${r.pc1!=null?`<div class="tr-pc">${pc1(r.pc1)}</div>`:''}<span class="tr-sk" aria-hidden="true">${sk}</span></td>
   <td class="mono">${usd(r.lq)}</td><td class="mono">${usd(r.v1)}</td>
   <td class="mono"><span class="up">${r.b1??'—'}</span>/<span class="dn">${r.s1??'—'}</span></td>
   <td>${chips}</td>
   <td class="tact"><a class="open paper-go tr-paper" href="/token/${esc(r.m)}" data-tok="${esc(r.m)}" title="Open the token page (paper trading, simulation)">Paper</a><button class="star" data-star="${esc(r.m)}" aria-label="Watch"></button></td></tr>`}).join(''):'<tr><td colspan="8" class="muted" style="padding:18px">Nothing matches yet. The board fills in about a minute after the server wakes up.</td></tr>';
  paintStars()}
$('#trSort').onclick=e=>{const b=e.target.closest('button[data-k]');if(!b)return;TR.k=b.dataset.k;LSs('xs_trend_k_v1',TR.k);trendRender()};
$('#trDust').onchange=e=>{TR.dust=e.target.checked;LSs('xs_trend_dust_v1',TR.dust);trendRender()};
document.addEventListener('click',e=>{const row=e.target.closest('tr.trr[data-m]');if(!row)return;
  const cp=e.target.closest('[data-cp]');if(cp){e.stopPropagation();copyCa(cp.dataset.cp,cp);return}
  if(e.target.closest('[data-star],[data-noopen],a'))return;openToken(row.dataset.m)});
$$('#subtabs button').forEach(b=>b.onclick=()=>window.show(b.dataset.v));

// ===================================================================== TOKEN PAGE
const TK={cur:null,mint:null,seq:0,tape:null,tapeTimer:null,detailTimer:null,tab:'trades',lookup:null,seen:new Set()};
const secRow=(ok,label,val,note)=>`<div class="secrow"><span class="si ${ok===true?'ok':ok===false?'bad':'na'}">${ok===true?'✓':ok===false?'✗':'?'}</span><span class="sl">${label}</span><span class="sv">${val??'—'}</span>${note?`<small class="muted">${note}</small>`:''}</div>`;
function tokSkeleton(m,r){
  return `<div class="tk-head"><div class="tk-id">${r?tokImgDirect({...r,m},'tkimg'):'<div class="skel tkimg"></div>'}<div><h2>${r?'$'+esc(symOf(r)):'<span class="skel" style="display:inline-block;width:90px;height:18px"></span>'} <small class="muted">${esc(r?.n||'')}</small></h2><div class="tca"><code>${esc(shortCa(m))}</code><button class="cpy mini" data-cp="${esc(m)}" title="Copy CA" aria-label="Copy contract address">${ICO.copy}</button></div></div></div>
    <div id="tkStats" class="tk-stats">${Array.from({length:7},()=>'<div class="skel" style="height:28px;width:64px"></div>').join('')}</div>
    <div id="tkLinks" class="tk-links"></div><span id="tkCurve"></span></div>
  <div class="tk-grid"><div class="tk-main">
    <div class="tk-chart">${chartBlockHTML()}</div>
    <div class="tk-tabs"><div class="tfs" id="tkTabs" role="tablist"><button data-t="trades" class="on">Trades</button><button data-t="orders">Orders</button><button data-t="positions">Positions</button><button data-t="holders">Holders</button><button data-t="traders">Top traders</button><button data-t="dev">Dev tokens</button><button data-t="security">Security</button></div><div id="tkPane" class="tk-pane"><div class="skel" style="height:140px"></div></div></div>
   </div><aside class="tk-side"><div id="tkMini" class="tk-mini"></div><div class="card nar" id="tkNarr" aria-live="polite"></div><div class="card" id="tkInfo"><h3>Token info</h3><div class="skel" style="height:160px"></div></div><div class="card" id="tkSec"><h3>Security</h3><div class="skel" style="height:160px"></div></div><div class="card" id="tkStory"><h3>Scanner score</h3><div class="skel" style="height:80px"></div></div></aside></div>
  <div class="disc sr-nfa" role="note"><b>Not financial advice.</b> Data is public and can be wrong or late. xScanner is read-only: the buttons above open other sites in a new tab; we never hold keys or place orders.</div>`}
const ma0=a=>!a||!a.known?'—':a.disabled?'<span class="up">Disabled</span>':'<b class="dn">ENABLED</b>'+(a.who?' <code class="addr">'+esc(shortCa(a.who))+'</code>':'');
function stat(l,v,sub){return `<div class="tks"><span>${l}</span><b>${v}</b>${sub?`<small>${sub}</small>`:''}</div>`}
/* axiom-pro: 1h flow mini bar. Server: DexScreener h1 txns, else Jupiter stats1h (bonding-curve tokens), else the Pulse row.
   Between detail refreshes the live trades tape tops it up (only trades newer than the server's numbers can't be told
   apart, so the tape is used only when the server has no 1h numbers at all). */
function tapeFlow1h(){
  const box=window.XS_TAPE,tp=box&&box.j&&TK.cur&&box.mint===TK.cur.mint?box.j:null;
  if(!tp||!Array.isArray(tp.trades)||!tp.trades.length)return null;
  const cut=Date.now()/1000-3600;let b=0,s=0,bv=0,sv=0,n=0;
  for(const t of tp.trades){if(!t||!isFinite(+t.t)||+t.t<cut)continue;n++;if(t.k==='sell'){s++;sv+=(+t.usd||0)}else{b++;bv+=(+t.usd||0)}}
  return n?{b1:b,s1:s,v1:bv+sv,nf1:bv-sv,src:'tape'}:null}
function paintMini(){
  const mini=$('#tkMini');if(!mini||!TK.cur)return;
  let mk={...(TK.cur.market||{})};
  if(mk.b1==null&&mk.s1==null){const tf=tapeFlow1h();if(tf)mk={...mk,...tf,flow_src:'tape'}}
  const b=mk.b1,s=mk.s1,has=b!=null||s!=null;
  const tot=(b||0)+(s||0),bp=tot?Math.round((b||0)/tot*100):null;
  const nf=mk.nf1!=null&&isFinite(+mk.nf1)?+mk.nf1:null;
  const netTxt=nf!=null?(nf>=0?'+':'-')+usd(Math.abs(nf)):has?((b||0)-(s||0)>=0?'+':'')+((b||0)-(s||0)):'—';
  const netUp=nf!=null?nf>=0:(b||0)>=(s||0);
  const srcT={dexscreener:'DexScreener 1h',jupiter:'Jupiter 1h stats',pulse:'Pulse board',tape:'live trades (this session)'}[mk.flow_src]||'';
  mini.innerHTML=`<div><span>1h Vol</span><b>${mk.v1!=null?usd(mk.v1):'—'}</b></div><div><span>Buys</span><b class="up">${b??'—'}</b></div><div><span>Sells</span><b class="dn">${s??'—'}</b></div><div title="${nf!=null?'Net flow: 1h buy volume minus sell volume':'Buys minus sells (1h)'}"><span>Net</span><b class="${has||nf!=null?(netUp?'up':'dn'):''}">${esc(netTxt)}</b></div>${bp!=null?`<i class="txbar" title="${esc(srcT)}"><i style="width:${bp}%"></i></i>`:''}`;
}
if(typeof document!=='undefined')document.addEventListener('xstape',()=>{try{if(TK.cur&&TK.cur.market&&TK.cur.market.b1==null)paintMini()}catch(e){}});
/* axiom-pro: a refresh where one source blinked (429 / timeout) must not flip header numbers to '—' and back. Keep the last
   good value per field for this mint for up to 2 minutes. */
function stickyMarket(d){
  if(!d)return d;if(!d.market||typeof d.market!=='object')d.market={};const m=d.market,box=TK.mkKeep&&TK.mkKeep.mint===d.mint?TK.mkKeep:(TK.mkKeep={mint:d.mint,v:{},t:{}});const now=Date.now();
  for(const k of ['px','mc','lq','v5','v1','v6','v24','b5','s5','b1','s1','b24','s24','pc5','pc1','pc6','pc24','nf1','bv1','sv1','tr1']){
    if(m[k]!=null&&isFinite(+m[k])){box.v[k]=m[k];box.t[k]=now}else if(box.v[k]!=null&&now-box.t[k]<120000)m[k]=box.v[k]}
  /* wn1: a fresh /api/token poll with no px/mc must not blank the live tick price/MCap the chart is holding (new Pulse tokens) */
  try{const q=(window.XS_QUOTE||{})[d.mint];if(q&&q.t&&now/1000-q.t<120){
    if(!(m.px!=null&&isFinite(+m.px)&&+m.px>0)&&+q.px>0)m.px=+q.px;
    if(!(m.mc!=null&&isFinite(+m.mc)&&+m.mc>0)&&+q.mc>0)m.mc=+q.mc}}catch(e){}
  return d}
function tokPaint(d){try{paintSol(d&&d.sol_usd)}catch(e){}
  try{stickyMarket(d)}catch(e){}
  TK.cur=d;
  if(TK.holdersMint!==d.mint){TK.holdersLock=null;TK.holdersMint=d.mint}
  if(d.security&&d.security.holders!=null){
    if(TK.holdersLock==null||TK.holdersLock.source===d.security.holders_source){TK.holdersLock={n:d.security.holders,source:d.security.holders_source||'jupiter'}}
    else d.security.holders=TK.holdersLock.n;
  }else if(TK.holdersLock){d.security=d.security||{};d.security.holders=TK.holdersLock.n}
const mk=d.market||{},sc=d.security||{},cv=d.curve;
  const age=mk.created?ageS(now()-mk.created):'—';
  const sec=sc.top10_pct;
  const cvEl=cv&&cv.progress!=null?`<span class="cvpill ${cv.complete||cv.progress>=100?'done':''}" title="${esc(cv.note||'Bonding curve')}"><i style="width:${Math.min(100,cv.progress)}%"></i><em>${cv.complete?'migrated':cv.progress>=100?'~100%':cv.progress.toFixed(0)+'%'}</em></span>`:'';
  $('#tokBody .tk-head').innerHTML=`<div class="tk-id">${tokImgDirect({m:d.mint,img:d.img,s:d.symbol},'tkimg')}<div><h2>$${esc(d.symbol||'?')} <small class="muted">${esc(d.name||'')}</small> <button class="star" data-star="${esc(d.mint)}"></button></h2>
    <div class="tca"><code title="${esc(d.mint)}">${esc(shortCa(d.mint))}</code><button class="cpy mini" data-cp="${esc(d.mint)}" title="Copy CA" aria-label="Copy contract address">${ICO.copy}</button>${d.socials?.twitter?ext(d.socials.twitter,'𝕏','soc'):''}${d.socials?.telegram?ext(d.socials.telegram,'TG','soc'):''}${d.socials?.website?ext(d.socials.website,'↗','soc'):''}<span class="page">${age}</span><button type="button" class="tk-lnk-tg" aria-label="Open links: Jupiter, Axiom, Photon, DexScreener, Solscan, RugCheck" title="Links">⋯</button></div></div></div>
    ${stat('Market cap','<span id="tkMcVal">'+usd(mk.mc)+'</span>',pc1(mk.pc1))}
    <div id="tkStats" class="tk-stats">${stat('Price','<span id="tkPxVal">'+(function(v){if(v==null||!isFinite(+v))return'—';const t=typeof fmtNum==='function'?fmtNum(v):String(v);return t==='—'?t:'$'+t})(mk.px)+'</span>',pc1(mk.pc5))+stat('Liquidity',usd(mk.lq))+stat('24h Vol',usd(mk.v24))+stat('Holders',sc.holders!=null?(+sc.holders).toLocaleString():'—')+stat('Top 10',pTxt(sec,0))+stat('Dev',pTxt(sc.dev?.balance_pct,1))+stat('Bundle',sc.insiders?((sc.insiders.networks||0)+' net'):'—')}</div>
    <div id="tkLinks" class="tk-links">${(d.links||[]).map(l=>`<a class="open" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join('')}</div>
    <span id="tkCurve">${cvEl}</span>`;
  paintMini();
  // Solscan-style key/value card: copyable addresses + explorer links
  const dv=sc.dev||{};
  const tiles=[{l:'Top 10 H.',v:pTxt(sec,0),c:chipCls(sec,20,35)},{l:'Dev H.',v:pTxt(sc.dev&&sc.dev.balance_pct,1),c:chipCls(sc.dev&&sc.dev.balance_pct,3,10)},{l:'Snipers H.',v:d.early&&d.early.sniper_pct!=null?pTxt(d.early.sniper_pct,1):'—',c:d.early&&d.early.sniper_pct!=null?chipCls(d.early.sniper_pct,5,15):'na'},{l:'Holders',v:sc.holders!=null?(+sc.holders).toLocaleString():'—',c:'na'},{l:'Insider nets',v:sc.insiders?(((sc.insiders.networks||0)===0)?'None':String(sc.insiders.networks)):'—',c:sc.insiders&&sc.insiders.networks?'red':sc.insiders?'grn':'na'}];
  $('#tkInfo').innerHTML=`<h3>Token info</h3><div class="tkinfo-tiles">${tiles.map(t=>`<div class="tile"><b class="${t.c==='red'?'dn':t.c==='grn'?'up':''}">${t.v}</b><span>${t.l}</span></div>`).join('')}</div><div class="kvl">
   ${kvRow('Mint address',addrCell(d.mint),addrBtns(d.mint,'token'))}
   ${d.pool&&d.pool!==d.mint?kvRow(mk.dex==='pumpfun'?'Bonding curve':'Pool',addrCell(d.pool),addrBtns(d.pool,'account')):''}
   ${dv.wallet?kvRow('Dev / creator',addrCell(dv.wallet),addrBtns(dv.wallet,'account')):''}
   ${kvRow('Market',esc((mk.dex||'—')+(mk.quote?' · '+mk.quote:'')))}
   ${kvRow('Created',esc(dateS(mk.created)),mk.created?'<small class="muted">'+ageS(now()-mk.created)+' ago</small>':'')}
   ${mk.migrated_at?kvRow('Migrated',esc(dateS(mk.migrated_at))):''}
   ${kvRow('Token program',sc.token2022==null?'—':sc.token2022?'Token-2022':'SPL Token')}
   ${kvRow('Mint authority',ma0(sc.mint_authority))}${kvRow('Freeze authority',ma0(sc.freeze_authority))}
   ${kvRow('Holders',sc.holders!=null?(+sc.holders).toLocaleString():'—')}
   ${kvRow('Explorers',`<a class="xl" href="https://solscan.io/token/${esc(d.mint)}" target="_blank" rel="noopener noreferrer">Solscan ↗</a> <a class="xl" href="https://explorer.solana.com/address/${esc(d.mint)}" target="_blank" rel="noopener noreferrer">Solana Explorer ↗</a> <a class="xl" href="https://rugcheck.xyz/tokens/${esc(d.mint)}" target="_blank" rel="noopener noreferrer">RugCheck ↗</a>`)}
  </div>`;
  // security
  const ea=d.early,ma=sc.mint_authority||{},fa=sc.freeze_authority||{};
  const bnd=TK.lookup?.bundle;
  const earlyRows=!ea?'<div class="muted" style="padding:6px 0">Checking the first blocks after launch…</div>':ea.status==='ok'?
     secRow(!ea.bundle_flag,'Same-block bundle',ea.bundle_flag?`<b class="dn">${ea.bundle_max_txs_in_block} txs in one block</b>`:ea.bundle_max_txs_in_block+' tx/block max','4 or more txs in one block near launch is treated as bundled')+
     secRow(ea.sniper_pct==null?null:ea.sniper_pct<8,'Snipers',ea.snipers!=null?`${ea.snipers} wallets · ${pTxt(ea.sniper_pct,1)} of supply`:'—','bought within ~1 s of launch (first '+ea.txs_seen+' txs seen'+(ea.partial?', partial':'')+')')+
     secRow(ea.same_block_pct==null?null:ea.same_block_pct<5,'Bought in launch block',`${ea.same_block_buyers} wallets · ${pTxt(ea.same_block_pct,1)}`,'')
     :secRow(null,'Early buyers',ea.status==='too_old'?'not assessed':'unavailable',esc(ea.reason||''));
  $('#tkSec').innerHTML=`<h3>Security</h3>
   ${secRow(ma.known?ma.disabled:null,'Mint authority',ma.known?(ma.disabled?'disabled':'<b class="dn">ENABLED</b>'):'—',ma.source?'via '+ma.source:'')}
   ${secRow(fa.known?fa.disabled:null,'Freeze authority',fa.known?(fa.disabled?'disabled':'<b class="dn">ENABLED</b>'):'—',fa.source?'via '+fa.source:'')}
   ${secRow(sc.lp?.locked_pct!=null?sc.lp.locked_pct>=90:(d.market?.dex==='pumpswap'?true:null),'LP burned / locked',sc.lp?.locked_pct!=null?Math.round(sc.lp.locked_pct)+'%':(d.market?.dex==='pumpfun'?'on curve':'—'),esc(sc.lp?.note||''))}
   ${secRow(sec==null?null:sec<25,'Top-10 holders',pTxt(sec,1),'excluding the pool')}
   ${secRow(sc.dev?.balance_pct==null?null:sc.dev.balance_pct<5,'Dev holding',pTxt(sc.dev?.balance_pct,1),sc.dev?.creator_rugged?'<b class="dn">creator flagged as rugged</b>':'')}
   ${secRow(sc.insiders?(sc.insiders.networks===0&&!sc.insiders.top_holders_flagged):null,'Insiders',sc.insiders?`${esc(sc.insiders.networks)} networks · ${esc(sc.insiders.top_holders_flagged)} top holders flagged`:'—','RugCheck insider graph')}
   ${bnd?secRow(bnd.status==='ok'?true:bnd.status==='unavailable'?null:false,'Our bundle check',esc(bnd.status==='ok'?'passed':bnd.status),esc((bnd.reason||'').slice(0,90))):''}
   ${secRow(sc.token2022?null:true,'Token program',sc.token2022?'Token-2022':'Token','Token-2022 can carry extensions; check fees on RugCheck')}
   <h4>Early buyers</h4>${earlyRows}
   ${(sc.risks||[]).length?`<h4>RugCheck notes</h4>${sc.risks.map(r=>`<span class="pill ${/danger|high/i.test(r.level||'')?'red':'amb'}" title="${esc(r.description||'')}">${esc(r.name)}</span>`).join('')}`:''}
   ${(d.pending||[]).length?`<p class="muted" style="font-size:11px">Still loading: ${esc(d.pending.join(', '))}…</p>`:''}${(d.notes||[]).map(n=>`<p class="muted" style="font-size:11px">${esc(n)}</p>`).join('')}`;
  paintStars();
  try{
    if(typeof resolveSupply==='function'){
      const had=typeof validSupply==='function'&&validSupply(CH.supply);
      resolveSupply({px:mk.px,mc:mk.mc,supply:mk.supply||d.supply});
      if(typeof syncUnitButtons==='function')syncUnitButtons();
      if(CH.unit==='mcap'&&!had&&typeof validSupply==='function'&&validSupply(CH.supply)&&CH.lastBars&&CH.lastBars.length){
        if(typeof pushBars==='function')pushBars(CH.lastBars);
        if(typeof fitChart==='function')fitChart();
      }
    }else if(mk.px&&mk.mc)CH.supply=mk.mc/mk.px
  }catch(e){}
  try{window.paperOnToken&&window.paperOnToken(d)}catch(e){}
  if(TK.tab==='holders'||TK.tab==='dev'||TK.tab==='security')tkPane()}
function tkStoryPaint(){
  const c=TK.lookup;const el=$('#tkStory');if(!el)return;
  if(c==null){el.innerHTML='<h3>Scanner score</h3><div class="skel" style="height:120px"></div><p class="muted" style="font-size:11px">Scoring this token (a live scan can take up to ~20 s)…</p>';return}
  if(c==='err'){el.innerHTML='<h3>Scanner score</h3><p class="muted">The scanner score and story are unavailable right now (the scanner is busy). Market data and security above are unaffected.</p>';return}
  const tier=c.score>=65?'Worth a look':c.score>=50?'Watch':'Skip';
  el.innerHTML=`<h3>Scanner score <span class="score ${tierCls(c.score)}">${c.score}</span> <small class="muted" style="font-size:12px">${esc(c.verdict||tier)}</small></h3><p class="story">${esc(c.story||'No story available yet for this coin.')}</p>${c.reason?`<p class="muted" style="font-size:12px">Scanner notes: ${esc(c.reason)}</p>`:''}${bundleHTML(c).replace(/<h3/g,'<h4').replace(/<\/h3>/g,'</h4>')}${confHTML(c).replace(/<h3/g,'<h4').replace(/<\/h3>/g,'</h4>')}<p style="margin:8px 0 0"><a href="#" id="tkDrawer" class="linkbtn">Full scanner detail (risk radar, X data) →</a></p>`;
  const a=$('#tkDrawer');if(a)a.onclick=e=>{e.preventDefault();openCoin(c.mint,c)}}
function tkPane(){
  const pane=$('#tkPane');if(!pane)return;const d=TK.cur;const t=TK.tab;
  $$('#tkTabs button').forEach(b=>b.classList.toggle('on',b.dataset.t===t));
  if(t==='trades')return tapePaint();
  if(t==='orders')return paintOrders();
  if(t==='positions'){
    const mint=d&&d.mint, snap=window.paperPosition?window.paperPosition(mint):null;
    const pos=snap&&snap.pos, row=snap&&snap.row;
    const qty=pos&&pos.qty!=null?pos.qty:null;
    const qtxt=qty==null?'—':qty>=1e6?(qty/1e6).toFixed(2)+'M':qty>=1e3?(qty/1e3).toFixed(2)+'K':String(qty);
    pane.innerHTML=pos?`<div class="tablewrap"><table class="tkt"><thead><tr><th></th><th>Qty</th><th>Avg entry</th><th>Mark</th><th>uPnL</th></tr></thead><tbody><tr><td><span class="pb-tag">PAPER</span></td><td>${qtxt}</td><td>${pos.avg_px_usd!=null?fmtPx(pos.avg_px_usd):'—'}</td><td>${row&&row.mark_px!=null?fmtPx(row.mark_px):'—'}</td><td class="${(row&&row.upnl_sol||0)>=0?'up':'dn'}">${row&&row.upnl_sol!=null?(row.upnl_sol>=0?'+':'')+Number(row.upnl_sol).toFixed(4)+' SOL':'—'}</td></tr></tbody></table></div><p class="muted" style="font-size:11px">Simulated paper position only. Not financial advice. xScanner does not hold a wallet or place real orders.</p>`
      :`<p class="muted">No paper position in this token. Use the <b>PAPER</b> panel on the right to simulate a buy. xScanner never connects a wallet or sends a transaction. Not financial advice.</p>`;
    return}
  if(t==='holders'){const h=d?.holders;
    pane.innerHTML=h?`<div class="tablewrap"><table class="tkt"><thead><tr><th>#</th><th>Wallet</th><th>% supply</th><th>Tags</th></tr></thead><tbody>${h.rows.map(x=>`<tr><td>${esc(x.rank)}</td><td><a href="https://solscan.io/account/${esc(x.owner)}" target="_blank" rel="noopener noreferrer"><code>${esc(shortCa(x.owner))}</code></a></td><td><div class="hbar"><i style="width:${Math.min(100,x.pct*2)}%"></i><b>${x.pct.toFixed(2)}%</b></div></td><td>${x.pool?'<span class="pill">pool / curve</span>':''}${x.dev?'<span class="pill amb">dev</span>':''}${x.insider?'<span class="pill red">insider</span>':''}</td></tr>`).join('')}</tbody></table></div><p class="muted" style="font-size:11px">Top ${h.rows.length} of ${h.total!=null?(+h.total).toLocaleString():'?'} holders · source: RugCheck (${ageS(h.age_s)} old)</p>`:'<p class="muted">Holders table is loading (RugCheck is rate limited, so it can take a moment)…</p>';return}
  if(t==='traders'){const tr=TK.tape;
    pane.innerHTML=!tr?'<div class="skel" style="height:140px"></div>':!tr.available?`<p class="muted">Top traders unavailable: ${esc(tr.reason||'trades feed busy')}.</p>`:tr.traders.length?`<div class="tablewrap"><table class="tkt"><thead><tr><th>Wallet</th><th>Buys</th><th>Sells</th><th>Bought $</th><th>Sold $</th><th>Net</th></tr></thead><tbody>${tr.traders.map(x=>`<tr><td><a href="https://solscan.io/account/${esc(x.w)}" target="_blank" rel="noopener noreferrer"><code>${esc(shortCa(x.w))}</code></a></td><td class="up">${esc(x.buys)}</td><td class="dn">${esc(x.sells)}</td><td>${usd(x.buy_usd)}</td><td>${usd(x.sell_usd)}</td><td>${pc1x(x.net_usd)}</td></tr>`).join('')}</tbody></table></div><p class="muted" style="font-size:11px">${esc(tr.note)}</p>`:'<p class="muted">No trades yet.</p>';return}
  if(t==='dev')return devPane();
  if(t==='security'){const sec=$('#tkSec');pane.innerHTML=sec?sec.innerHTML:'<p class="muted">Security is loading…</p>';return}
}
const pc1x=v=>v==null?'—':`<span class="${v>=0?'up':'dn'}">${v>=0?'+':'-'}${usd(Math.abs(v))}</span>`;
async function devPane(){
  const pane=$('#tkPane'),d=TK.cur;const w=d?.security?.dev?.wallet;
  if(!w){pane.innerHTML='<p class="muted">Dev wallet not known yet for this token.</p>';return}
  const seq=TK.seq;
  pane.innerHTML=`<p class="muted">Dev wallet <a href="https://solscan.io/account/${esc(w)}" target="_blank" rel="noopener noreferrer"><code>${esc(shortCa(w))}</code></a> · checking its recent launches… <span class="spin"></span></p>`;
  for(let i=0;i<14;i++){
    let j;try{j=await api(`/api/dev/${w}?mint=${d.mint}`)}catch(e){j={status:'error',reason:e.message}}
    if(seq!==TK.seq||TK.tab!=='dev')return;
    if(j.status==='pending'){await sleep(3000);continue}
    if(j.status==='error'){pane.innerHTML=`<p class="muted">Dev history unavailable (${esc(j.reason||'error')}).</p>`;return}
    const ts=j.tokens||[];
    pane.innerHTML=`<div class="kv" style="grid-template-columns:repeat(4,1fr)"><div><span>Other launches seen</span>${esc(j.launched_seen)}</div><div><span>Migrated</span><b class="up">${esc(j.migrated)}</b></div><div><span>Live</span>${esc(j.live)}</div><div><span>Dead</span><b class="dn">${esc(j.dead)}</b></div></div>
     ${j.launched_seen===0&&d.security.dev.launched?`<p class="muted">Jupiter counts ${esc(d.security.dev.launched)} tokens minted by this wallet, but none show up in its latest ${esc(j.txs_checked)} transactions (it is busy trading), so we cannot list them.</p>`:''}${ts.length?`<div class="tablewrap"><table class="tkt"><thead><tr><th>Token</th><th>Launched</th><th>MCap</th><th>How it ended</th></tr></thead><tbody>${ts.map(x=>`<tr><td><a href="/token/${esc(x.mint)}" data-tok="${esc(x.mint)}">$${esc(x.sym||shortCa(x.mint))}</a> <small class="muted">${esc(x.name||'')}</small></td><td>${x.created?ageS(now()-x.created)+' ago':'—'}</td><td>${usd(x.mcap)}</td><td><span class="pill ${x.end==='migrated'?'grn':x.end==='live'?'':'red'}">${esc(x.state)}</span></td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">No other pump.fun launches found in this wallet’s recent transactions.</p>'}
     <p class="muted" style="font-size:11px">${esc(j.note||'')} (${j.txs_checked} txs checked${j.error?'; RPC error: '+esc(j.error):''})</p>`;return}
  pane.innerHTML='<p class="muted">The dev history check is taking long (free RPC is busy). Try again in a minute.</p>'}
function tapeHas(t){return !!(t&&t.trades&&t.trades.length)}
function tapeLivePx(){
  const m=TK.mint||(TK.cur&&TK.cur.mint);
  try{const q=typeof xsQuote==='function'&&m?xsQuote(m):null;if(q&&+q.px>0)return +q.px}catch(e){}
  const p=TK.cur&&TK.cur.market&&+TK.cur.market.px;if(p>0)return p;
  try{if(typeof rawPx==='function'){const x=rawPx();if(x>0)return x}}catch(e){}
  return 0}
function tapeJoinSentences(){
  /* Join footnote sentences so there is exactly one period between them
     (notes already end with '.' and used to produce "PnL.. Not every…"). */
  const parts=[];
  for(let i=0;i<arguments.length;i++){
    let x=String(arguments[i]||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
    x=x.replace(/^[.\s]+/,'').replace(/[.]+$/,'');
    if(x)parts.push(x);
  }
  return parts.length?parts.join('. ')+'.':'';
}
function tapeFootHtml(foot,staleBit,tail){
  const head=tapeJoinSentences(foot||'', tail||'Not every on-chain trade is included.');
  if(!staleBit)return head;
  /* Keep the delayed/historical clause as a mid-sentence bit after the first sentence. */
  const first=(foot||'').replace(/[.]+$/,'').trim();
  const rest=String(tail||'Not every on-chain trade is included.').replace(/^[.\s]+/,'').trim();
  return (first?first:'')+' · <b>'+staleBit+'</b>. '+rest;
}
function tapeNoPoolNote(){
  return {available:false,pending:true,nopool:true,trades:[],reason:'No pool or pair known yet. Still checking.'};
}
function tapeEmptyNote(tr){
  const r=String((tr&&(tr.reason||tr.stale_reason))||'').replace(/\s+/g,' ').replace(/\.+\s*$/,'.').trim();
  const limited=/429|rate-?limit/i.test(r);
  if(limited)return 'The trades feed is rate-limited right now. Still checking in the background.';
  return 'No recent swaps yet. Still checking in the background.';
}
function tapeAccept(j,seq){
  /* fix23/24: a successful row payload always replaces loading/unavailable.
     A late empty or rate-limited response must not wipe newer rows. After ~15s
     with no rows, show an honest empty note and keep retrying. Never invent trades. */
  if(seq!==TK.seq||!j)return false;
  if(tapeHas(j)){j.available=true;TK.tape=j;tapeShare(j);return true}
  if(tapeHas(TK.tape))return false;
  const started=TK.tapeStarted||Date.now();
  if(Date.now()-started>15000){
    j=Object.assign({},j);
    j.pending=false;j.available=false;
    j.reason=tapeEmptyNote(j);
  }
  TK.tape=j;tapeShare(j);return true}
/* chart-pro: the chart reads the same tape (volume on live bars, optional B/S markers); no extra request */
function tapeShare(j){try{window.XS_TAPE={mint:TK.mint,j};document.dispatchEvent(new CustomEvent('xstape'))}catch(e){}}
function tapePaint(){
  const pane=$('#tkPane');if(!pane||TK.tab!=='trades')return;const tr=TK.tape;
  if(!tr){pane.innerHTML='<div class="skel" style="height:160px"></div>';return}
  if(tapeHas(tr)){
    const live=tapeLivePx();
    let rows=tr.trades.slice();
    if(live>0){
      const kept=rows.filter(x=>x.hist||(x.px>0&&live/2<=x.px&&x.px<=live*2));
      if(kept.length)rows=kept;
      else rows=rows.map(x=>Object.assign({},x,{hist:true}));
    }
    const foot=tr.note?esc(tr.note):`Last ${tr.n_seen} trades GeckoTerminal reports for this pool (refreshes every 10 s)`;
    pane.innerHTML=`<div class="tablewrap tape"><table class="tkt"><thead><tr><th>Age</th><th>Side</th><th>USD</th><th>Price</th><th>Wallet</th><th></th></tr></thead><tbody>${rows.slice(0,50).map(x=>{
      const dev=(live>0&&x.px>0)?(x.px/live-1):(x.dev);
      const ratio=(live>0&&x.px>0)?(x.px/live):null;
      const tip=x.hist?'Historical price: the coin has moved since this trade':(Math.abs(dev||0)>0.1?(ratio!=null?('This print is '+ratio.toFixed(3)+'× the live tick ('+((dev>=0)?'+':'')+Math.round(dev*100)+'%)'):('This trade was '+Math.round((dev||0)*100)+'% vs the live price')):'');
      return `<tr class="${TK.seen.has(x.sig)?'':'fresh'} ${x.k==='buy'?'b':'s'}"${tip?' title="'+esc(tip)+'"':''}><td>${ageS(now()-x.t)}</td><td class="${x.k==='buy'?'up':'dn'}">${esc(x.k)}</td><td>${usd(x.usd)}</td><td${x.hist?' class="muted"':''}${tip?' title="'+esc(tip)+'"':''}>${x.px?fmtPx(x.px):'—'}${x.hist?' <small>(historical)</small>':''}</td><td><code>${esc(shortCa(x.w||''))}</code></td><td><a href="https://solscan.io/tx/${esc(x.sig)}" target="_blank" rel="noopener noreferrer" title="Open the transaction">↗</a></td></tr>`;
    }).join('')}</tbody></table></div><p class="muted" style="font-size:11px">${tapeFootHtml(foot,tr.stale?((tr.historical?'historical: ':'delayed: ')+esc(tr.stale_reason||'').trim()):'', 'Not every on-chain trade is included.')}</p>`;
    rows.forEach(x=>TK.seen.add(x.sig));return}
  if(tr.nopool){pane.innerHTML=`<p class="muted">${esc(tr.reason||'No pool or pair known yet. Still checking.')}</p>`;return}
  if(tr.pending||(!tr.available&&(Date.now()-(TK.tapeStarted||Date.now())<15000))){pane.innerHTML='<p class="muted"><b>Loading trades…</b> reading recent swaps from the chain; this fills in within a few seconds.</p>';return}
  pane.innerHTML=`<p class="muted">${esc(tapeEmptyNote(tr))}</p>`}
async function tapePoll(){
  const d=TK.cur;if(!d||document.hidden||view!=='token')return;
  if(!d.pool){
    if(!tapeHas(TK.tape)){TK.tape=tapeNoPoolNote();if(TK.tab==='trades'||TK.tab==='traders')tkPane()}
    return}
  const seq=TK.seq;
  const ac=typeof AbortController==='function'?new AbortController():null;
  const to=setTimeout(()=>{try{ac&&ac.abort()}catch(e){}},5500);
  try{
    const live=tapeLivePx();
    const j=await api(`/api/trades/${d.pool}?token=${encodeURIComponent(d.mint||'')}${live>0?('&px='+live):''}`,ac?{signal:ac.signal,cache:'no-store'}:{cache:'no-store'});
    if(seq!==TK.seq)return;
    tapeAccept(j,seq);
    if(TK.tab==='trades'||TK.tab==='traders')tkPane();
  }catch(e){
    if(seq!==TK.seq)return;
    if(!tapeHas(TK.tape)){
      const hung=e&&(e.name==='AbortError'||/abort/i.test(String(e.message||e)));
      tapeAccept({available:false,pending:true,reason:hung?'Still loading…':'network error'},seq);
      if(TK.tab==='trades'||TK.tab==='traders')tkPane();
    }
  }finally{clearTimeout(to)}
  if(seq===TK.seq&&TK.mint&&(!tapeHas(TK.tape)||(TK.tape&&TK.tape.pending))){
    clearTimeout(TK.tapeRetry);TK.tapeRetry=setTimeout(()=>{if(seq===TK.seq&&TK.mint)tapePoll()},tapeHas(TK.tape)?10000:3000)}
}
document.addEventListener('click',e=>{const lt=e.target.closest('.tk-lnk-tg');if(lt){const h=lt.closest('.tk-head');if(h)h.classList.toggle('links-on');return}
  const b=e.target.closest('#tkTabs button');if(b){TK.tab=b.dataset.t;tkPane();return}
  const a=e.target.closest('a[data-tok]');if(a&&!e.metaKey&&!e.ctrlKey){e.preventDefault();openToken(a.dataset.tok)}});
async function tokLoad(m){
  const seq=TK.seq;
  for(let i=0;i<3&&seq===TK.seq;i++){
    try{const d=await api('/api/token/'+m);if(seq!==TK.seq)return;
      if(d.found===false){
        const lk=(TK.lookup&&typeof TK.lookup==='object')?TK.lookup:await lookupLoad(m);if(seq!==TK.seq)return;
        const st=tokStubFromLookup(m,lk);
        if(st){const first=!TK.cur||TK.cur.mint!==m;TK.cur=st;tokPaint(st);
          if(first||!CH.coin){CH.h=chartH();mountChart({pool:st.pool,mint:m,symbol:st.symbol})}
          if(!TK.tapeTimer){TK.tape=null;TK.tapeStarted=Date.now();tapePoll();clearInterval(TK.tapeTimer);TK.tapeTimer=setInterval(tapePoll,10000)}
          clearTimeout(TK.detailTimer);TK.detailTimer=setTimeout(()=>{if(view==='token'&&seq===TK.seq)tokLoad(m)},6000);return}
        try{window.paperStashInstant&&window.paperStashInstant()}catch(e){}$('#tokBody').innerHTML=`<div class="card"><h3>No market found</h3><p class="muted">${esc((d.notes||[])[0]||'This token has no trading pair yet.')}</p><p><a href="#pulse" onclick="location.hash='pulse';history.pushState({},'','/#pulse');show('pulse');return false">← Back to Pulse</a></p></div>`;return}
      const stub=TK.cur&&TK.cur.stub&&TK.cur.mint===m?TK.cur:null;
      const first=!TK.cur||TK.cur.mint!==m;
      if(d.pending&&d.pending.includes('market')&&!d.market){if(!stub)TK.cur=null;clearTimeout(TK.detailTimer);TK.detailTimer=setTimeout(()=>{if(view==='token'&&seq===TK.seq)tokLoad(m)},1500);return}
      TK.cur=d;tokPaint(d);
      const poolMoved=stub&&d.pool&&d.pool!==stub.pool;
      if(d.pool&&(first||!CH.coin||poolMoved)){CH.h=chartH();mountChart({pool:d.pool,mint:d.mint,symbol:d.symbol})}
      if(d.pool&&(first||poolMoved||!TK.tapeTimer)){TK.tape=null;TK.tapeStarted=Date.now();tapePoll();clearInterval(TK.tapeTimer);TK.tapeTimer=setInterval(tapePoll,10000)}
      else if(!d.pool){
        if(!tapeHas(TK.tape)){TK.tape=tapeNoPoolNote();if(TK.tab==='trades'||TK.tab==='traders')tkPane()}
        /* Keep retrying; mount the tape once a pool arrives. Do not invent a pool. */
      }
      clearTimeout(TK.detailTimer);TK.detailTimer=setTimeout(()=>{if(view==='token'&&seq===TK.seq)tokLoad(m)},(d.pending||[]).length?4000:12000);return}
    catch(e){if(i===2){try{window.paperStashInstant&&window.paperStashInstant()}catch(e2){}$('#tokBody').innerHTML=`<div class="card"><h3>Could not load this token</h3><p class="muted">${esc(e.message)}</p><p><button class="ghost" data-m="${esc(m)}" onclick="openToken(this.dataset.m)">Retry</button></p></div>`;return}await sleep(1500)}}}
async function lookupLoad(m){
  /* ax2: one in-flight lookup per token, soft mode (no 429 noise), Retry-After honoured, at most 4 tries */
  const seq=TK.seq;if(TK.lookupP&&TK.lookupM===m)return TK.lookupP;TK.lookupM=m;
  TK.lookupP=(async()=>{
    for(let i=0;i<4&&seq===TK.seq;i++){
      try{const ac=new AbortController(),to=setTimeout(()=>ac.abort(),20000);let r,j;
        try{r=await fetch('/api/lookup/'+m+'?soft=1',{signal:ac.signal});j=await r.json().catch(()=>({}))}finally{clearTimeout(to)}
        if(seq!==TK.seq)return null;
        if(r.ok&&!j.pending){TK.lookup=j;tkStoryPaint();if(TK.cur)tokPaint(TK.cur);return j}
        if(r.ok&&j.pending){await sleep(Math.min(20000,(+j.retry_s||8)*1000*(i+1)));continue}
        if(r.status===429){await sleep(8000*(i+1));continue}
        TK.lookup='err';tkStoryPaint();return null}
      catch(e){await sleep(3000)}}
    if(seq===TK.seq){TK.lookup='err';tkStoryPaint()}return null})();
  try{return await TK.lookupP}finally{if(TK.lookupM===m)TK.lookupP=null}}
/* ax2: /api/token said "no market", but the lookup scan knows the pool: paint a stub page with a live chart instead of a
   dead end (r/acc); the normal detail poll upgrades it. */
function tokStubFromLookup(m,j){
  if(!j||typeof j!=='object'||!j.pool)return null;
  return {mint:m,found:true,stub:true,fallback:true,name:j.name,symbol:j.symbol,pool:j.pool,pending:['market'],notes:['Showing this token from its last scan while market details load.'],
    market:{px:+j.price_usd||null,mc:+j.mcap||null,lq:+j.liq||null,v24:+j.vol24||null,b1:j.buys1h,s1:j.sells1h,b5:j.buys5,s5:j.sells5,pc5:j.pc5,pc1:j.pc1,pc24:j.pc24,dex:j.dex,flow_src:'lookup'},
    security:{},socials:{},links:[],pairs:[]}}
function leaveToken(){TK.seq++;try{window.XSN&&XSN.leaveToken()}catch(e){}clearInterval(TK.tapeTimer);clearTimeout(TK.tapeRetry);clearTimeout(TK.detailTimer);TK.tapeTimer=null;TK.cur=null;TK.tape=null;TK.tapeStarted=null;TK.lookup=null;TK.seen.clear();try{window.paperLeaveToken&&window.paperLeaveToken()}catch(e){}try{unmountChart()}catch(e){}CH.h=0}
window.openToken=function(m,opts){
  opts=opts||{};if(!B58.test(m||''))return;
  if(view==='token')leaveToken();
  const r=P.rows.get(m);
  if(opts.push!==false)history.pushState({tok:m},'','/token/'+m);else history.replaceState({tok:m},'','/token/'+m);
  document.title=(r?'$'+symOf(r)+' · ':'')+'xScanner token page';
  setView('token');TK.mint=m;TK.seq++;TK.cur=null;TK.tape=null;TK.tapeStarted=Date.now();TK.lookup=null;TK.tab='trades';
  try{window.paperStashInstant&&window.paperStashInstant()}catch(e){}   /* ui31: the in-flow trade panel lives inside #tokBody on phones; park it before the page is rebuilt */
  $('#tokBody').innerHTML=tokSkeleton(m,r);try{window.paperDockInstant&&window.paperDockInstant()}catch(e){}paintStars();
  /* fix20: when the Pulse row already knows the pool, the chart and the trades tape start NOW instead of waiting for
     /api/token (which used to leave the chart empty for ~8 s on a cold load). */
  if(r&&r.p&&B58.test(r.p)){TK.cur={mint:m,pool:r.p,symbol:symOf(r),stub:true};
    try{CH.h=chartH();mountChart({pool:r.p,mint:m,symbol:symOf(r)})}catch(e){}
    tapePoll();clearInterval(TK.tapeTimer);TK.tapeTimer=setInterval(tapePoll,10000)}
  window.scrollTo({top:0});
  tkPane();tokLoad(m);lookupLoad(m);try{window.XSN&&XSN.mountToken(m)}catch(e){}};
// ===================================================================== views / routing
function setView(v){
  const prev=view;if(isP(prev)&&!isP(v))pulseStop();
  if(prev==='token'&&v!=='token')leaveToken();
  view=v;$$('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));
  $$('.view').forEach(s=>{s.classList.toggle('hidden',s.id!=='v-'+v);s.classList.remove('fx-leave','fx-enter-view')});
  document.documentElement.dataset.view=v;show.ready=true;navSync()}
const _show=window.show;
window.show=function(v){
  if(v==='token'&&TK.mint){openToken(TK.mint);return}
  const wasTok=view==='token'||/^\/token\//.test(location.pathname);
  if(wasTok||location.pathname==='/pulse'){if(view==='token')leaveToken();history.replaceState({},'','/#'+v);document.title='xScanner · Solana memecoin scanner'}
  if(v==='pulse'||v==='trend'||v==='watch'||v==='wallets'||v==='book'){const prev=view;if(isP(prev)&&!isP(v))pulseStop();view=v;$$('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));$$('.view').forEach(s=>s.classList.toggle('hidden',s.id!=='v-'+v));document.documentElement.dataset.view=v;location.hash=v;show.ready=true;navSync();enter(v);return}
  if(isP(view))pulseStop();
  document.documentElement.dataset.view=v;
  _show(v);navSync()};
function enter(v){
  if(v==='pulse'||v==='trend')pulseStart();
  if(v==='watch'){W.unseen=0;saveW();renderWatch();watchPoll(true)}
  if(v==='wallets'){wRender();walletsRefresh()}
  if(v==='book'&&window.paperShowBook)window.paperShowBook()}
loaders.pulse=async()=>{};loaders.trend=async()=>{};loaders.watch=async()=>{};loaders.wallets=async()=>{};
addEventListener('popstate',()=>route());
function route(){
  const m=location.pathname.match(/^\/token\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/);
  if(m){openToken(m[1],{push:false});return true}
  const h=(location.hash||'').slice(1);
  const v=(location.pathname==='/pulse'&&!h)?'pulse':h;
  if(view==='token'){leaveToken();document.title='xScanner · Solana memecoin scanner'}
  if(v&&v in loaders){window.show(v);return false}
  window.show('pulse');return false}
addEventListener('hashchange',()=>{const h=(location.hash||'').slice(1);if(h&&h!==view&&h in loaders&&!/^\/token\//.test(location.pathname))window.show(h)});

// ===================================================================== WALLET TRACKER (watch-only)
const WL={list:LS('xs_wallets_v1',[]),data:{},timer:null};
const looksSecret=v=>/\s/.test(v.trim())&&v.trim().split(/\s+/).length>=11||/^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(v.trim())||/^\[?\s*\d+(\s*,\s*\d+){30,}/.test(v.trim());
$('#wAdd').onsubmit=e=>{e.preventDefault();const v=$('#wIn').value.trim(),box=$('#wMsg');
  if(looksSecret(v)){$('#wIn').value='';box.className='searchmsg err';box.innerHTML='<b>That looks like a private key or seed phrase.</b> It was not saved or sent anywhere. Never paste those into any website. Public addresses only.';return}
  if(!B58.test(v)){box.className='searchmsg warn';box.textContent='That is not a valid Solana address (32-44 letters/numbers).';return}
  if(WL.list.some(w=>w.a===v)){box.className='searchmsg warn';box.textContent='Already tracking that wallet.';return}
  if(WL.list.length>=8){box.className='searchmsg warn';box.textContent='Up to 8 wallets (free RPC limits).';return}
  WL.list.push({a:v,l:($('#wLabel').value.trim()||'').slice(0,24)});LSs('xs_wallets_v1',WL.list);$('#wIn').value='';$('#wLabel').value='';box.className='searchmsg hidden';wRender();walletsRefresh()};
function wRender(){
  $('#wList').innerHTML=WL.list.length?WL.list.map(w=>{const d=WL.data[w.a];const ev=d?.events||[];
    const buys=ev.filter(x=>x.side==='buy'),sells=ev.filter(x=>x.side==='sell'),toks=new Set(ev.map(x=>x.mint)).size;
    const solIn=sells.reduce((a,x)=>a+(+x.sol||0),0),solOut=buys.reduce((a,x)=>a+(+x.sol||0),0);
    const st=!d?'checking…':d.status==='pending'&&!d.events?'loading recent swaps…':`last ${d.txs_checked||0} txs`+(d.error?' · RPC partial':'');
    return `<div class="wcard"><div class="wch"><b>${esc(w.l||'Wallet')}</b><button class="linkbtn" data-wdel="${esc(w.a)}">remove</button></div><div class="kvl">
     ${kvRow('Address',addrCell(w.a),addrBtns(w.a,'account'))}
     ${kvRow('Moves',`<span class="up">${buys.length} buys</span> · <span class="dn">${sells.length} sells</span> · ${toks} tokens`,'<small class="muted">'+st+'</small>')}
     ${kvRow('SOL flow',`<span class="dn">−${solOut.toFixed(2)}</span> / <span class="up">+${solIn.toFixed(2)}</span>`,'<small class="muted">in the moves shown</small>')}
     ${kvRow('Explorers',`<a class="xl" href="https://solscan.io/account/${esc(w.a)}" target="_blank" rel="noopener noreferrer">Solscan ↗</a> <a class="xl" href="https://explorer.solana.com/address/${esc(w.a)}" target="_blank" rel="noopener noreferrer">Solana Explorer ↗</a>`)}</div></div>`}).join(''):emptyState('No wallets tracked yet','Paste any public Solana address above to follow what it buys and sells. Example format: 7uyE…pump (a sample, not a real wallet).','<button type="button" class="ghost" data-focus="#wIn">Add a wallet</button>');
  const ev=[];for(const w of WL.list){const d=WL.data[w.a];for(const x of (d?.events||[]))ev.push({...x,wl:w.l||shortCa(w.a)})}
  ev.sort((a,b)=>(b.t||0)-(a.t||0));
  $('#wFeed').innerHTML=ev.length?`<div class="tablewrap"><table class="tkt"><thead><tr><th>When</th><th>Wallet</th><th>Move</th><th>Token</th><th>Amount</th><th>SOL</th></tr></thead><tbody>${ev.slice(0,60).map(x=>`<tr><td>${x.t?ageS(now()-x.t)+' ago':'—'}</td><td>${esc(x.wl)}</td><td class="${x.side==='buy'||x.side==='in'?'up':'dn'}">${x.side==='in'?'received':x.side==='out'?'sent':esc(x.side)}</td><td><a href="/token/${esc(x.mint)}" data-tok="${esc(x.mint)}"><b>$${esc(x.sym||shortCa(x.mint))}</b></a></td><td>${x.tokens>=1000?Math.round(x.tokens).toLocaleString():(+x.tokens).toPrecision(3)}${x.now_usd?` <small class="muted">(${usd(x.now_usd)} now)</small>`:''}</td><td>${x.sol!=null?esc(x.sol):'—'}</td></tr>`).join('')}</tbody></table></div><p class="muted" style="font-size:11px">Swaps are inferred from token-balance changes in each wallet’s latest transactions. Transfers with no SOL leg show as received / sent. Read-only.</p>`:
    `<p class="muted">${WL.list.length?'No token swaps found in the latest transactions yet…':'Activity shows here.'}</p>`}
document.addEventListener('click',e=>{const b=e.target.closest('[data-wdel]');if(!b)return;WL.list=WL.list.filter(w=>w.a!==b.dataset.wdel);LSs('xs_wallets_v1',WL.list);delete WL.data[b.dataset.wdel];wRender()});
async function walletsRefresh(){
  clearTimeout(WL.timer);if(view!=='wallets'||!WL.list.length){$('#wStat').textContent='';return}
  let pend=false;
  for(const w of WL.list){try{const j=await api('/api/wallet/'+w.a);if(j.status==='pending'){pend=true;WL.data[w.a]={...(WL.data[w.a]||{}),...j}}else WL.data[w.a]=j}catch(e){WL.data[w.a]={status:'error',error:e.message,events:WL.data[w.a]?.events}}
    wRender();if(view!=='wallets')return}
  $('#wStat').textContent=pend?'loading…':'updated '+new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Kuala_Lumpur'})+' MYT · refreshes every 45 s';
  WL.timer=setTimeout(walletsRefresh,pend?3500:45000)}

// sync.js writes server data into localStorage then calls this so the in-memory state follows
window.XS_reload=function(){
  W.list=LS('xs_watch_v1',[]);W.cfg=LS('xs_watch_cfg_v1',{pct:20,notify:false});WL.list=LS('xs_wallets_v1',[]);presets=LS('xs_pulse_presets_v1',{});
  paintStars();if(view==='watch'){renderWatch();watchPoll(true)}if(view==='wallets'){wRender();walletsRefresh()}if(view==='pulse')paintPresets()};
window.XS_changed=function(kind){/* local edits already went through LSs(); sync.js hooks localStorage */};
// ===================================================================== boot
paintStars();watchPoll(true);setInterval(()=>watchPoll(false),15000);
(()=>{const isTok=/^\/token\//.test(location.pathname);
  if(isTok){route()}
  else{const h=(window.__h0||location.hash||'#pulse').slice(1);const v=(h in loaders)?h:'pulse';window.show(v);if(view==='pulse'&&v==='pulse'){/* started by show */}}})();
})();


function paintTickers(prices){
  const el=document.getElementById('dockTickers');if(!el||!prices)return;
  // fix20: never paint "BTC — ETH —": the row stays invisible (no layout shift) until real prices arrive,
  // and a coin with no price yet is simply left out.
  if(!['BTC','ETH','SOL','BNB'].some(k=>prices[k]>0))return;
  el.classList.remove('dt-wait');el.removeAttribute('aria-busy');el.style.visibility='';
  el.innerHTML=['BTC','ETH','SOL','BNB'].map(k=>{
    const px=prices[k];if(!(px>0))return '';
    const txt=px>=100?px.toLocaleString('en-US',{maximumFractionDigits:0}):px.toLocaleString('en-US',{maximumFractionDigits:2});
    return `<span class="dtk ${k.toLowerCase()}"><b>${k}</b> $${txt}</span>`;
  }).join('');
  if(prices.SOL&&typeof window.paintSol==='function')window.paintSol(prices.SOL);
}
async function pollTickers(){
  try{
    const j=await (await fetch('/api/tickers',{cache:'no-store'})).json();
    const el=document.getElementById('dockTickers');
    const age=j&&j.t?(Date.now()/1000-j.t):1e9;
    const stale=!!(j&&j.stale)||age>300;   // fix21: hide once the quote is stale or older than 5 min
    const has=j&&j.prices&&['BTC','ETH','SOL','BNB'].some(k=>j.prices[k]>0);
    if(has&&!stale)paintTickers(j.prices);
    else if(el){el.classList.add('dt-wait');el.setAttribute('aria-busy','true')}
  }catch(e){}
}
if(!window._tickerTimer){pollTickers();window._tickerTimer=setInterval(pollTickers,15000);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')pollTickers()})}


function bindColHeads(){
  document.querySelectorAll('.pcol [data-colamt]').forEach(inp=>{
    if(inp.dataset.bound)return;inp.dataset.bound='1';
    inp.addEventListener('change',()=>{const v=+inp.value;if(v>0){try{localStorage.setItem('xs_pulse_qbuy_amt_v1',String(v));localStorage.setItem('xs_col_amt_'+inp.closest('.pcol').dataset.c,String(v))}catch(e){}}bustPulseRows();if(typeof renderAll==='function')renderAll()});
  });
  document.querySelectorAll('.pcol [data-colp]').forEach(btn=>{
    if(btn.dataset.bound)return;btn.dataset.bound='1';
    btn.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();
      const col=btn.closest('.pcol').dataset.c;const inp=btn.closest('.pcol').querySelector('[data-colamt]');
      if(inp){inp.value=btn.dataset.colp;inp.dispatchEvent(new Event('change'))}});
  });
  document.querySelectorAll('.pcol [data-colq]').forEach(inp=>{
    if(inp.dataset.bound)return;inp.dataset.bound='1';
    inp.addEventListener('input',()=>{const q=(inp.value||'').trim().toLowerCase();const col=inp.closest('.pcol');
      col.querySelectorAll('.prow').forEach(row=>{
        const lab=(row.getAttribute('aria-label')||row.textContent||'').toLowerCase();
        row.classList.toggle('col-hide',q&&!lab.includes(q));
      });
    });
  });
}
document.addEventListener('DOMContentLoaded',bindColHeads);

function paintOrders(){
  const pane=document.getElementById('tkPane');if(!pane||(typeof TK!=='undefined'&&TK.tab!=='orders'))return;
  const mint=TK.cur&&TK.cur.mint;
  const ords=(window.PB&&PB.acct&&PB.acct.orders)||[];
  const mine=ords.filter(o=>!mint||o.mint===mint);
  if(!mine.length){pane.innerHTML='<p class="muted">No open paper limit orders for this token. Limits are a simulation only.</p>';return}
  pane.innerHTML='<div class="tablewrap"><table class="tkt"><thead><tr><th>Side</th><th>Trigger</th><th>Size</th><th>Status</th></tr></thead><tbody>'+
    mine.map(o=>`<tr><td class="${o.side==='buy'?'up':'dn'}">${esc(o.side)}</td><td>${esc(o.trigger_px||o.px||'—')}</td><td>${esc(o.sol||o.pct||'—')}</td><td>${esc(o.status||'open')}</td></tr>`).join('')+
    '</tbody></table></div><p class="muted" style="font-size:11px">Paper limit orders only. Nothing is sent on-chain.</p>';
}
