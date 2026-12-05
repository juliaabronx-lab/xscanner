/* ui29 chrome behaviour: Pulse column ⋯ menus, Paper dock popover, phone tabs + Account sheet,
   drawer close on Esc / scrim / route change, Scanner filter sheet, Quick Buy toggle, nav highlight.
   No network calls; all text set with textContent or escaped values. */
(function(){
  const q=s=>document.querySelector(s), qa=s=>[...document.querySelectorAll(s)];
  const SCAN=['feed','narr','risk','paper','xfeed'];
  function closeMenus(except){
    qa('.col-menu').forEach(m=>{if(m!==except){m.classList.add('hidden');const b=m.parentElement&&m.parentElement.querySelector('[data-colmenu]');if(b)b.setAttribute('aria-expanded','false')}});
    const dm=q('#dockMore');if(dm&&dm!==except){dm.classList.add('hidden');const b=q('#dockMoreBtn');if(b)b.setAttribute('aria-expanded','false')}
    const ac=q('#acctSheet');if(ac&&ac!==except){ac.classList.add('hidden');qa('[data-acct]').forEach(b=>b.setAttribute('aria-expanded','false'))}
  }
  // Pulse column ⋯ menus
  document.addEventListener('click',e=>{
    const t=e.target; if(!t.closest)return;
    const mb=t.closest('[data-colmenu]');
    if(mb){e.preventDefault();e.stopPropagation();const m=mb.parentElement.querySelector('.col-menu');const open=m.classList.contains('hidden');closeMenus(m);m.classList.toggle('hidden',!open);mb.setAttribute('aria-expanded',String(open));if(open){const i=m.querySelector('input');if(i)try{i.focus({preventScroll:true})}catch(_){}}return}
    if(t.closest('[data-colfilt]')){closeMenus();return}  // trader.js opens the filter form
    const db=t.closest('#dockMoreBtn');
    if(db){e.preventDefault();const m=q('#dockMore');const open=m.classList.contains('hidden');closeMenus(m);m.classList.toggle('hidden',!open);db.setAttribute('aria-expanded',String(open));return}
    if(t.closest('#dockMore button')){setTimeout(()=>closeMenus(),0);return}
    const ab=t.closest('[data-acct]');
    if(ab){e.preventDefault();paintAcct();const m=q('#acctSheet');const open=m.classList.contains('hidden');closeMenus(m);m.classList.toggle('hidden',!open);ab.setAttribute('aria-expanded',String(open));return}
    const go=t.closest('[data-go]');
    if(go){e.preventDefault();closeMenus();if(window.show)window.show(go.dataset.go);return}
    const fc=t.closest('[data-focus]');
    if(fc){const el=q(fc.dataset.focus);if(el)el.focus();return}
    const mt=t.closest('#mtabs button[data-v]');
    if(mt){closeMenus();if(window.show)window.show(mt.dataset.v);return}
    const fs=t.closest('#fSheetBtn');
    if(fs){const f=q('#fFilters');const open=!f.classList.contains('open');f.classList.toggle('open',open);fs.setAttribute('aria-expanded',String(open));return}
    if(!t.closest('.col-menu,#dockMore,#acctSheet,#calCard,#itCard'))closeMenus();
  });
  document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;closeMenus();const d=q('#drawer');if(d&&d.classList.contains('open')&&typeof closeDrawer==='function')closeDrawer()});
  // scrim click closes the drawer even if a stale handler was lost
  const sc=q('#scrim');if(sc)sc.addEventListener('click',()=>{if(typeof closeDrawer==='function')closeDrawer()});
  // Account sheet mirrors the header auth box (sync.js fills #authBox)
  function paintAcct(){const box=q('#acctBox'),src=q('#authBox');if(!box||!src)return;
    const a=src.querySelector('a.signin'),u=src.querySelector('a.signup'),n=src.querySelector('.uname');
    box.textContent='';
    if(a){const x=document.createElement('a');x.className='ghost';x.href=a.getAttribute('href');x.textContent='Sign in';box.appendChild(x);
      if(u){const y=document.createElement('a');y.className='ghost';y.href=u.getAttribute('href');y.textContent='Create account';box.appendChild(y)}
      const g=document.createElement('small');g.className='muted';g.style.flexBasis='100%';g.textContent='Optional: Pulse, Scanner and paper trading work as a guest.';box.appendChild(g)}
    else if(n){const s=document.createElement('span');s.className='muted';s.textContent='Signed in as '+n.textContent;box.appendChild(s);
      const o=document.createElement('a');o.className='ghost';o.href='/logout';o.textContent='Sign out';box.appendChild(o)}}
  // nav highlight (Scanner stays on for its sub-tabs), close drawer + menus on every route change
  function navSync(v){
    const key=SCAN.includes(v)?'feed':v;
    qa('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.v===key));
    qa('#mtabs button[data-v]').forEach(b=>b.classList.toggle('on',b.dataset.v===key));
    document.documentElement.dataset.view=v;
  }
  function wrap(){const s=window.show;if(!s||s._uiWrapped)return;
    const w=function(v){closeMenus();try{const d=q('#drawer');if(d&&d.classList.contains('open')&&typeof closeDrawer==='function')closeDrawer()}catch(e){}
      const r=s.apply(this,arguments);try{navSync(v)}catch(e){}return r};
    w._uiWrapped=true;w._paperWrapped=s._paperWrapped;window.show=w}
  addEventListener('hashchange',()=>{const d=q('#drawer');if(d&&d.classList.contains('open')&&typeof closeDrawer==='function')closeDrawer();const h=(location.hash||'').slice(1);if(h)navSync(h)});
  // Quick Buy on cards: desktop shows it on hover; phones only when the user switched it on
  function qbPaint(){let v=null;try{v=localStorage.getItem('xs_pulse_qbuy_v1')}catch(e){}
    document.documentElement.classList.toggle('qb-on',v==='1');
    const c=q('#pQbChk');if(c)c.checked=matchMedia('(hover:none)').matches?v==='1':v!=='0'}
  function qbBind(){const c=q('#pQbChk');if(!c||c.dataset.bound)return;c.dataset.bound='1';
    c.addEventListener('change',()=>{try{localStorage.setItem('xs_pulse_qbuy_v1',c.checked?'1':'0')}catch(e){}
      qbPaint();try{if(typeof bustPulseRows==='function')bustPulseRows();if(typeof renderAll==='function')renderAll()}catch(e){}})}
  function boot(){wrap();qbBind();qbPaint();const h=(location.hash||'').slice(1)||(/^\/token\//.test(location.pathname)?'token':'pulse');navSync(h)}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
  setTimeout(wrap,0);setTimeout(wrap,800);
})();
