// Live coin chart for the detail view: /api/ohlcv (cached backend proxy) drawn with TradingView
// lightweight-charts; DexScreener embed as a toggle / fallback. Market data only. No Axiom assets.
// fix19: one shared /api/me bootstrap per page load, so parallel first requests do not each mint a different session +
// CSRF token (that race caused a 403 on ~1 in 4 fresh loads before the retry). force=true refreshes it.
if(typeof window!=='undefined'&&!window.xsMe){window.xsMe=function(force){if(force||!window.__xsMeP){window.__xsMeP=fetch('/api/me',{credentials:'same-origin',cache:'no-store',headers:{'Accept':'application/json'}}).then(async r=>({r,d:await r.json().catch(()=>({}))})).catch(()=>({r:{status:0,ok:false},d:{}}))}return window.__xsMeP};
  try{if(!/^\/login/.test(location.pathname))window.xsMe()}catch(e){}}
/* ui31: open on 1m (real candles + volume like Axiom/GMGN). 1s/15s/30s stay one tap away but are never restored as the default,
   because they only hold what this tab saw live and start as a flat line. A saved 1m..1d choice is still remembered. */
const TF_SAVED=(()=>{try{const t=localStorage.getItem('chartTf');return ['1m','5m','15m','1h','4h','1d'].includes(t)?t:null}catch(e){return null}})();
const CH={tf:TF_SAVED||'1m',autoTf:!TF_SAVED,mode:'native',coin:null,chart:null,cs:null,vs:null,ls:null,area:null,ema9:null,ema21:null,timer:null,ro:null,seq:0,lastT:null,fit:true,
  style:(localStorage.getItem('xs_chart_style_v1')||'candles'),unit:'px',tool:'cross',magnet:true,log:false,ema:localStorage.getItem('xs_chart_ema_v2')==='1',tapeMk:localStorage.getItem('xs_chart_tape_v1')==='1',mk:null,tapeRef:null,tapeTf:null,
  drawings:[],lines:[],pending:null,supply:null,clock:null,lastBars:[],lastBarUp:true,seeded:false};
if(!['candles','glow','line'].includes(CH.style))CH.style='candles';
/* chart-pro: EMA ribbons now start off (clean candles); the old always-written xs_chart_ema_v1 flag is retired for xs_chart_ema_v2 */
try{localStorage.removeItem('xs_chart_ema_v1')}catch(e){}
const TFS=['1s','15s','30s','1m','5m','15m','1h','4h','1d'];
/* axiom-pro: race-free, never-hanging chart plumbing.
   - every request has a hard timeout (AbortController); a hung fetch used to stall the live tick loop for good
   - nowS() follows the server clock (/api/tick srv_t), so a phone whose clock is off still buckets live candles right
   - monoBars() guarantees strictly increasing unique times before setData; mergeLiveTail() keeps the live-built tail when a
     (cached / stale) server answer arrives, so a refresh never rolls the chart back to an older minute */
function NARROW(){return typeof innerWidth!=='undefined'&&innerWidth<700}
function fmtVol(v){v=+v;if(!isFinite(v)||v<=0)return'';return '$'+(v>=1000?fmtCompact(v):v>=1?v.toFixed(2):v.toPrecision(2))}
function nowS(){return Date.now()/1000+(CH.skew||0)}
function noteSkew(srv){srv=+srv;if(!(srv>1e9))return;const sk=srv-Date.now()/1000;if(!isFinite(sk))return;
  CH._skRaw=CH._skRaw==null?sk:CH._skRaw*0.7+sk*0.3;CH.skew=Math.abs(CH._skRaw)>1.5?CH._skRaw:0}
function fetchJ(url,ms,signal){
  const ac=typeof AbortController!=='undefined'?new AbortController():null;
  const to=ac?setTimeout(()=>{try{ac.abort()}catch(e){}},ms||8000):null;
  const onAb=()=>{try{ac&&ac.abort()}catch(e){}};
  if(signal&&ac){if(signal.aborted)onAb();else signal.addEventListener('abort',onAb,{once:true})}
  return fetch(url,{signal:ac?ac.signal:undefined,credentials:'same-origin',cache:'no-store',headers:{'Accept':'application/json'}})
    .then(async r=>({r,j:await r.json().catch(()=>({}))}))
    .finally(()=>{if(to)clearTimeout(to);if(signal)try{signal.removeEventListener('abort',onAb)}catch(e){}})}
function monoBars(cd){
  const m=new Map();
  for(const k of cd||[]){if(!k)continue;const t=Math.floor(+k.t);if(!isFinite(t)||t<=0)continue;
    if(![k.o,k.h,k.l,k.c].every(x=>typeof x==='number'&&isFinite(x)))continue;m.set(t,{...k,t})}
  return [...m.values()].sort((a,b)=>a.t-b.t)}
function mergeLiveTail(server,live){
  const sv=monoBars(server);if(!sv.length)return monoBars(live);
  const lv=monoBars(live);if(!lv.length)return sv;
  const lastT=sv[sv.length-1].t,out=sv.slice();
  const same=lv.find(k=>k.t===lastT);
  if(same){const x=out[out.length-1];out[out.length-1]={...x,h:Math.max(x.h,same.h,same.c),l:Math.min(x.l,same.l,same.c),c:same.c,v:Math.max(x.v||0,same.v||0)}}
  for(const k of lv)if(k.t>lastT)out.push(k);
  return out}
/* seconds until the forming candle closes (Axiom/TradingView-style countdown) */
function cdLeft(tf,now){const s=tfSec(tf);if(!(s>1))return null;return s-(Math.floor(now)%s)}
function cdText(left){if(left==null||!isFinite(left)||left<0)return'';const h=Math.floor(left/3600),m=Math.floor(left%3600/60),x=Math.floor(left%60),p=n=>String(n).padStart(2,'0');
  return h?`${h}:${p(m)}:${p(x)}`:`${p(m)}:${p(x)}`}
