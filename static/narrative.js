// xScanner · Live Coin Narrative & Tweet Attribution (read-only).
// Token page: "Why it's moving" card from /api/narrative/<mint> (memory-only endpoint, independent of /api/lookup).
// Pulse + Scanner cards: one-line pill from a BATCHED /api/narratives/live call (never one fetch per row).
// Every tweet text / handle / name / URL is untrusted: all of it goes through esc(), links must be https x.com/twitter.com.
(function(root){
'use strict';
const ESC={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','`':'&#96;'};
const esc=s=>String(s==null?'':s).replace(/[&<>"'`]/g,c=>ESC[c]);
const HANDLE=/^[A-Za-z0-9_]{1,15}$/;
function xUrl(u){try{const p=new URL(String(u));if(p.protocol!=='https:'||!/^(www\.|mobile\.)?(x|twitter)\.com$/i.test(p.hostname)||p.username||p.password)return null;return p.href}catch(e){return null}}
const k=v=>v==null||!isFinite(v)?'—':v>=1e6?(v/1e6).toFixed(1).replace(/\.0$/,'')+'M':v>=1e3?(v/1e3).toFixed(1).replace(/\.0$/,'')+'K':String(Math.round(v));
const usd=v=>v==null||!isFinite(v)?'—':'$'+k(Math.abs(v));
const pct=v=>v==null||!isFinite(v)?'—':(v>=0?'+':'')+(Math.abs(v)>=10?Math.round(v):v.toFixed(1))+'%';
function ago(ms){if(!ms)return '';const s=Math.max(0,(Date.now()-ms)/1000);return s<60?Math.round(s)+'s ago':s<3600?Math.round(s/60)+'m ago':s<86400?Math.round(s/3600)+'h ago':Math.round(s/86400)+'d ago'}
const ROLE={creator:['Creator','creator'],catalyst:['Catalyst','catalyst'],reaction:['Reaction','reaction'],during:['During move','during'],context:['Earlier','context']};
const handle=h=>HANDLE.test(String(h||''))?String(h):null;
function chip(label,val,cls){return `<span class="nchip${cls?' '+cls:''}"><i>${esc(label)}</i><b>${esc(val)}</b></span>`}
function cls(v){return v==null?'':v>0?'up':v<0?'dn':''}
function chipsHTML(m){
  m=m||{};const c=[];
  c.push(chip('5m',pct(m.pc5),cls(m.pc5)),chip('1h',pct(m.pc1),cls(m.pc1)),chip('24h',pct(m.pc24),cls(m.pc24)),chip('MCap',usd(m.mc)));
  c.push(chip('Buys/Sells 1h',m.b1==null||m.s1==null?'—':`${m.b1}/${m.s1}`,cls(m.net1)));
  c.push(chip('Vol 1h',usd(m.v1)),chip('Holders',m.holders==null?'—':Number(m.holders).toLocaleString()));
  c.push(chip('Dev',m.dev==null?'—':Number(m.dev).toFixed(1)+'%'),chip('Top 10',m.top10==null?'—':Math.round(m.top10)+'%'));
  c.push(chip('Migrated',m.migrated?(m.migrated_age_s!=null?ago(Date.now()-m.migrated_age_s*1000):'yes'):(m.bonding!=null?'curve '+Math.round(m.bonding)+'%':'—')));
  return `<div class="nchips">${c.join('')}</div>`}
function whoHTML(w){
  const h=handle(w.handle),u=xUrl(w.url),r=ROLE[w.role]||ROLE.context,mt=w.metrics||{};
  const who=h?'@'+h:'X post';
  const nm=w.name&&w.name!==w.handle?`<small class="muted">${esc(w.name)}</small>`:'';
  const met=[mt.likes!=null?'♥ '+k(mt.likes):'',mt.reposts!=null?'⟲ '+k(mt.reposts):'',mt.views!=null?'👁 '+k(mt.views):''].filter(Boolean).join(' · ');
  return `<div class="nwho ${esc(r[1])}"><div class="nwh"><b>${esc(who)}</b>${w.verified?'<span class="xver" title="Verified">✔</span>':''}${nm}
   <span class="nrole ${esc(r[1])}">${esc(r[0])}</span>${w.shill?'<span class="nbadge shill" title="Known paid account or templated shill text">Shill</span>':'<span class="nbadge org">Organic</span>'}${w.kol?'<span class="nbadge kol">KOL</span>':''}</div>
   <div class="nmeta muted">${w.followers!=null?esc(k(w.followers))+' followers · ':''}${w.time_myt?esc(w.time_myt):''}${w.created_ms?' · '+esc(ago(w.created_ms)):''}${met?' · '+esc(met):''}</div>
   ${w.excerpt?`<div class="nex">“${esc(w.excerpt)}”</div>`:''}
   ${u?`<a class="nlink" href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">Open on X ↗</a>`:''}</div>`}
function cardHTML(c){
  if(!c)return '<h3>Why it’s moving</h3><div class="skel" style="height:90px"></div>';
  const who=(c.who||[]);
  const x=c.x||{};
  const src=x.live?`X searched ${esc(ago(x.searched_ms))}`:(c.x_pending?'X search queued…':'stored X posts + token links');
  return `<h3>Why it’s moving ${c.catalyst?'<span class="nrole catalyst">Catalyst found</span>':'<span class="nrole context">No clear catalyst</span>'}</h3>
   <p class="nwhy">${(c.sentences||[c.why]).map(s=>esc(s)).join(' ')}</p>
   ${chipsHTML(c.metrics)}
   <h4>Because who</h4>${who.length?who.slice(0,5).map(whoHTML).join(''):'<p class="muted">No X catalyst found.</p>'}
   <p class="muted nfoot">${src} · ${esc(c.n_matched||0)} matching posts${c.n_shill?' ('+esc(c.n_shill)+' paid/templated)':''} · updated ${esc(ago(c.t))}. Facts only from public data; missing values show —. Not financial advice.</p>`}
function pillHTML(p){
  if(!p||!p.s)return '';
  const h=handle(p.h),r=ROLE[p.r]||null;
  const badge=h?`<span class="nbadge ${esc(r?r[1]:'context')}" title="${esc(r?r[0]:'')}">@${esc(h)}${p.f!=null?' · '+esc(k(p.f)):''}${p.ta?' · '+esc(ago(p.ta)):''}</span>`:'';
  return `<span class="npill${p.c?' cat':''}" title="${esc(p.s)}">${esc(p.s)}</span>${badge}`}
// ---- batched pills
const cache=new Map(), want=new Set(); let timer=null, inflight=false;
const TTL=45000;
function slot(m){return `<span class="nslot" data-nm="${esc(m)}">${pill(m)}</span>`}
function pill(m){const e=cache.get(m);if(!e||Date.now()-e.t>TTL)need(m);return e&&e.p?pillHTML(e.p):''}
function need(m){if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(m))return;want.add(m);if(!timer)timer=setTimeout(flush,400)}
async function flush(){
  timer=null;if(inflight||!want.size){return}
  inflight=true;const ms=[...want].slice(0,100);ms.forEach(m=>want.delete(m));
  try{const r=await fetch('/api/narratives/live?mints='+encodeURIComponent(ms.join(',')));if(r.ok){const j=await r.json();const now=Date.now();
      ms.forEach(m=>{const p=(j.pills||{})[m]||null;cache.set(m,{t:now,p});paint(m)})}
    else ms.forEach(m=>cache.set(m,{t:Date.now()-TTL+15000,p:(cache.get(m)||{}).p||null}))}
  catch(e){}
  finally{inflight=false;if(want.size&&!timer)timer=setTimeout(flush,400)}}
function paint(m){const e=cache.get(m);const html=e&&e.p?pillHTML(e.p):'';
  document.querySelectorAll('.nslot[data-nm="'+(root.CSS&&CSS.escape?CSS.escape(m):m)+'"]').forEach(el=>{if(el.innerHTML!==html)el.innerHTML=html})}
// ---- token page card
const T={mint:null,timer:null,seq:0};
async function loadToken(m,seq){
  try{const r=await fetch('/api/narrative/'+encodeURIComponent(m));if(seq!==T.seq)return;const el=document.getElementById('tkNarr');if(!el)return;
    if(!r.ok){el.innerHTML='<h3>Why it’s moving</h3><p class="muted">Narrative unavailable right now.</p>';return}
    const c=await r.json();if(seq!==T.seq)return;el.innerHTML=cardHTML(c);
    if(c.mint)cache.set(c.mint,{t:Date.now(),p:{s:c.short,c:c.catalyst,t:c.t}});
    clearTimeout(T.timer);T.timer=setTimeout(()=>{if(T.mint===m&&seq===T.seq)loadToken(m,seq)},c.x_pending?8000:20000)}
  catch(e){clearTimeout(T.timer);T.timer=setTimeout(()=>{if(T.mint===m&&seq===T.seq)loadToken(m,seq)},10000)}}
function mountToken(m){T.mint=m;T.seq++;clearTimeout(T.timer);const el=document.getElementById('tkNarr');if(el)el.innerHTML=cardHTML(null);loadToken(m,T.seq)}
function leaveToken(){T.mint=null;T.seq++;clearTimeout(T.timer)}
root.XSN={esc,xUrl,cardHTML,pillHTML,chipsHTML,whoHTML,slot,pill,mountToken,leaveToken,_cache:cache,_flush:flush};
})(typeof window!=='undefined'?window:globalThis);
