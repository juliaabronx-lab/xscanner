// xScanner low-latency stream client (vanilla JS, no framework). One WebSocket to /ws/stream.
// - ws.onmessage NEVER touches the DOM: frames are parsed and merged into in-memory Maps (latest tick per mint wins).
// - One requestAnimationFrame loop flushes the buffers at most every FRAME_MS (~30-60 fps), then runs direct DOM
//   updates (textContent + flash classes, live age timers) instead of rebuilding innerHTML.
// - Auto-reconnect with exponential backoff + jitter; reconnects at once on 'online' / tab becoming visible.
// - Live latency readout: Date.now() - frame.e (server emit time, epoch ms) and a ping/pong round trip.
// Read-only market data. Paper trading stays a simulation; nothing here can sign or trade.
(function(){
'use strict';
const FRAME_MS=1000/60;                 // flush cap; ages/flashes still render at display rate
const S={ws:null,state:'idle',tries:0,timer:null,want:new Set(),handlers:{},
  ticks:new Map(),          // mint -> [mint,px,mc,vol,ts]  (coalesced: only the newest per frame)
  queue:[],                 // structural frames (pulse deltas, trades, new launches) in arrival order
  lat:{last:null,avg:null,rtt:null,n:0},lastFlush:0,raf:0,ageSel:'[data-created-at]',ageFmt:null,hb:15,lastRx:0,watch:0,closedByUs:false};

function url(){const p=location.protocol==='https:'?'wss:':'ws:';return p+'//'+location.host+'/ws/stream'}
function on(type,fn){(S.handlers[type]=S.handlers[type]||[]).push(fn);return ()=>{S.handlers[type]=(S.handlers[type]||[]).filter(f=>f!==fn)}}
function emit(type,a,b){const hs=S.handlers[type];if(!hs)return;for(const f of hs){try{f(a,b)}catch(e){console.error('stream handler',type,e)}}}
function setState(st){if(S.state===st)return;S.state=st;emit('state',st)}
function send(o){try{if(S.ws&&S.ws.readyState===1){S.ws.send(JSON.stringify(o));return true}}catch(e){}return false}

function connect(){
  if(!('WebSocket' in window))return setState('unsupported');
  if(S.ws&&(S.ws.readyState===0||S.ws.readyState===1))return;
  clearTimeout(S.timer);S.closedByUs=false;setState(S.tries?'reconnecting':'connecting');
  let ws;try{ws=S.ws=new WebSocket(url())}catch(e){return schedule()}
  ws.onopen=()=>{S.tries=0;S.lastRx=Date.now();setState('open');if(S.want.size)send({op:'sub',topics:[...S.want]})};
  ws.onmessage=ev=>{                     // buffer only: no DOM work in here
    S.lastRx=Date.now();let f;try{f=JSON.parse(ev.data)}catch(e){return}
    if(f.e){const l=S.lastRx-f.e;S.lat.last=l;S.lat.avg=S.lat.avg==null?l:S.lat.avg*0.9+l*0.1;S.lat.n++}
    switch(f.t){
      case 'ping':send({op:'pong',e:f.e});return;
      case 'pong':if(f.c)S.lat.rtt=Date.now()-f.c;return;
      case 'hello':if(f.d&&f.d.hb)S.hb=f.d.hb;return;
      case 'tick':S.ticks.set(f.d[0],f.d);break;
      case 'ticks':for(const d of f.d||[])S.ticks.set(d[0],d);break;
      default:S.queue.push(f);if(S.queue.length>500)S.queue.splice(0,S.queue.length-500)}
    kick()};
  ws.onclose=()=>{if(S.ws===ws)S.ws=null;if(S.closedByUs){setState('closed');return}setState('reconnecting');schedule()};
  ws.onerror=()=>{try{ws.close()}catch(e){}};
}
function schedule(){
  clearTimeout(S.timer);if(document.hidden||navigator.onLine===false)return;   // resumes on visibilitychange / online
  const base=Math.min(30000,500*Math.pow(2,S.tries++));const d=base/2+Math.random()*base/2;   // exp backoff, 50-100% jitter
  S.timer=setTimeout(connect,d)}
function close(){S.closedByUs=true;clearTimeout(S.timer);if(S.ws){try{S.ws.close(1000)}catch(e){}S.ws=null}}
function subscribe(topics){for(const t of topics)S.want.add(t);if(!send({op:'sub',topics}))connect()}
function unsubscribe(topics){for(const t of topics)S.want.delete(t);send({op:'unsub',topics})}

// silent socket watchdog: no frame for 2.5 heartbeats -> force a reconnect (proxy dropped us without a close frame)
function watchdog(){if(S.ws&&S.ws.readyState===1&&Date.now()-S.lastRx>S.hb*2500){try{S.ws.close()}catch(e){}}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&S.want.size&&!S.closedByUs){S.tries=0;connect()}});
window.addEventListener('online',()=>{if(S.want.size&&!S.closedByUs){S.tries=0;connect()}});
window.addEventListener('offline',()=>setState('offline'));