/* sparse charts: a fixed, readable bar width parked on the right (never 2 giant bars stretched across the pane) */
function sparseRange(n,want,right){want=want||80;right=right==null?6:right;if(!(n>0)||n>=want)return null;const to=n-1+right;return {from:to-want,to}}
/* chart-pro: pro terminal palette: near-black canvas, flat green/red candles, faint grid, muted axis text */
const UP='#00c087', UPW='#00c087', DN='#f6465d', DNW='#f6465d', GRID='rgba(255,255,255,0.035)', BG='#0b0d11', AXIS='#7d8290';
const LC_VER='5.3.0', LC_URL='/static/vendor/lightweight-charts.js?v=5.3.0-chart1';
const tfLabel=t=>t==='1d'?'1D':t;
const MYT='Asia/Kuala_Lumpur';
function tickFmt(t,type){const d=new Date(t*1000),o={timeZone:MYT};
  if(type===0)return d.toLocaleString('en-GB',{...o,year:'numeric'});
  if(type===1)return d.toLocaleString('en-GB',{...o,month:'short'});
  if(type===2)return d.toLocaleString('en-GB',{...o,day:'numeric',month:'short'});
  if(type===4)return d.toLocaleString('en-GB',{...o,hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
  return d.toLocaleString('en-GB',{...o,hour:'2-digit',minute:'2-digit',hour12:false})}
function crossTimeFmt(t){const sub=isSubTf(CH.tf);return new Date(t*1000).toLocaleString('en-GB',{timeZone:MYT,day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:sub?'2-digit':undefined,hour12:false})+' MYT'}
/* v5 API (addSeries + panes) with a v4 fallback, so a cached older library never blanks the chart */
function addS(kind,o,pane){const LC=window.LightweightCharts||{};if(CH.chart.addSeries&&LC[kind+'Series'])return CH.chart.addSeries(LC[kind+'Series'],o,pane||0);return CH.chart['add'+kind+'Series'](o)}
function chSkel(t){return `<div class="ch-skel" aria-hidden="true">${'<i></i>'.repeat(18)}</div><span class="ch-skel-t"><span class="spin"></span> ${esc(t)}</span>`}
const EMA9='#38bdf8', EMA21='#a78bfa';
const SUBS='₀₁₂₃₄₅₆₇₈₉';
const tinyNum=a=>{const z=-Math.floor(Math.log10(a))-1;let sig=Math.round(a*Math.pow(10,z+3));let zz=z;if(sig>=10000){sig=Math.round(sig/10);zz--}
  return zz<=3?a.toFixed(zz+3+1).replace(/0+$/,''):'0.0'+String(zz).split('').map(d=>SUBS[d]).join('')+String(sig).replace(/0+$/,'')};
const fmtNum=v=>{if(v==null||!isFinite(v))return'—';const a=Math.abs(v);if(a===0)return'0';if(a>=1)return v.toLocaleString('en-US',{maximumFractionDigits:a>=1000?2:4});
  if(a>=0.01)return String(parseFloat(v.toPrecision(4)));return (v<0?'-':'')+tinyNum(a)};
function validSupply(s){s=+s;return isFinite(s)&&s>0&&s<1e18}
function resolveSupply(src){
  src=src||{};
  const c=CH.coin||{};
  const candidates=[src.supply,c.supply,CH.supply];
  const px=+src.px||+c.px||+src.price, mc=+src.mc||+c.mc;
  if(validSupply(px)&&validSupply(mc))candidates.unshift(mc/px);
  for(const s of candidates){if(validSupply(s)){CH.supply=+s;return CH.supply}}
  CH.supply=null;return null;
}
function fmtCompact(v){
  if(v==null||!isFinite(+v))return'—';
  const n=+v,a=Math.abs(n),sign=n<0?'-':'';
  for(const[d,s]of[[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']]){
    if(a>=d){let x=a/d,str=x>=100?x.toFixed(0):x>=10?x.toFixed(1):x.toFixed(2);
      str=str.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
      return sign+str+s}
  }
  return sign+fmtNum(a);
}
function fmtPx(v){if(v==null||!isFinite(+v))return'—';if(CH.unit==='mcap')return'$'+fmtCompact(v);const t=fmtNum(v);return t==='—'?t:'$'+t}
function shownPx(live, page){const ok=v=>(v!=null&&isFinite(+v)&&+v>0)?+v:null;const a=ok(live);return a!=null?a:ok(page)}
function xsQuote(mint){const box=window.XS_QUOTE||{};return mint?(box[mint]||null):null}
function xsSetQuote(mint, px, extra){
  extra=extra||{};
  if(!mint||!(+px>0))return null;
  const box=window.XS_QUOTE=window.XS_QUOTE||{};
  const cur=box[mint]||{};
  if(extra.src==='page')cur.page=+px;else cur.live=+px;
  if(extra.mc!=null&&isFinite(+extra.mc))cur.mc=+extra.mc;
  cur.px=shownPx(cur.live, cur.page);cur.t=Date.now()/1000;box[mint]=cur;
  const showing=(CH.coin&&CH.coin.mint===mint)||(typeof TK!=='undefined'&&TK.mint===mint);
  if(showing&&cur.px){CH.lastUsd=cur.px;CH.lastPx=cur.px;
    const pxEl=document.getElementById('tkPxVal');if(pxEl){const t=fmtNum(cur.px);pxEl.textContent=t==='—'?t:'$'+t}
    const liveEl=document.getElementById('chLivePx');if(liveEl)liveEl.textContent=fmtPx(cur.px);
    const mcEl=document.getElementById('tkMcVal');if(mcEl&&cur.mc!=null&&typeof usd==='function')mcEl.textContent=usd(cur.mc)}
  return cur.px}
window.shownPx=shownPx;window.xsQuote=xsQuote;window.xsSetQuote=xsSetQuote;
function fmtAxis(v){if(v==null||!isFinite(+v)||v<0)return'';return CH.unit==='mcap'?fmtAxisMcap(+v):fmtAxisPx(+v)}
/* ui32: MCap axis digits follow the visible span too, so a tight range reads $26.12K / $26.14K, never $26.1K seven times */
function fmtAxisMcap(v){
  const sp=axisSpan();let d=1,s='';
  for(const[k,u]of[[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']])if(v>=k){d=k;s=u;break}
  if(!(sp>0))return '$'+fmtCompact(v);
  const step=sp/6/d;
  let dec=Math.max(0,Math.ceil(-Math.log10(step)));
  const base=(v/d)>=100?0:(v/d)>=10?1:2;
  dec=Math.min(6,Math.max(base,dec));
  return '$'+(v/d).toLocaleString('en-US',{minimumFractionDigits:dec,maximumFractionDigits:dec})+s}
/* chart-pro: axis/crosshair digits follow the visible price span, so a tight range never shows the same label twice
   (0.052561 / 0.052564 instead of 0.05256 x5). Tiny prices keep the subscript-zero form: 0.0₅1234. */
function axisSpan(){
  const now=Date.now();if(CH._spanT&&now-CH._spanT<250)return CH._span;
  let sp=null;try{const r=CH.cs&&CH.cs.priceScale().getVisibleRange&&CH.cs.priceScale().getVisibleRange();if(r&&isFinite(r.from)&&isFinite(r.to))sp=Math.abs(r.to-r.from)}catch(e){}
  CH._span=sp;CH._spanT=now;return sp}
/* axiom-pro: one fixed precision per view, no trailing-zero padding (was 0.0₄16000000 / 1.05000000). >=1: 2-4 decimals
   (more only when the visible span needs them); <1: 3-5 significant figures, subscript-zero form from 4 leading zeros. */
function fmtAxisPx(v){
  const sp=axisSpan();if(!(v>0))return fmtNum(v);
  const need=sp>0?Math.ceil(-Math.log10(sp/6)):2;
  if(v>=1){const d=Math.min(6,Math.max(2,need));return v.toLocaleString('en-US',{minimumFractionDigits:Math.min(d,4)>2?2:2,maximumFractionDigits:d})}
  const z=-Math.floor(Math.log10(v))-1;
  const sig=Math.max(3,Math.min(5,need-z));
  let digits=String(Math.round(v*Math.pow(10,z+sig)));
  if(digits.length>sig){digits=digits.slice(0,sig)}
  digits=digits.replace(/0+$/,'')||'0';
  if(z>=4)return '0.0'+String(z).split('').map(x=>SUBS[x]).join('')+digits;
  return '0.'+'0'.repeat(z)+digits}
function rawPx(){return (CH.lastUsd!=null&&isFinite(+CH.lastUsd))?+CH.lastUsd:((CH.lastPx!=null&&CH.unit!=='mcap')?+CH.lastPx:null)}
function fmtLive(){const raw=rawPx();if(raw==null)return'—';return fmtPx(scalePx(raw))}
const ico=d=>`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const RAIL=[
  ['cross','Crosshair',ico('<path d="M12 2v20M2 12h20"/><circle cx="12" cy="12" r="2"/>')],
  ['trend','Trend line',ico('<path d="M4 18L20 6"/><circle cx="4" cy="18" r="1.4"/><circle cx="20" cy="6" r="1.4"/>')],
  ['fib','Retracement',ico('<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>')],
  ['ruler','Measure',ico('<path d="M3 21L21 3"/><path d="M7 21h.01M11 17h.01M15 13h.01M19 9h.01"/>')],
  ['zoom','Fit',ico('<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M21 16v5h-5"/>')],
  ['magnet','Magnet',ico('<path d="M7 13v-3a5 5 0 0 1 10 0v3M7 13v5h3v-5M14 13v5h3v-5"/>')],
  ['log','Log scale',ico('<path d="M4 20c4-12 8-12 16-16"/><path d="M4 20h16"/>')],
  ['trash','Clear drawings',ico('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>')]
];
function chartBlockHTML(){
  if(CH.autoTf){CH.tf='1m';CH.autoTried=false}   /* ui31: a fresh token page starts on 1m again until the user picks a timeframe */
  return `<div class="chartcard">
    <div class="chhead ax">
      <div class="ax-row">
        <div class="tfs" data-role="tf">${TFS.map(t=>`<button data-tf="${t}" class="${t===CH.tf?'on':''}">${tfLabel(t)}</button>`).join('')}</div>
        <span class="chdiv"></span>
        <div class="tfs" data-role="unit"><button data-unit="px" class="on">Price</button><button data-unit="mcap">MCap</button></div>
        <span class="chdiv ax-dsk"></span>
        <div class="tfs ax-dsk" data-role="style"><button data-style="candles" class="${CH.style==='candles'?'on':''}">Candles</button><button data-style="line" class="${CH.style==='line'?'on':''}">Line</button></div>
        <div class="tfs ax-dsk" data-role="ema"><button type="button" data-ema="1" class="${CH.ema?'on':''}" title="Toggle EMA 9 and EMA 21 ribbons">EMA</button></div>
        <div class="tfs ax-dsk" data-role="tape"><button type="button" data-tape="1" class="${CH.tapeMk?'on':''}" title="Show bigger buys and sells from the live trades tape on the candles">Trades</button></div>
        <span id="chLimited" class="ch-limited hidden">Limited history</span>
      </div>
      <div class="ax-end">
        <button type="button" id="itToggle" class="ch-instant ax-dsk" aria-pressed="false" title="Optional Instant Paper Trade card. Simulation only.">⚡ Instant</button>
        <button type="button" class="ax-more" id="chMore" aria-haspopup="true" aria-expanded="false" aria-label="More chart options" title="More chart options">⋯</button>
      </div>
    </div>
    <div class="ax-menu hidden" id="chMenu" role="menu" aria-label="Chart options">
      <div class="ax-sec"><span>Chart type</span><div class="tfs" data-role="style"><button data-style="candles" class="${CH.style==='candles'?'on':''}">Candles</button><button data-style="line" class="${CH.style==='line'?'on':''}">Line</button><button data-style="glow" class="${CH.style==='glow'?'on':''}">Glow</button></div></div>
      <div class="ax-sec"><span>Overlays</span><div class="tfs"><button type="button" data-ema="1" class="${CH.ema?'on':''}">EMA 9/21</button><button type="button" data-tape="1" class="${CH.tapeMk?'on':''}">Trade markers</button></div></div>
      <div class="ax-sec"><span>Range</span><div class="tfs ch-range">${[['1h',3600],['6h',21600],['1d',86400],['5d',432000],['All',0]].map(([l,s])=>`<button type="button" data-range="${s}">${l}</button>`).join('')}</div></div>
      <div class="ax-sec"><span>Scale</span><div class="tfs"><button type="button" data-log class="ch-tog">Log</button><button type="button" data-auto class="ch-tog">Auto fit</button></div></div>
      <div class="ax-sec"><span>View</span><div class="tfs"><button type="button" id="chToolsTg" aria-pressed="false">✎ Drawing tools</button><button type="button" data-full="1">⛶ Fullscreen</button></div></div>
      <div class="ax-sec"><span>Source</span><div class="tfs"><button data-mode="native" class="on">xScanner chart</button><button data-mode="dex">DexScreener</button></div></div>
    </div>
    <div class="chbody">
      <aside class="ch-rail" id="chRail" aria-label="Chart tools">${RAIL.map(([id,t,s])=>`<button type="button" data-tool="${id}" title="${t}" class="${id==='cross'?'on':''}">${s}</button>`).join('')}</aside>
      <div id="chWrap" class="chwrap">
        <div id="chLegend" class="ch-legend ch-hud"><b id="chLegTitle">—</b> <span id="chLegOHLC"></span>
          <b id="chPrice" hidden>—</b><span id="chChg" hidden></span><small id="chUpd" hidden></small></div>
        <div id="chLive" class="ch-live hidden" aria-hidden="true"><i class="ch-live-dot"></i><span id="chLivePx">—</span></div>
        <div id="chCd" class="ch-cd hidden" aria-hidden="true" title="Time until this candle closes"></div>
        <div id="chNative" class="chnative"></div>
        <div id="chMsg" class="chmsg hidden"></div>
        <div id="chDex" class="chdex off"></div>
      </div>
    </div>
    <div class="chfoot muted">
      <span id="chSrc">Candles · live</span>
      <span id="chLim" class="chlim hidden" title="">Limited history</span>
      <span id="chClock" hidden></span>
      <a class="ch-credit" href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noopener noreferrer" title="Charting library: TradingView Lightweight Charts (Apache-2.0)">Charts by TradingView</a>
    </div>
  </div>`;
}
function saneCandles(cs){
  let a=(cs||[]).filter(k=>k&&[k.o,k.h,k.l,k.c].every(x=>typeof x==='number'&&isFinite(x)&&x>0));
  const med=xs=>{const s=[...xs].sort((p,q)=>p-q),n=s.length;return n?(n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2):null};
  if(a.length>=5)a=a.filter((k,i)=>{const nb=[];for(let j=Math.max(0,i-3);j<Math.min(a.length,i+4);j++)if(j!==i)nb.push(a[j].c);const m=med(nb);
    if(m&&(Math.min(k.o,k.c)>m*10||Math.max(k.o,k.c)<m/10))return false;if(m&&k.h>m*10)k.h=Math.max(k.o,k.c);if(m&&k.l<m/10)k.l=Math.min(k.o,k.c);return true});
  return a.map(k=>({...k,h:Math.max(k.h,k.o,k.c,k.l),l:Math.min(k.l,k.o,k.c,k.h)}));
}
function chMsg(t){const m=document.getElementById('chMsg');if(!m)return;if(!t){m.classList.add('hidden');return}m.classList.remove('hidden');m.innerHTML=t}
function setMode(mode){
  CH.mode=mode;document.querySelectorAll('.chartcard [data-mode]').forEach(b=>b.classList.toggle('on',b.dataset.mode===mode));
  const dex=document.getElementById('chDex'),nat=document.getElementById('chNative');if(!dex)return;
  if(mode==='dex'){nat.classList.add('off');nat.classList.remove('hidden');chMsg('');dex.classList.remove('off','hidden');
    if(!dex.firstChild&&CH.coin?.pool)dex.innerHTML=`<iframe src="https://dexscreener.com/solana/${encodeURIComponent(CH.coin.pool)}?embed=1&theme=dark&info=0&trades=0" loading="lazy" allow="clipboard-write"></iframe>`;
  }else{dex.classList.add('off');dex.classList.remove('hidden');nat.classList.remove('off','hidden');load(true)}
}
let _lcLoad=null;
function loadScript(src){return new Promise(res=>{const s=document.createElement('script');s.src=src;s.onload=()=>res(!!window.LightweightCharts);s.onerror=()=>res(false);document.head.appendChild(s)})}
function ensureCharts(){
  if(window.LightweightCharts) return Promise.resolve(true);
  if(_lcLoad) return _lcLoad;
  _lcLoad=loadScript(LC_URL).then(ok=>ok?true:loadScript('https://cdn.jsdelivr.net/npm/lightweight-charts@'+LC_VER+'/dist/lightweight-charts.standalone.production.js'));
  return _lcLoad;
}
function scalePx(v){if(v==null||!isFinite(+v))return v;if(CH.unit!=='mcap')return +v;if(!validSupply(CH.supply))return null;return +v*CH.supply}
function fitChart(){
  if(!CH.chart)return;
  const fmt={type:'custom',formatter:fmtAxis,minMove:CH.unit==='mcap'?1:1e-12};
  try{CH.cs&&CH.cs.applyOptions({priceFormat:fmt})}catch(e){}
  try{CH.ls&&CH.ls.applyOptions({priceFormat:fmt})}catch(e){}
  try{CH.area&&CH.area.applyOptions({priceFormat:{type:'custom',formatter:fmtAxis}})}catch(e){}
  try{CH.ema9&&CH.ema9.applyOptions({priceFormat:{type:'custom',formatter:fmtAxis}})}catch(e){}
  try{CH.ema21&&CH.ema21.applyOptions({priceFormat:{type:'custom',formatter:fmtAxis}})}catch(e){}
  try{CH.cs&&CH.cs.priceScale().applyOptions({autoScale:true})}catch(e){}
  try{CH.chart.priceScale('right').applyOptions({autoScale:true})}catch(e){}
  fitTime();
}
function fitTime(){
  if(!CH.chart)return;const ts=CH.chart.timeScale();
  const n=(CH.lastBars||[]).length,narrow=(typeof innerWidth!=='undefined'&&innerWidth<700);
  const r=sparseRange(n,narrow?48:90,narrow?4:6);
  try{if(r){ts.applyOptions({rightOffset:narrow?4:6});ts.setVisibleLogicalRange(r)}else{ts.fitContent();if(n>220)ts.setVisibleLogicalRange({from:n-1-180,to:n-1+8})}}catch(e){try{ts.fitContent()}catch(e2){}}
}
function syncUnitButtons(){
  const ok=!!validSupply(CH.supply);
  document.querySelectorAll('.chartcard [data-unit]').forEach(x=>{
    x.classList.toggle('on',x.dataset.unit===(CH.unit||'px'));
    if(x.dataset.unit==='mcap'){
      x.disabled=!ok&&CH.unit!=='mcap';
      x.title=ok?'Market cap':'Market cap unavailable — no supply or price × market cap yet';
      x.classList.toggle('off',!ok);
    }
  });
}
function setUnit(unit,opts){
  opts=opts||{};const fit=opts.fit!==false;
  const want=unit==='mcap'?'mcap':'px';
  if(want==='mcap'&&!validSupply(CH.supply)&&!resolveSupply(CH.coin||{})){
    CH.unit='px';
    try{localStorage.setItem('xs_chart_unit_v1','px')}catch(e){}
    syncUnitButtons();
    return false;
  }
  CH.unit=want;
  try{localStorage.setItem('xs_chart_unit_v1',want)}catch(e){}
  syncUnitButtons();
  if(CH.lastBars&&CH.lastBars.length)pushBars(CH.lastBars);
  if(fit)fitChart();
  syncLivePrice();
  try{document.dispatchEvent(new CustomEvent('xschart',{detail:{mint:(CH.coin||{}).mint,last:rawPx(),candles:CH.lastBars,unit:CH.unit}}))}catch(e){}
  return true;
}
function barOf(k){return {time:k.t,open:scalePx(k.o),high:scalePx(k.h),low:scalePx(k.l),close:scalePx(k.c)}}
function windowChg(){
  if(!CH.lastBars||!CH.lastBars.length)return null;
  let from=CH.lastBars[0].o, to=CH.lastBars[CH.lastBars.length-1].c;
  try{
    const r=CH.chart&&CH.chart.timeScale().getVisibleLogicalRange();
    if(r&&isFinite(r.from)){
      const i=Math.max(0,Math.min(CH.lastBars.length-1,Math.floor(r.from)));
      if(CH.lastBars[i]&&isFinite(CH.lastBars[i].o))from=CH.lastBars[i].o;
    }
  }catch(e){}
  if(!from||!isFinite(from))return null;
  return ((to-from)/from)*100;
}
function paintLegend(bar,chg,vol){
  const el=document.getElementById('chLegOHLC'),title=document.getElementById('chLegTitle');
  const sym=(CH.coin&&CH.coin.symbol)||'TOKEN';
  if(title)title.textContent=`$${sym} · ${tfLabel(CH.tf)} · ${CH.unit==='mcap'?'MCap':'Price'} USD`;
  if(!el)return;
  if(!bar){el.textContent='';return}
  if(vol==null){const k=(CH.lastBars||[]).find(x=>x.t===bar.time);vol=k?k.v:null}
  if(chg==null&&bar.open)chg=((bar.close-bar.open)/bar.open)*100;
  const cls=bar.close>=bar.open?'up':'dn';
  const f=v=>esc(CH.unit==='mcap'?('$'+fmtCompact(v)):fmtNum(v));
  const pc=chg==null||!isFinite(chg)?'':`<span class="${cls}">${esc((chg>=0?'+':'')+chg.toFixed(2)+'%')}</span>`;
  const vv=vol!=null&&isFinite(+vol)&&+vol>0?`<span class="lg-k">Vol</span> <span class="${cls}">${esc(fmtVol(vol))}</span>`:'';
  const ema=CH.ema?`<span class="ch-ema"><span class="e9">EMA9</span><span class="e21">EMA21</span></span>`:'';
  el.innerHTML=`<span class="ch-ohlc"><span class="lg-ohl"><span class="lg-k">O</span> <span class="${cls}">${f(bar.open)}</span> <span class="lg-k">H</span> <span class="${cls}">${f(bar.high)}</span> <span class="lg-k">L</span> <span class="${cls}">${f(bar.low)}</span> </span><span class="lg-k">C</span> <span class="${cls}">${f(bar.close)}</span> ${pc} ${vv}</span>${ema}`;
}
function clearDrawings(){
  (CH.drawings||[]).forEach(s=>{try{CH.chart.removeSeries(s)}catch(e){}});
  (CH.lines||[]).forEach(l=>{try{CH.cs.removePriceLine(l)}catch(e){}});
  CH.drawings=[];CH.lines=[];CH.pending=null;
}
function volColor(up){return up?'rgba(0, 192, 135, 0.5)':'rgba(246, 70, 93, 0.5)'}
function ribbonColors(){
  const up=CH.lastBarUp!==false, glow=CH.style==='glow', line=CH.style==='line';
  if(line)return{line:up?UP:DN,top:up?'rgba(0,192,135,0.32)':'rgba(246,70,93,0.32)',bot:up?'rgba(0,192,135,0.00)':'rgba(246,70,93,0.00)',lw:2};
  if(glow)return{line:up?UPW:DNW,top:up?'rgba(0,245,160,0.38)':'rgba(255,59,122,0.36)',bot:up?'rgba(0,245,160,0.02)':'rgba(255,59,122,0.02)',lw:1.75};
  return{line:'rgba(0,0,0,0)',top:'rgba(0,0,0,0)',bot:'rgba(0,0,0,0)',lw:1};   /* chart-pro: plain candles, no tinted ribbon under them */
}
function applyStyle(){
  if(!CH.cs||!CH.ls)return;
  const line=CH.style==='line', glow=CH.style==='glow', up=CH.lastBarUp!==false;
  const pxLine=up?UP:DN;
  CH.cs.applyOptions({
    visible:!line,lastValueVisible:!line,priceLineVisible:!line,
    priceLineColor:pxLine,priceLineWidth:1,priceLineStyle:2,priceLineSource:0,
    upColor:glow?'rgba(0,192,135,0.82)':UP,downColor:glow?'rgba(246,70,93,0.82)':DN,
    borderVisible:true,borderUpColor:UPW,borderDownColor:DNW,wickUpColor:UPW,wickDownColor:DNW
  });
  CH.ls.applyOptions({visible:false,lastValueVisible:false,priceLineVisible:false});
  if(CH.area){
    const r=ribbonColors();
    CH.area.applyOptions({
      visible:true,lineWidth:r.lw,lineColor:r.line,topColor:r.top,bottomColor:r.bot,
      lastValueVisible:line,priceLineVisible:line,priceLineColor:pxLine,priceLineWidth:1,priceLineStyle:2,
      crosshairMarkerVisible:line,crosshairMarkerRadius:line?5:3,
      crosshairMarkerBorderColor:'#090b10',crosshairMarkerBackgroundColor:pxLine
    });
  }
  document.querySelectorAll('.chartcard [data-style]').forEach(b=>b.classList.toggle('on',b.dataset.style===CH.style));
  const wrap=document.querySelector('.chwrap');
  if(wrap){wrap.classList.toggle('ch-glow',glow);wrap.classList.toggle('ch-line',line)}
  try{localStorage.setItem('xs_chart_style_v1',CH.style)}catch(e){}
  applyEma();syncLivePrice();
}
function applyEma(){
  const on=!!CH.ema;
  document.querySelectorAll('.chartcard [data-ema]').forEach(b=>b.classList.toggle('on',on));
  if(CH.ema9)CH.ema9.applyOptions({visible:on});
  if(CH.ema21)CH.ema21.applyOptions({visible:on});
  try{localStorage.setItem('xs_chart_ema_v2',on?'1':'0')}catch(e){}
}
/* fix20: an EMA is only drawn once there are enough bars for it (2x its period), seeded with the simple average of the
   first `period` closes. Starting from bar 1 made the ribbons swoop in from the top-left on a fresh 1s chart. */
function emaPts(cd,period){
  const out=[];period=Math.max(1,period);if(!cd||cd.length<period*2)return out;
  let sum=0,n=0;for(let i=0;i<period;i++){const v=scalePx(cd[i].c);if(isFinite(v)){sum+=v;n++}}
  if(!n)return out;let e=sum/n;const k=2/(period+1);
  for(let i=period;i<cd.length;i++){const v=scalePx(cd[i].c);if(!isFinite(v))continue;e=v*k+e*(1-k);out.push({time:cd[i].t,value:e})}
  return out;
}
/* fix20: on 1s/15s/30s the price scale fits the live bars and ignores outliers (2nd-98th percentile of recent closes,
   always keeping the latest bar in view), so one odd wick or an old seed price can no longer squash the live candles. */
function clipScale(orig){
  const r=orig();
  if(r&&r.priceRange&&r.priceRange.minValue<0)r.priceRange.minValue=0;
  try{
    if(!isSubTf(CH.tf)||!CH.lastBars||CH.lastBars.length<8||!r||!r.priceRange)return r;
    const bars=CH.lastBars.slice(-300),cl=bars.map(k=>scalePx(k.c)).filter(v=>isFinite(v)&&v>0).sort((a,b)=>a-b);
    if(cl.length<8)return r;
    const q=f=>cl[Math.min(cl.length-1,Math.max(0,Math.floor(f*(cl.length-1))))];
    const last=bars[bars.length-1];
    let lo=Math.min(q(0.02),scalePx(last.l)),hi=Math.max(q(0.98),scalePx(last.h));
    const mid=(hi+lo)/2||hi||lo||1,minSpan=Math.abs(mid)*0.004;   /* a flat price still gets a readable +-0.2% window */
    if(!(hi-lo>=minSpan)){lo=mid-minSpan/2;hi=mid+minSpan/2}
    const pad=(hi-lo)*0.08;
    return {priceRange:{minValue:Math.max(0,lo-pad),maxValue:hi+pad},margins:r.margins};
  }catch(e){return r}
}
function syncLivePrice(){
  const el=document.getElementById('chLive');if(!el)return;
  const series=CH.style==='line'?(CH.area||CH.ls):CH.cs;
  const live=scalePx(rawPx());
  if(!series||live==null||!isFinite(live)||!CH.chart){el.classList.add('hidden');return}
  let y=null;try{y=series.priceToCoordinate(live)}catch(e){y=null}
  if(y==null||!isFinite(y)||y<0){el.classList.add('hidden');return}
  el.classList.remove('hidden');
  el.classList.toggle('up',CH.lastBarUp!==false);
  el.classList.toggle('dn',CH.lastBarUp===false);
  el.style.transform='translateY('+y+'px)';
  const px=document.getElementById('chLivePx');if(px)px.textContent=fmtLive();
  el.setAttribute('aria-hidden','false');
}

function applyLog(){
  if(!CH.chart)return;
  try{CH.cs.priceScale().applyOptions({mode:CH.log?1:0})}catch(e){}
  document.querySelectorAll('.chartcard [data-log], #chRail [data-tool="log"]').forEach(b=>b.classList.toggle('on',!!CH.log));
}
function onChartClick(param){
  if(!param||!param.point||!CH.cs)return;
  const price=CH.cs.coordinateToPrice(param.point.y);
  const time=param.time;
  if(price==null||time==null)return;
  if(CH.tool!=='trend'&&CH.tool!=='fib'&&CH.tool!=='ruler')return;
  if(!CH.pending){CH.pending={time,price};return}
  const a=CH.pending,b={time,price};CH.pending=null;
  if(CH.tool==='trend'||CH.tool==='ruler'){
    const ls=addS('Line',{color:'#526fff',lineWidth:CH.tool==='ruler'?1:2,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
    const t0=a.time<=b.time?a:b,t1=a.time<=b.time?b:a;
    ls.setData([{time:t0.time,value:t0.price},{time:t1.time,value:t1.price}]);
    CH.drawings.push(ls);
    if(CH.tool==='ruler'){
      const d=((b.price-a.price)/a.price)*100;
      ls.applyOptions({title:(d>=0?'+':'')+d.toFixed(2)+'%'});
    }
  }else if(CH.tool==='fib'){
    const lo=Math.min(a.price,b.price),hi=Math.max(a.price,b.price),span=hi-lo;
    [0,0.382,0.5,0.618,1].forEach((f,i)=>{
      const pl=CH.cs.createPriceLine({price:lo+span*f,color:i===0||i===4?'#76798b':'#526fff',lineWidth:1,lineStyle:2,axisLabelVisible:true,title:(f*100).toFixed(1)+'%'});
      CH.lines.push(pl);
    });
  }
}
function bindTools(){
  const rail=document.getElementById('chRail');
  if(rail)rail.onclick=e=>{
    const b=e.target.closest('[data-tool]');if(!b)return;
    const t=b.dataset.tool;
    if(t==='zoom'||t==='auto'){fitTime();return}
    if(t==='trash'){clearDrawings();return}
    if(t==='log'){CH.log=!CH.log;applyLog();return}
    if(t==='magnet'){CH.magnet=!CH.magnet;if(CH.chart)CH.chart.applyOptions({crosshair:{mode:CH.magnet?1:0}});b.classList.toggle('on',CH.magnet);return}
    CH.tool=t;CH.pending=null;
    rail.querySelectorAll('[data-tool]').forEach(x=>{if(!['magnet','log'].includes(x.dataset.tool))x.classList.toggle('on',x===b)});
  };
  document.querySelectorAll('.chartcard [data-range]').forEach(b=>b.onclick=()=>{
    if(!CH.chart||!CH.lastT)return;
    const sec=+b.dataset.range;
    if(!sec){fitTime();return}
    CH.chart.timeScale().setVisibleRange({from:CH.lastT-sec,to:CH.lastT+Math.max(60,sec*0.02)});
  });
  document.querySelectorAll('.chartcard [data-log]').forEach(b=>b.onclick=()=>{CH.log=!CH.log;applyLog()});
  /* ax2: one-row Axiom bar: everything secondary lives in the ⋯ menu */
  const more=document.getElementById('chMore'),menu=document.getElementById('chMenu');
  if(more&&menu){
    const close=()=>{menu.classList.add('hidden');more.setAttribute('aria-expanded','false')};
    more.onclick=e=>{e.stopPropagation();const open=menu.classList.contains('hidden');menu.classList.toggle('hidden',!open);more.setAttribute('aria-expanded',open?'true':'false')};
    menu.addEventListener('click',e=>{if(e.target.closest('button')&&!e.target.closest('[data-role="style"],[data-ema],[data-tape]'))setTimeout(close,0)});
    if(!window.__axMenuDoc){window.__axMenuDoc=true;document.addEventListener('click',e=>{const m=document.getElementById('chMenu');if(m&&!m.classList.contains('hidden')&&!e.target.closest('#chMenu,#chMore')){m.classList.add('hidden');const b=document.getElementById('chMore');if(b)b.setAttribute('aria-expanded','false')}});
      document.addEventListener('keydown',e=>{if(e.key==='Escape'){const c=document.querySelector('.chartcard.ch-full');if(c)toggleFull(false)}})}
  }
  document.querySelectorAll('.chartcard [data-full]').forEach(b=>b.onclick=()=>toggleFull())
  document.querySelectorAll('.chartcard [data-auto]').forEach(b=>b.onclick=()=>fitTime());
  document.querySelectorAll('.chartcard [data-unit]').forEach(b=>b.onclick=()=>{setUnit(b.dataset.unit)});
  syncUnitButtons();
  document.querySelectorAll('.chartcard [data-style]').forEach(b=>b.onclick=()=>{CH.style=b.dataset.style;applyStyle()});
  document.querySelectorAll('.chartcard [data-ema]').forEach(b=>b.onclick=()=>{CH.ema=!CH.ema;applyEma()});
  document.querySelectorAll('.chartcard [data-tape]').forEach(b=>b.onclick=()=>{CH.tapeMk=!CH.tapeMk;b.classList.toggle('on',CH.tapeMk);try{localStorage.setItem('xs_chart_tape_v1',CH.tapeMk?'1':'0')}catch(e){}CH.tapeRef=null;syncTape()});
}
function toggleFull(on){
  const card=document.querySelector('.chartcard');if(!card)return;
  on=on==null?!card.classList.contains('ch-full'):on;card.classList.toggle('ch-full',on);
  document.documentElement.classList.toggle('ch-full-on',on);
  document.querySelectorAll('.chartcard [data-full]').forEach(b=>{b.textContent=on?'✕ Exit fullscreen':'⛶ Fullscreen'});
  try{const el=document.getElementById('chNative');requestAnimationFrame(()=>{try{CH.chart&&CH.chart.applyOptions({width:el.clientWidth,height:el.clientHeight})}catch(e){}})}catch(e){}
}
function tickClock(){
  const el=document.getElementById('chClock');
  if(el)el.textContent=new Date(nowS()*1000).toLocaleString('en-GB',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' MYT';
  try{paintCountdown()}catch(e){}
  /* axiom-pro watchdogs: if the live tick loop or the candle refresh ever stops beating (a promise that never settled, a
     timer the browser dropped while the phone slept), restart it. They can no longer die silently. */
  try{
    if(CH.coin&&CH.chart&&CH.mode==='native'&&document.visibilityState==='visible'){
      const t=Date.now();
      if(CH.tickBeat&&t-CH.tickBeat>15000){CH.tickBeat=t;startLiveTick()}
      if(CH.refreshBeat&&t-CH.refreshBeat>45000){CH.refreshBeat=t;scheduleRefresh(0)}
    }
  }catch(e){}
}
function paintCountdown(){
  const el=document.getElementById('chCd');if(!el)return;
  const series=CH.style==='line'?(CH.area||CH.ls):CH.cs;
  const k=(CH.lastBars||[])[CH.lastBars?CH.lastBars.length-1:0];
  const left=cdLeft(CH.tf,nowS());
  if(!series||!CH.chart||!k||left==null||CH.mode!=='native'||CH.lastBarsTf!==CH.tf){el.classList.add('hidden');return}
  const px=scalePx(rawPx()!=null?rawPx():k.c);let y=null;try{y=series.priceToCoordinate(px)}catch(e){}
  if(y==null||!isFinite(y)){el.classList.add('hidden');return}
  const wrap=document.getElementById('chNative'),H=wrap?wrap.clientHeight:0;
  let paneH=H;try{const ps=CH.chart.panes&&CH.chart.panes();if(ps&&ps[0]&&ps[0].getHeight)paneH=ps[0].getHeight()}catch(e){}
  if(y<0||y>paneH||CH._xhair){el.classList.add('hidden');return}   /* last price scrolled out of view, or the crosshair label owns the axis */
  el.textContent=cdText(left);
  el.classList.remove('hidden');
  el.classList.toggle('hot',left<=10);el.classList.toggle('dn',CH.lastBarUp===false);
  const pill=NARROW()?16:18,top=Math.max(0,Math.min(paneH-14,Math.round(y+pill/2+1)));
  el.style.width=(()=>{try{return CH.chart.priceScale('right').width()+'px'}catch(e){return ''}})();
  el.style.transform='translateY('+top+'px)';
}
function mountChart(c){
  unmountChart();CH.coin=c;CH.lastT=null;CH.lastPx=null;CH.lastUsd=null;CH.fit=true;CH.pending=null;CH.drawings=[];CH.lines=[];CH.lastBars=[];CH.supply=null;resolveSupply(c);
  try{const u=localStorage.getItem('xs_chart_unit_v1');if(u==='mcap'||u==='px')CH.unit=u}catch(e){}
  if(CH.unit==='mcap'&&!validSupply(CH.supply))CH.unit='px';
  resolveSupply(c);
  document.querySelectorAll('.chartcard [data-tf]').forEach(b=>b.onclick=()=>{if(b.dataset.tf===CH.tf&&CH.lastBarsTf===CH.tf&&CH.lastBars&&CH.lastBars.length)return;
    CH.tf=b.dataset.tf;CH.seeded=false;CH.autoTf=false;try{if(!isSubTf(CH.tf))localStorage.setItem('chartTf',CH.tf)}catch(e){}
    clearSeries(CH.tf);
    document.querySelectorAll('.chartcard [data-tf]').forEach(x=>x.classList.toggle('on',x===b));
    const title=document.getElementById('chLegTitle');const sym=(CH.coin&&CH.coin.symbol)||'TOKEN';
    if(title)title.textContent=`$${sym} · ${CH.tf}`;
    CH.fit=true;CH.lastT=null;if(CH.mode!=='native')setMode('native');else load(true)});
  document.querySelectorAll('.chartcard [data-mode]').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
  bindTools();tickClock();clearInterval(CH.clock);CH.clock=setInterval(tickClock,1000);
  clearInterval(CH.cdTimer);CH.cdTimer=setInterval(()=>{try{if(document.visibilityState==='visible')paintCountdown()}catch(e){}},250);
  const tg=document.getElementById('chToolsTg');
  if(tg)tg.onclick=()=>{const card=tg.closest('.chartcard');if(!card)return;const on=!card.classList.contains('rail-on');card.classList.toggle('rail-on',on);tg.setAttribute('aria-pressed',on?'true':'false');
    try{const el=document.getElementById('chNative');if(CH.chart&&el)requestAnimationFrame(()=>{try{CH.chart.applyOptions({width:el.clientWidth,height:el.clientHeight||CH.h||360})}catch(e){}})}catch(e){}};
  const it=document.getElementById('itToggle');
  if(it)it.onclick=e=>{e.preventDefault();e.stopPropagation();if(window.paperToggleInstant)window.paperToggleInstant()};
  if(window.paperSyncInstant)window.paperSyncInstant();
  paintLegend(null);
  if(!c.pool){chMsg('No trading pair known for this coin, so there is no chart yet.');return}
  const el=document.getElementById('chNative');
  if(!window.LightweightCharts){chMsg(chSkel('Loading chart…'));ensureCharts().then(ok=>{if(CH.coin!==c)return;if(!ok||!window.LightweightCharts){chMsg('Chart library failed to load. Showing the DexScreener chart instead.');setMode('dex');return}mountChart(c)});return}
  const LC=window.LightweightCharts;
  const h=el.clientHeight||CH.h||360;
  const opts={width:el.clientWidth,height:h,
    layout:{background:{type:'solid',color:BG},textColor:'#8b909c',fontFamily:'Geist Mono, ui-monospace, monospace',fontSize:NARROW()?10:11,
      attributionLogo:false,   /* axiom-pro: no logo over the volume bars; the licence attribution stays as the visible "Charts by TradingView" link in the chart footer */
      panes:{separatorColor:'#1a1d24',separatorHoverColor:'rgba(255,255,255,0.12)',enableResize:true}},
    grid:{vertLines:{color:GRID,style:0},horzLines:{color:GRID,style:0}},
    rightPriceScale:{borderVisible:false,scaleMargins:{top:0.14,bottom:0.06},minimumWidth:NARROW()?56:68,entireTextOnly:false},
    timeScale:{borderVisible:false,timeVisible:true,secondsVisible:isSubTf(CH.tf),rightOffset:NARROW()?3:6,barSpacing:NARROW()?6:7,minBarSpacing:0.6,tickMarkFormatter:tickFmt},
    crosshair:{mode:CH.magnet?1:0,vertLine:{color:'rgba(255,255,255,0.25)',style:3,width:1,labelBackgroundColor:'#2a2f3a'},horzLine:{color:'rgba(255,255,255,0.25)',style:3,width:1,labelBackgroundColor:'#2a2f3a'}},
    handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},
    handleScale:{mouseWheel:true,pinch:true,axisPressedMouseMove:{time:true,price:true},axisDoubleClickReset:true},
    kineticScroll:{touch:true,mouse:false},
    localization:{timeFormatter:crossTimeFmt}};   /* price text comes from each series' priceFormat, so the volume pane keeps its own $K/$M labels */
  CH.chart=LC.createChart(el,opts);
  const pxFmt={type:'custom',formatter:fmtAxis,minMove:1e-12};
  CH.area=addS('Area',{lineColor:UP,topColor:'rgba(0,0,0,0)',bottomColor:'rgba(0,0,0,0)',lineWidth:1,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,priceFormat:pxFmt,autoscaleInfoProvider:clipScale});
  CH.cs=addS('Candlestick',{upColor:UP,downColor:DN,borderVisible:true,borderUpColor:UPW,borderDownColor:DNW,wickUpColor:UPW,wickDownColor:DNW,
    priceFormat:pxFmt,
    autoscaleInfoProvider:clipScale});
  CH.ls=addS('Line',{color:UP,lineWidth:2,visible:false,lastValueVisible:false,priceLineVisible:false,priceFormat:pxFmt,autoscaleInfoProvider:clipScale});
  CH.ema9=addS('Line',{color:EMA9,lineWidth:1,visible:!!CH.ema,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,priceFormat:pxFmt,lineStyle:0,autoscaleInfoProvider:clipScale});
  CH.ema21=addS('Line',{color:EMA21,lineWidth:1,visible:!!CH.ema,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,priceFormat:pxFmt,lineStyle:0,autoscaleInfoProvider:clipScale});
  /* chart-pro: volume lives in its own bottom pane (v5 panes), bars coloured by candle direction */
  const volFmt={type:'custom',formatter:v=>fmtVol(v),minMove:0.01};
  const twoPanes=!!(CH.chart.addSeries&&CH.chart.panes);
  CH.vs=addS('Histogram',{priceFormat:volFmt,lastValueVisible:false,priceLineVisible:false,priceScaleId:twoPanes?'right':'vol'},1);
  if(twoPanes){
    try{CH.vs.priceScale().applyOptions({scaleMargins:{top:0.18,bottom:0.02},borderVisible:false,minimumWidth:NARROW()?56:68})}catch(e){}
    try{const ps=CH.chart.panes();if(ps[1]){const vf=NARROW()?0.16:0.18;ps[0].setStretchFactor(1-vf);ps[1].setStretchFactor(vf)}}catch(e){}   /* axiom-pro: 18% desktop / 16% phone volume pane */
  }else{try{CH.chart.priceScale('vol').applyOptions({scaleMargins:{top:0.82,bottom:0},visible:false})}catch(e){}}
  try{CH.mk=LC.createSeriesMarkers?LC.createSeriesMarkers(CH.cs,[]):null}catch(e){CH.mk=null}
  CH.cs.priceScale().applyOptions({scaleMargins:{top:0.14,bottom:0.06}});   /* axiom-pro: Entry/Exit tags near the top never clip */
  applyStyle();applyLog();
  CH.chart.subscribeCrosshairMove(param=>{
    const d=param&&param.seriesData&&CH.cs?param.seriesData.get(CH.cs):null;
    const vd=param&&param.seriesData&&CH.vs?param.seriesData.get(CH.vs):null;
    CH._xhair=!!(param&&param.point&&param.time!=null);try{paintCountdown()}catch(e){}
    if(d&&d.close!=null){const chg=d.open?((d.close-d.open)/d.open)*100:null;paintLegend(d,chg,vd?vd.value:null)}
    else if(CH.lastBars&&CH.lastBars.length){const k=CH.lastBars[CH.lastBars.length-1],bar=barOf(k);const chg=k.o?((scalePx(k.c)-scalePx(k.o))/scalePx(k.o))*100:null;paintLegend(bar,chg,k.v)}
  });
  CH.chart.subscribeClick(onChartClick);
  try{CH.chart.timeScale().subscribeVisibleLogicalRangeChange(()=>{syncLivePrice();try{paintCountdown()}catch(e){}})}catch(e){}
  CH.ro=new ResizeObserver(()=>{if(!CH.chart)return;const o={width:el.clientWidth,height:el.clientHeight||CH.h||360};try{o.devicePixelRatio=Math.max(1,window.devicePixelRatio||1)}catch(e){}CH.chart.applyOptions(o);syncLivePrice()});CH.ro.observe(el);
  syncUnitButtons();
  startLiveTick();
  load(true);
  scheduleRefresh(15000);
}
/* axiom-pro: candle refresh = setTimeout re-armed in finally (a rejected/aborted load can never stop it). A background
   refresh never aborts a load the user started; it skips a turn while one is in flight (up to 25 s). */
function scheduleRefresh(ms){
  clearTimeout(CH.timer);const gen=CH.refreshGen=(CH.refreshGen||0)+1;CH.refreshBeat=Date.now();
  CH.timer=setTimeout(async()=>{
    if(gen!==CH.refreshGen)return;CH.refreshBeat=Date.now();
    try{if(CH.coin&&CH.chart&&document.visibilityState==='visible'&&CH.mode==='native'&&!(CH.loading&&Date.now()-CH.loadT<25000))await load(false,true)}
    catch(e){}
    finally{if(gen===CH.refreshGen&&CH.coin&&CH.chart)scheduleRefresh(15000)}
  },Math.max(0,ms||0));
}
function clearSeries(tf){
  try{CH.loadAc&&CH.loadAc.abort()}catch(e){}
  CH.lastBars=[];CH.lastBarsTf=tf;CH.lastT=null;CH.plotT=null;CH.fit=true;
  for(const s of [CH.cs,CH.vs,CH.ls,CH.area,CH.ema9,CH.ema21]){try{s&&s.setData([])}catch(e){}}
  try{CH.mk&&CH.mk.setMarkers([])}catch(e){}
  try{CH.chart&&CH.chart.applyOptions({timeScale:{secondsVisible:isSubTf(tf)}})}catch(e){}
  chMsg(chSkel('Loading chart…'));
}
function unmountChart(){clearInterval(CH.cdTimer);CH.cdTimer=null;stopLiveTick();clearTimeout(CH.timer);CH.timer=null;CH.refreshGen=(CH.refreshGen||0)+1;try{CH.loadAc&&CH.loadAc.abort()}catch(e){}CH.loadAc=null;CH.loading=false;clearInterval(CH.clock);CH.clock=null;CH.ro?.disconnect();CH.ro=null;clearDrawings();try{CH.chart?.remove()}catch(e){}CH.chart=CH.cs=CH.vs=CH.ls=CH.area=CH.ema9=CH.ema21=CH.mk=null;CH.tapeRef=null;CH.coin=null;CH.lastPx=null;CH.lastBars=[];CH.lastBarsTf=null;CH.seeded=false;CH.seq++;const live=document.getElementById('chLive');if(live)live.classList.add('hidden')}
const GT_TF={'1m':['minute',1],'5m':['minute',5],'15m':['minute',15],'1h':['hour',1],'4h':['hour',4],'1d':['day',1]};
async function directGT(c,tf){
  const [p,a]=GT_TF[tf]||GT_TF['5m'];
  const u=`https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(c.pool)}/ohlcv/${p}?aggregate=${a}&limit=300&currency=usd`+(c.mint?`&token=${encodeURIComponent(c.mint)}`:'');
  const ac=new AbortController(),to=setTimeout(()=>ac.abort(),6000);
  let r;try{r=await fetch(u,{headers:{Accept:'application/json;version=20230302'},signal:ac.signal})}finally{clearTimeout(to)}if(!r.ok)return null;
  const d=await r.json();const rows=(((d||{}).data||{}).attributes||{}).ohlcv_list||[];const m={};
  for(const x of rows)if(Array.isArray(x)&&x.length>=6&&x[4]!=null)m[x[0]]={t:+x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[5]};
  return {candles:Object.values(m).sort((a,b)=>a.t-b.t),source:'geckoterminal-direct'};
}
function pushBars(cd){
  cd=monoBars(cd);
  CH.lastBars=cd;CH.lastBarsTf=CH.tf;
  const bars=cd.map(barOf).filter(b=>b&&isFinite(b.open)&&isFinite(b.high)&&isFinite(b.low)&&isFinite(b.close));
  if(!bars.length)return;
  const last=bars[bars.length-1],first=bars[0];
  CH.lastBarUp=!(last&&last.close<last.open);
  const raw=cd[cd.length-1]&&cd[cd.length-1].c;
  if(raw!=null&&isFinite(+raw)&&!(CH.coin&&xsQuote(CH.coin.mint)&&xsQuote(CH.coin.mint).px>0)){CH.lastUsd=+raw;CH.lastPx=+raw}
  if(CH.area)CH.area.setData(bars.map(k=>({time:k.time,value:k.close})));
  CH.cs.setData(bars);
  CH.ls.setData(bars.map(k=>({time:k.time,value:k.close})));
  if(CH.ema9)CH.ema9.setData(emaPts(cd,9));
  if(CH.ema21)CH.ema21.setData(emaPts(cd,21));
  CH.vs.setData(cd.map(k=>({time:k.t,value:k.v||0,color:volColor(k.c>=k.o)})));
  CH.plotT=last.time;
  paintLegend(last,null);
  applyStyle();
  syncLivePrice();
  CH.tapeRef=null;try{syncTape()}catch(e){}
}
/* fix19: sub-minute series are continuous: a second with no new price repeats the last close (flat, zero volume),
   capped at the last 600 buckets. */
function fillSubGaps(cd,tf){
  if(!cd||cd.length<2)return cd||[];
  const step=tfSec(tf),out=[];
  for(const k of cd){
    const last=out[out.length-1];
    if(last&&k.t-last.t>step){const gap=Math.min(600,Math.floor((k.t-last.t)/step)-1);
      for(let i=gap;i>=1;i--){const t=k.t-i*step;if(t>last.t)out.push({t,o:last.c,h:last.c,l:last.c,c:last.c,v:0})}}
    out.push(k);
  }
  return out.slice(-600);
}
function isSubTf(tf){return tf==='1s'||tf==='15s'||tf==='30s'}
function mergeBars(a,b){
  const m=new Map();
  for(const k of a||[])if(k&&isFinite(k.t))m.set(k.t,{...k});
  for(const k of b||[])if(k&&isFinite(k.t))m.set(k.t,{...k});
  return [...m.values()].sort((x,y)=>x.t-y.t);
}
function seedSubminute(tf){
  const syn=synthBars(tf);
  let hist=[];
  /* fix19: only reuse bars that are already on this sub-minute grid (coarser 1m/5m bars stretched into 1s buckets looked
     like a squeezed, gappy history) */
  if(CH.lastBars&&CH.lastBars.length&&CH.lastBarsTf===tf){
    const step=tfSec(tf);
    const by={};
    for(const k of CH.lastBars){
      const t=bucketT(k.t,tf);
      if(by[t]){const x=by[t];if(k.h>x.h)x.h=k.h;if(k.l<x.l)x.l=k.l;x.c=k.c}
      else by[t]={t,o:k.o,h:k.h,l:k.l,c:k.c,v:k.v||0};
    }
    hist=Object.keys(by).map(Number).sort((a,b)=>a-b).map(t=>by[t]);
  }
  let cd=fillSubGaps(mergeBars(hist,syn),tf);
  const px=rawPx();
  if(px>0){
    recordTick(px);
    const t=bucketT(nowS(),tf);
    const last=cd[cd.length-1];
    if(!last||last.t<t)cd.push({t,o:last?last.c:px,h:Math.max(last?last.c:px,px),l:Math.min(last?last.c:px,px),c:px,v:0});
    else if(last.t===t){last.c=px;if(px>last.h)last.h=px;if(px<last.l)last.l=px}
  }
  return cd;
}
function paintLoaded(cd,j){
  j=j||{};
  chMsg('');
  pushBars(cd);
  if(CH.fit){fitChart();CH.fit=false}
  CH.lastT=cd[cd.length-1].t;
  const last=scalePx(cd[cd.length-1].c),chg=windowChg();
  const priceEl=document.getElementById('chPrice');
  if(priceEl)priceEl.innerHTML=fmtLive?fmtLive():fmtPx(last);
  if(isFinite(+cd[cd.length-1].c)&&!(CH.coin&&xsQuote(CH.coin.mint)&&xsQuote(CH.coin.mint).px>0)){CH.lastUsd=+cd[cd.length-1].c;CH.lastPx=+cd[cd.length-1].c}
  const winH=(cd[cd.length-1].t-cd[0].t)/3600, winTxt=winH<48?Math.max(1,Math.round(winH))+'h':Math.round(winH/24)+'d';
  const chgEl=document.getElementById('chChg');
  if(chgEl)chgEl.innerHTML=chg==null?'':`${pct(chg)} <small class="muted">over ${winTxt}</small>`;
  const srcEl=document.getElementById('chSrc');
  if(srcEl){
    if(isSubTf(CH.tf)&&CH.seeded&&j.source!=='jupiter'){
      srcEl.textContent='Candles: flat steps from the last 1m closes, then live price ticks since you opened this chart · '+CH.tf;
    }else{
      const nm={jupiter:'Jupiter (real candles)',geckoterminal:'GeckoTerminal','geckoterminal-direct':'GeckoTerminal (your browser)','geckoterminal+snapshots':'GeckoTerminal + our price snapshots',snapshots:'our own price snapshots (no volume)',derived:'approximate, from DexScreener 5m/1h/24h changes',ticks:'live price ticks since you opened this chart'}[j.source]||j.source||(isSubTf(CH.tf)?'live ticks':'GeckoTerminal');
      srcEl.textContent='Candles: '+nm+(j.approximate?' · approximate':'')+(isSubTf(CH.tf)?' · '+CH.tf+(j.source==='jupiter'?'':' (no earlier '+CH.tf+' history)'):'');
    }
  }
  const lim=document.getElementById('chLim');
  const thin=cd.length<=1;   /* ui32: the yellow badge only when there is truly a single bar; thin-but-real history is not "limited" */
  const on=thin;
  if(lim){lim.classList.toggle('hidden',!on);lim.textContent='Limited history';
    lim.title=thin?'This token has very few candles in this timeframe yet.':(isSubTf(CH.tf)?'Live '+CH.tf+' candles are built from live price ticks while this chart is open; earlier history is limited.':(j.limited_reason||j.note||''))}
  const lim2=document.getElementById('chLimited');if(lim2){lim2.classList.toggle('hidden',!thin)}
  const ft=j.fetched_at?new Date(j.fetched_at*1000):new Date();
  const upd=document.getElementById('chUpd');
  if(upd)upd.textContent=' · updated '+ft.toLocaleTimeString('en-GB',{timeZone:'Asia/Kuala_Lumpur'})+' MYT'+(j.stale?' (delayed)':'');
  try{document.dispatchEvent(new CustomEvent('xschart',{detail:{mint:(CH.coin||{}).mint,last:cd[cd.length-1].c,candles:cd}}))}catch(e){}
  paintLegend(barOf(cd[cd.length-1]),null);
  syncLivePrice();
}
/* fix22: sub-minute charts open with bars at once. (1) the first bar comes from the best price we already hold (tick, Pulse
   row, card) instead of waiting for the first /api/tick; (2) the last ~10 minutes of REAL 1m closes are laid in as flat
   steps (o=h=l=c, so no fat candle) before the live bars; closes more than 2x away from the live price are dropped as
   outliers. Live ticks then draw the real 1s/15s/30s candles on top. */
async function seed1m(c,tf,seq){
  let j=null;
  try{const x=await fetchJ(`/api/ohlcv/${encodeURIComponent(c.pool)}?tf=1m&token=${encodeURIComponent(c.mint||'')}`,8000,CH.loadAc&&CH.loadAc.signal);if(x.r.ok)j=x.j}catch(e){}
  if(!j||!j.candles||seq!==CH.seq||CH.tf!==tf||!CH.cs)return;
  const now=nowS(),live=CH.lastBars&&CH.lastBars.length?CH.lastBars[CH.lastBars.length-1].c:(rawPx()||+(c.px)||null);
  let cs=saneCandles(j.candles).filter(k=>now-k.t<=630&&k.c>0);
  if(!cs.length)return;
  const ref=live||cs[cs.length-1].c;
  cs=cs.filter(k=>k.c>=ref/2&&k.c<=ref*2);
  if(!cs.length)return;
  const step=tfSec(tf),firstLive=(CH.lastBars&&CH.lastBars.length)?CH.lastBars[0].t:bucketT(now,tf)+1e9;
  const seeds=[];
  for(const k of cs){const t=bucketT(k.t,tf);if(t<firstLive)seeds.push({t,o:k.c,h:k.c,l:k.c,c:k.c,v:0})}
  if(!seeds.length)return;
  const mergedLive=(CH.lastBars||[]).slice();
  /* carry the last seed flat up to the first live bar */
  const tail=mergedLive.length?[mergedLive[0]]:[{t:bucketT(now,tf),o:seeds[seeds.length-1].c,h:seeds[seeds.length-1].c,l:seeds[seeds.length-1].c,c:seeds[seeds.length-1].c,v:0}];
  const filled=fillSubGaps(seeds.concat(tail),tf);
  const out=mergedLive.length?filled.filter(k=>k.t<firstLive).concat(mergedLive):filled;
  CH.lastBars=out;CH.lastBarsTf=tf;CH.seeded=true;
  paintLoaded(out.slice(),{source:'ticks',limited:true});
}
/* ui32: 1s/15s/30s open with REAL candles + volume (server: Jupiter 1_SECOND/15_SECOND/30_SECOND, works on pump.fun bonding
   curves). Live ticks then extend the last real bar. Only when no real sub-minute history exists do we fall back to ticks;
   and when nobody picked this frame (auto) and it has <3 real bars, we open on 1m instead of a flat line. */
async function realSub(c,tf,seq){
  try{const x=await fetchJ(`/api/ohlcv/${encodeURIComponent(c.pool)}?tf=${tf}&token=${encodeURIComponent(c.mint||'')}`,8000,CH.loadAc&&CH.loadAc.signal);
    if(!x.r.ok)return null;const j=x.j;
    if(!j||seq!==CH.seq||CH.tf!==tf)return null;
    if(j.source!=='jupiter')return null;
    const cs=saneCandles(j.candles||[]);return cs.length?{cs,j}:null}catch(e){return null}
}
async function loadSubminute(c,tf,seq){
  const title=document.getElementById('chLegTitle');const sym=(c&&c.symbol)||'TOKEN';
  if(title)title.textContent=`$${sym} · ${tf}`;
  if(!CH.lastBars||!CH.lastBars.length||CH.lastBarsTf!==tf)chMsg(chSkel('Loading chart…'));
  const real=await realSub(c,tf,seq);
  if(seq!==CH.seq||CH.tf!==tf||!CH.cs)return;
  if(real&&real.cs.length>=3){
    const out=mergeLiveTail(real.cs,CH.lastBarsTf===tf?(CH.lastBars||[]):[]);
    CH.lastBars=out;CH.lastBarsTf=tf;CH.seeded=true;CH.realSub=true;
    chMsg('');paintLoaded(out.slice(),real.j);
    const fk=(c.mint||c.pool)+'|'+tf;if(CH.fit||CH._subFit!==fk){CH._subFit=fk;fitChart();CH.fit=false}
    startLiveTick();return;
  }
  CH.realSub=false;
  if(CH.autoTf&&(!real||real.cs.length<3)){CH.tf='1m';CH.seeded=false;CH.fit=true;CH.lastT=null;
    document.querySelectorAll('.chartcard [data-tf]').forEach(x=>x.classList.toggle('on',x.dataset.tf==='1m'));clearSeries('1m');CH.loading=false;return load(true)}
  let cd=seedSubminute(tf);
  if(!cd.length){
    const p0=+(c&&c.px)||0;
    if(p0>0){const t=bucketT(nowS(),tf);cd=[{t,o:p0,h:p0,l:p0,c:p0,v:0}];CH.lastBars=cd.slice();CH.lastBarsTf=tf}
  }
  if(cd.length){chMsg('');paintLoaded(cd,{source:'ticks',limited:true})}
  else chMsg(chSkel('Waiting for the first live price…'));
  startLiveTick();
  seed1m(c,tf,seq);
}
async function load(showLoading,background){
  const c=CH.coin;if(!c||!c.pool||!CH.cs)return;
  if(background&&CH.loading&&Date.now()-CH.loadT<25000)return;
  try{CH.loadAc&&CH.loadAc.abort()}catch(e){}
  const ac=CH.loadAc=(typeof AbortController!=='undefined'?new AbortController():null);
  const seq=++CH.seq,tf=CH.tf;
  CH.loading=true;CH.loadT=Date.now();
  try{CH.chart&&CH.chart.applyOptions({timeScale:{secondsVisible:isSubTf(tf)}})}catch(e){}
  try{return isSubTf(tf)?await loadSubminute(c,tf,seq):await loadBars(c,tf,seq,showLoading,ac)}
  catch(e){if(seq===CH.seq&&!CH.lastT)chMsg(chSkel('Chart loading… retrying'))}
  finally{if(seq===CH.seq){CH.loading=false;if(CH.lastBarsTf===CH.tf&&CH.lastBars&&CH.lastBars.length&&/Loading chart/.test((document.getElementById('chMsg')||{}).textContent||''))chMsg('')}}
}
async function loadBars(c,tf,seq,showLoading,ac){
  const sig=ac?ac.signal:undefined;
  if(!CH.lastT)chMsg(chSkel(showLoading?'Loading chart…':'Chart loading…'));
  let j={},r=null,ok=false;
  for(let i=0;i<4 && seq===CH.seq;i++){
    try{const x=await fetchJ(`/api/ohlcv/${encodeURIComponent(c.pool)}?tf=${tf}&token=${encodeURIComponent(c.mint||'')}`,9000,sig);r=x.r;j=x.j}
    catch(e){r=null;j={};if(seq!==CH.seq)return}
    if(r&&r.ok){ok=true;break}
    if(r&&r.status===400)break;
    if(r&&[429,502,503].includes(r.status)){
      try{const d=await directGT(c,tf);if(d&&d.candles&&d.candles.length){j=d;r={ok:true,status:200};ok=true;break}}catch(e){}
    }
    if(r&&r.status===404)break;
    if(!CH.lastT)chMsg(chSkel(chWhy(r,j)));
    else{const u=document.getElementById('chUpd');if(u)u.textContent=' · retrying… — keeping last data'}
    await new Promise(res=>setTimeout(res,1000*(i+1)));
  }
  if(seq!==CH.seq||!CH.cs)return;
  if(ok&&(j.source==='derived'||j.source==='snapshots')&&Date.now()>(CH.dgUntil||0)){
    try{const d=await directGT(c,tf);if(d&&d.candles&&d.candles.length>2){j=d}else CH.dgUntil=Date.now()+60000}catch(e){CH.dgUntil=Date.now()+60000}
    if(seq!==CH.seq||!CH.cs)return;
  }
  if(!ok){
    if(CH.lastT){const u=document.getElementById('chUpd');if(u)u.textContent=' · '+chWhy(r,j)+' — keeping last data';return}
    if(r&&r.status===404)chMsg(`${esc(j.detail||'No chart data for this pair yet.')} <a href="#" onclick="setMode('dex');return false">Try the DexScreener chart</a>`);
    else{
      const k=CH.seq,ms=chRetryMs(r);setTimeout(()=>{if(k===CH.seq)load(false)},ms);
      chMsg(chSkel(chWhy(r,j,ms))+` <a href="#" onclick="setMode('dex');return false">Use the DexScreener chart</a>`);
    }
    return}
  let cd=saneCandles(j.candles||[]);
  if(['1s','15s','30s'].includes(tf)){
    const syn=synthBars(tf);
    if(syn.length>=cd.length)cd=syn;
  }
  /* ui31: default 1m can be sparse on a quiet or brand-new token. Only when nobody picked a timeframe yet, try 5m then 15m
     and switch if that shows clearly more real candles. One attempt, so it can never loop; a manual pick always wins. */
  if(CH.autoTf&&tf==='1m'&&cd.length<12&&!CH.autoTried){
    CH.autoTried=true;
    /* ui32: a brand-new token (few 1m bars, short history) reads best on real 15s/1s candles; an old quiet one on 5m/15m */
    const young=!cd.length||(cd[cd.length-1].t-cd[0].t)<3600;
    for(const alt of (young?['15s','1s','5m']:['5m','15m'])){
      try{const xx=await fetchJ(`/api/ohlcv/${encodeURIComponent(c.pool)}?tf=${alt}&token=${encodeURIComponent(c.mint||'')}`,8000,sig);
        const rr=xx.r,jj=rr.ok?xx.j:null;const c2=(jj&&(!isSubTf(alt)||jj.source==='jupiter'))?saneCandles(jj.candles||[]):[];
        if(seq!==CH.seq||!CH.cs||CH.tf!==tf){CH.autoTried=false;return}
        if(c2.length>=Math.max(12,cd.length+4)){CH.tf=alt;CH.seeded=false;CH.fit=true;CH.lastT=null;
          document.querySelectorAll('.chartcard [data-tf]').forEach(x=>x.classList.toggle('on',x.dataset.tf===alt));
          const title=document.getElementById('chLegTitle');if(title&&CH.coin)title.textContent=`$${CH.coin.symbol||'TOKEN'} · ${alt}`;
          clearSeries(alt);CH.loading=false;return load(true)}}catch(e){if(seq!==CH.seq)return}
    }
  }
  cd=mergeLiveTail(cd,CH.lastBarsTf===tf?(CH.lastBars||[]):[]);   /* axiom-pro: never roll back past live-built candles */
  if(!cd.length){chMsg(`No chart data yet for ${esc(tfLabel(tf))}: no trades in this timeframe. Try a longer timeframe or <a href="#" onclick="setMode('dex');return false">the DexScreener chart</a>.`);CH.cs.setData([]);if(CH.vs)CH.vs.setData([]);if(CH.ls)CH.ls.setData([]);return}
  chMsg('');
  pushBars(cd);
  if(CH.fit){fitChart();CH.fit=false}
  CH.lastT=cd[cd.length-1].t;
  const last=scalePx(cd[cd.length-1].c),first=scalePx(cd[0].o),chg=windowChg();
  const priceEl=document.getElementById('chPrice');
  const prevPx=scalePx(rawPx());
  const simple=isFinite(last)&&Math.abs(last)>=1e-4&&(prevPx==null||Math.abs(prevPx)>=1e-4);
  if(priceEl){
    if(prevPx!=null&&prevPx!==last&&simple&&window.XS&&XS.motionOn()){
      priceEl.dataset.v=prevPx;
      XS.tick(priceEl,last,v=>fmtPx(v));
      XS.flash(priceEl);
    }else{priceEl.innerHTML=fmtPx(last)}
  }
  if(isFinite(+cd[cd.length-1].c)&&!(CH.coin&&xsQuote(CH.coin.mint)&&xsQuote(CH.coin.mint).px>0)){CH.lastUsd=+cd[cd.length-1].c;CH.lastPx=+cd[cd.length-1].c}
  const winH=(cd[cd.length-1].t-cd[0].t)/3600, winTxt=winH<48?Math.max(1,Math.round(winH))+'h':Math.round(winH/24)+'d';
  const chgEl=document.getElementById('chChg');
  if(chgEl)chgEl.innerHTML=chg==null?'':`${pct(chg)} <small class="muted">over ${winTxt}</small>`;
  const srcEl=document.getElementById('chSrc');
  if(srcEl){const nm={jupiter:'Jupiter (real candles)',geckoterminal:'GeckoTerminal','geckoterminal-direct':'GeckoTerminal (your browser)','geckoterminal+snapshots':'GeckoTerminal + our price snapshots',snapshots:'our own price snapshots (no volume)',derived:'approximate, from DexScreener 5m/1h/24h changes'}[j.source]||j.source||'GeckoTerminal';
    srcEl.textContent='Candles: '+nm+(j.approximate?' · approximate':'')+' · '+tfLabel(tf)+' · live'}
  const lim=document.getElementById('chLim');
  const thin=cd.length<=1;   /* ui32: badge only for a single bar */
  const on=thin;
  if(lim){lim.classList.toggle('hidden',!on);lim.textContent=thin?'Limited history':(j.limited?'Limited history':'Limited history');
    lim.title=thin?'This token has very few candles in this timeframe yet.':(j.limited_reason||'Exchange candles are rate-limited right now, so this chart is built from our own price snapshots (no volume).')}
  const lim2=document.getElementById('chLimited');if(lim2){lim2.classList.toggle('hidden',!thin)}
  const ft=j.fetched_at?new Date(j.fetched_at*1000):new Date();
  const upd=document.getElementById('chUpd');
  if(upd)upd.textContent=' · updated '+ft.toLocaleTimeString('en-GB',{timeZone:'Asia/Kuala_Lumpur'})+' MYT'+(j.stale?' (delayed)':'');
  try{document.dispatchEvent(new CustomEvent('xschart',{detail:{mint:c.mint,last:cd[cd.length-1].c,candles:cd}}))}catch(e){}
}

/* chart-pro: say why the chart is waiting, in plain words (429 = upstream rate limit, 503 = source busy) */
function chRetryMs(r){const ra=r&&r.headers&&r.headers.get?+(r.headers.get('Retry-After')||0):0;return Math.min(60000,Math.max(8000,(ra>0?ra:0)*1000))}
function chWhy(r,j,ms){
  const w=ms?` Retrying in ${Math.round(ms/1000)}s…`:' Retrying…';
  if(!r)return 'Can\u2019t reach the chart server.'+w;
  if(r.status===429)return 'Chart data is rate-limited upstream right now (429).'+w;
  if(r.status===503||r.status===502){const d=String((j&&j.detail)||'Chart source is busy (503).').replace(/[;,]?\s*retrying shortly\.?\s*$/i,'.');return d+w}
  return 'Chart loading…';
}
/* chart-pro: the live trades tape (already polled by the token page) tops up the volume of the bars it covers and,
   when "Trades" is on, marks the bigger buys/sells on their candles. No extra requests. */
function syncTape(){
  const box=window.XS_TAPE,tp=box&&box.j&&CH.coin&&box.mint===CH.coin.mint?box.j:null;
  if(!tp||!Array.isArray(tp.trades)||!tp.trades.length||!CH.cs||!CH.vs||!CH.lastBars||!CH.lastBars.length)return;
  const mint=CH.coin&&CH.coin.mint,step=tfSec(CH.tf),by=new Map();
  for(const t of tp.trades){
    if(!t||!(+t.usd>0)||!isFinite(+t.t))continue;
    if(t.tok&&mint&&t.tok!==mint)continue;
    const b=Math.floor(+t.t/step)*step,x=by.get(b)||{b:0,s:0};
    if(t.k==='sell')x.s+=+t.usd;else x.b+=+t.usd;by.set(b,x);
  }
  if(!by.size)return;
  let changed=false;
  for(const k of CH.lastBars){const x=by.get(k.t);if(x&&x.b+x.s>(k.v||0)){k.v=x.b+x.s;changed=true}}
  if(changed){try{CH.vs.setData(CH.lastBars.map(k=>({time:k.t,value:k.v||0,color:volColor(k.c>=k.o)})))}catch(e){}}
  if(tp===CH.tapeRef&&CH.tapeTf===CH.tf&&!changed)return;
  CH.tapeRef=tp;CH.tapeTf=CH.tf;
  if(!CH.mk)return;
  if(!CH.tapeMk){try{CH.mk.setMarkers([])}catch(e){}return}
  const have=new Set(CH.lastBars.map(k=>k.t)),tot=[...by.values()].map(x=>Math.max(x.b,x.s)).sort((p,q)=>p-q);
  const thr=Math.max(500,tot[Math.floor(tot.length*0.7)]||0),out=[];
  for(const [t,x] of [...by.entries()].sort((p,q)=>p[0]-q[0])){
    if(!have.has(t))continue;
    if(x.b>=thr)out.push({time:t,position:'belowBar',color:UP,shape:'arrowUp',text:'B',size:0.8});
    if(x.s>=thr)out.push({time:t,position:'aboveBar',color:DN,shape:'arrowDown',text:'S',size:0.8});
  }
  try{CH.mk.setMarkers(out.slice(-40))}catch(e){}
}
function tfSec(tf){return ({'1s':1,'15s':15,'30s':30,'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400})[tf]||900}
function bucketT(t,tf){const s=tfSec(tf||CH.tf);return Math.floor(t/s)*s}
function stopLiveTick(){if(CH.tickTimer){clearTimeout(CH.tickTimer);CH.tickTimer=null}CH.tickGen=(CH.tickGen||0)+1}

function recordTick(px,ts){
  if(!(px>0))return;
  CH.tickBuf=CH.tickBuf||[];
  CH.tickBuf.push({t:ts||Date.now()/1000,px:+px});
  if(CH.tickBuf.length>3600)CH.tickBuf=CH.tickBuf.slice(-2400);
}
function synthBars(tf){
  const step=tfSec(tf);const src=CH.tickBuf||[];
  if(!src.length)return [];
  const out=[];
  for(const p of src){
    const t=bucketT(p.t,tf);
    const last=out[out.length-1];
    if(!last||last.t!==t)out.push({t,o:p.px,h:p.px,l:p.px,c:p.px,v:0});
    else{if(p.px>last.h)last.h=p.px;if(p.px<last.l)last.l=p.px;last.c=p.px}
  }
  return out;
}
function startLiveTick(){
  stopLiveTick();
  CH.tickBackoff=1000;
  const gen=CH.tickGen;
  const loop=async()=>{
    if(gen!==CH.tickGen)return;
    const visible=typeof document==='undefined'||document.visibilityState==='visible';
    const mint=(CH.coin&&CH.coin.mint)||(typeof TK!=='undefined'&&TK.cur&&TK.cur.mint);
    CH.tickBeat=Date.now();
    if(!visible){CH.tickTimer=setTimeout(loop,1000);return}
    if(!mint){CH.tickTimer=setTimeout(loop,CH.tickBackoff||1000);return}
    CH.tickBeat=Date.now();
    try{
      const x=await fetchJ('/api/tick/'+encodeURIComponent(mint),6000);   /* axiom-pro: hard 6 s timeout: a hung request can no longer freeze live ticks */
      const r=x.r,j=x.j||{};
      if(gen!==CH.tickGen)return;
      if(j&&j.srv_t)noteSkew(j.srv_t);
      if(r.status===429||!(j&&+j.px>0)){
        const rs=Math.max(3,Math.min(5,+(j.retry_s||3)));
        CH.tickBackoff=rs*1000;
      }else CH.tickBackoff=(j.stale&&!j.held)?2000:1000;   /* fix19: a held Jupiter price keeps the 1s cadence, no skipped seconds */
      if(j&&j.px)applyLiveTick(j);
    }catch(e){CH.tickBackoff=Math.min(5000,Math.max(3000,(CH.tickBackoff||1000)+1000))}
    finally{if(gen===CH.tickGen){CH.tickBeat=Date.now();clearTimeout(CH.tickTimer);CH.tickTimer=setTimeout(loop,CH.tickBackoff||1000)}}
  };
  loop();
}
function applyLiveTick(j){
  if(!j||!(+j.px>0))return;
  if(CH.coin&&j.mint&&CH.coin.mint&&j.mint!==CH.coin.mint)return;
  if(CH.coin){if(j.px)CH.coin.px=j.px;if(j.mc)CH.coin.mc=j.mc;if(j.supply)CH.coin.supply=j.supply}
  const had=validSupply(CH.supply);
  resolveSupply(j);
  if(CH.unit==='mcap'&&!had&&validSupply(CH.supply)&&CH.lastBars&&CH.lastBars.length){pushBars(CH.lastBars);fitChart()}
  syncUnitButtons();
  const px=+j.px;
  const now=nowS();
  recordTick(px,now);
  const bkt=bucketT(now,CH.tf);
  /* axiom-pro: only touch the candles when they belong to the timeframe on screen (no 5m bars bleeding into 15s while
     a timeframe switch is loading) */
  if(CH.mode==='native'&&CH.cs&&(CH.lastBarsTf===CH.tf||!(CH.lastBars&&CH.lastBars.length))){
    if(!CH.lastBars)CH.lastBars=[];CH.lastBarsTf=CH.tf;
    let last=CH.lastBars[CH.lastBars.length-1];
    let full=false;
    if(last&&last.t>bkt+tfSec(CH.tf)){   /* bars from the future (old clock skew / other frame): drop them, repaint once */
      CH.lastBars=CH.lastBars.filter(k=>k.t<=bkt);last=CH.lastBars[CH.lastBars.length-1];full=true}
    let k=null;
    if(!last){
      CH.lastBars.push({t:bkt,o:px,h:px,l:px,c:px,v:0});k=CH.lastBars[CH.lastBars.length-1];
      if(isSubTf(CH.tf)){try{paintLoaded(CH.lastBars.slice(),{source:'ticks',limited:true})}catch(e){}}
      full=true;
    }else if(last.t>=bkt){
      /* the forming candle (or a server bar slightly ahead of our clock): move its close, extend its wick */
      last.c=px;if(px>last.h)last.h=px;if(px<last.l)last.l=px;k=last;
    }else if(px!==last.c&&!(j.stale&&!j.held)){
      /* axiom-pro: a new candle only when the price actually moved (a trade happened). An unchanged price on a quiet
         token used to append flat zero-volume 'phantom' bars to the right of the last real candle. */
      CH.lastBars.push({t:bkt,o:last.c,h:Math.max(last.c,px),l:Math.min(last.c,px),c:px,v:0});k=CH.lastBars[CH.lastBars.length-1];
      if(CH.lastBars.length>1200)CH.lastBars=CH.lastBars.slice(-900);
    }
    if(k){
      const bar=barOf(k);
      if(bar&&isFinite(bar.close)){
        if(full||(CH.plotT!=null&&bar.time<CH.plotT))safeRepaint();
        else{
          let ok=true;
          try{CH.cs.update(bar)}catch(e){ok=false}
          if(ok){
            try{CH.vs&&CH.vs.update({time:k.t,value:k.v||0,color:volColor(k.c>=k.o)})}catch(e){}
            try{CH.area&&CH.area.update({time:bar.time,value:bar.close})}catch(e){}
            try{CH.ls&&CH.ls.update({time:bar.time,value:bar.close})}catch(e){}
            CH.plotT=Math.max(CH.plotT||0,bar.time);
          }else safeRepaint();
        }
        try{
          if(CH.ema){
            const e9=emaPts(CH.lastBars,9),e21=emaPts(CH.lastBars,21);
            if(CH.ema9&&e9.length){if(e9.length<=2)CH.ema9.setData(e9);else CH.ema9.update(e9[e9.length-1])}
            if(CH.ema21&&e21.length){if(e21.length<=2)CH.ema21.setData(e21);else CH.ema21.update(e21[e21.length-1])}
          }
        }catch(e){}
        CH.lastT=CH.lastBars[CH.lastBars.length-1].t;CH.lastBarUp=bar.close>=bar.open;
        paintLegend(bar,null);
      }
    }
    xsSetQuote((j&&j.mint)||(CH.coin&&CH.coin.mint),px,{src:'tick',mc:j&&j.mc});
    syncLivePrice();try{syncTape()}catch(e){}try{paintCountdown()}catch(e){}
  }
  paintTokenLive(j);
  try{if(j.sol_usd&&typeof paintSol==='function')paintSol(j.sol_usd)}catch(e){}
  try{window.paperOnTick&&window.paperOnTick(j)}catch(e){}
}
/* full, sorted repaint that keeps the user's pan/zoom (used when an incremental update would go backwards in time) */
function safeRepaint(){
  let r=null;try{r=CH.chart&&CH.chart.timeScale().getVisibleLogicalRange()}catch(e){}
  try{pushBars(CH.lastBars)}catch(e){}
  try{if(r&&!CH.fit)CH.chart.timeScale().setVisibleLogicalRange(r)}catch(e){}
}
function paintTokenLive(j){
  if(!j)return;
  const pxEl=document.getElementById('tkPxVal');
  if(pxEl&&j.px){const t=fmtNum(j.px);pxEl.textContent=t==='—'?t:'$'+t}
  const mcEl=document.getElementById('tkMcVal');
  if(mcEl&&j.mc!=null&&typeof usd==='function')mcEl.textContent=usd(j.mc);
  else if(mcEl&&j.mc!=null)mcEl.textContent='$'+fmtCompact(j.mc);
}
if(typeof document!=='undefined'){
  document.addEventListener('xstape',()=>{try{syncTape()}catch(e){}});
  /* axiom-pro: a phone waking up, a tab coming back, or the network returning restarts live ticks AND pulls fresh candles
     at once (it used to wait for the next 15 s timer, and a timer dropped during sleep never came back) */
  const wake=()=>{if(!CH.coin||!CH.chart)return;if(document.visibilityState!=='visible')return;CH.tickBackoff=1000;startLiveTick();
    if(CH.mode==='native'){if(CH.loading&&Date.now()-CH.loadT>12000)CH.loading=false;scheduleRefresh(250)}};
  document.addEventListener('visibilitychange',()=>{
    if(!CH.coin)return;
    if(document.visibilityState==='visible')wake();
    else stopLiveTick();
  });
  window.addEventListener('online',wake);
  window.addEventListener('pageshow',wake);
  window.addEventListener('focus',()=>{if(CH.tickBeat&&Date.now()-CH.tickBeat>5000)wake()});
}
if(typeof module!=='undefined'&&module.exports)module.exports={monoBars,mergeLiveTail,cdLeft,cdText,sparseRange,tfSec,bucketT,CH};