// ---- the one rAF loop
function kick(){if(!S.raf)S.raf=requestAnimationFrame(frame)}
function frame(ts){
  S.raf=0;
  if(ts-S.lastFlush<FRAME_MS-1){kick();return}
  S.lastFlush=ts;
  if(S.queue.length){const q=S.queue;S.queue=[];for(const f of q)emit(f.t,f.d,f)}
  if(S.ticks.size){const t=S.ticks;S.ticks=new Map();emit('ticks',t)}
  ages(ts);
  emit('frame',ts);
  if(S.queue.length||S.ticks.size||S.ageOn)kick()}

// ---- live age timers: every [data-created-at] (epoch ms or s) gets textContent updated in rAF, only when the text changes
function fmtAge(ms){if(ms<0)ms=0;if(ms<1000)return Math.round(ms/10)*10+'ms';const s=ms/1000;if(s<10)return s.toFixed(1)+'s';if(s<60)return Math.floor(s)+'s';
  const m=s/60;if(m<60)return Math.floor(m)+'m';const h=m/60;if(h<24)return Math.floor(h)+'h';return Math.floor(h/24)+'d'}
let ageLast=0;
function ages(ts){if(!S.ageOn||document.hidden)return;
  // sub-second precision only matters for very young rows; re-scan at most every 50ms
  if(ts-ageLast<50)return;ageLast=ts;const now=Date.now(),fmt=S.ageFmt||fmtAge;
  const els=document.querySelectorAll(S.ageSel);
  for(let i=0;i<els.length;i++){const el=els[i];let c=+el.dataset.createdAt;if(!c)continue;if(c<1e12)c*=1000;
    const age=now-c;if(age>60000&&el._ageT&&ts-el._ageT<1000)continue;   // older than a minute: once a second is enough
    const t=fmt(age);if(el._age!==t){el.textContent=t;el._age=t}el._ageT=ts}}
function startAges(sel,fmt){if(sel)S.ageSel=sel;if(fmt)S.ageFmt=fmt;S.ageOn=true;kick()}
function stopAges(){S.ageOn=false}

// ---- direct DOM helpers
function setText(el,t){if(el&&el.textContent!==t)el.textContent=t}
function flash(el,up){if(!el)return;el.classList.remove('fl-up','fl-dn');void el.offsetWidth;el.classList.add(up?'fl-up':'fl-dn')}

// ---- capped list (windowing): mount only the first `cap` items, grow by `step` when a sentinel near the end scrolls in
function capList(listEl,{cap=40,step=40,onGrow}={}){
  const st={cap,step,io:null,sent:null};
  if('IntersectionObserver' in window){
    st.sent=document.createElement('div');st.sent.className='xs-cap-sentinel';st.sent.setAttribute('aria-hidden','true');st.sent.style.cssText='height:1px';
    st.io=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){st.cap+=st.step;onGrow&&onGrow(st.cap)}},{root:null,rootMargin:'600px 0px'})}
  st.place=total=>{if(!st.sent)return;if(total>st.cap){listEl.appendChild(st.sent);st.io.observe(st.sent)}else{st.io.unobserve(st.sent);st.sent.remove()}};
  st.reset=()=>{st.cap=cap};
  return st}

setInterval(watchdog,5000);
window.XSStream={connect,close,subscribe,unsubscribe,on,send,state:()=>S.state,latency:()=>({...S.lat}),
  startAges,stopAges,fmtAge,setText,flash,capList,kick,
  ping:()=>send({op:'ping',c:Date.now()}),supported:()=>'WebSocket' in window,_S:S};
})();
