(()=>{
const $=s=>document.querySelector(s);
let csrf='',token='';
const msg=(t,ok)=>{const m=$('#lgMsg');m.textContent=t||'';m.classList.toggle('hidden',!t);m.classList.toggle('ok',!!ok)};
function busy(f,on){const b=f.querySelector('.lg-go');b.disabled=on;b.dataset.t=b.dataset.t||b.textContent;b.textContent=on?'Please wait…':b.dataset.t}
async function status(){const r=await fetch('/api/auth/status',{credentials:'same-origin'});const d=await r.json();csrf=d.csrf||'';return d}
async function post(url,body){
  const r=await fetch(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)});
  const d=await r.json().catch(()=>({}));
  if(d&&typeof d.csrf==='string')csrf=d.csrf;
  if(r.status===403&&d.csrf_failed){await status();d.error='Session refreshed. Please press the button again.'}
  return {r,d}}
// The token arrives in the URL fragment (never sent to the server). A ?token= query is also accepted; either way it is stripped from the address bar.
(()=>{const h=new URLSearchParams((location.hash||'').replace(/^#/,'')),q=new URLSearchParams(location.search);
  token=(h.get('token')||q.get('token')||'').trim();
  if(token)history.replaceState(null,'',location.pathname)})();
document.querySelectorAll('[data-eye]').forEach(b=>b.onclick=()=>{const i=b.previousElementSibling;const show=i.type==='password';i.type=show?'text':'password';b.textContent=show?'Hide':'Show';b.setAttribute('aria-label',show?'Hide password':'Show password')});
if(token){
  $('#formAsk').classList.add('hidden');$('#formNew').classList.remove('hidden');
  $('#lgLead').textContent='Choose a new password for your account. You will be signed out everywhere else.';
  $('#formNew input').focus({preventScroll:true})}
status().then(d=>{if(!d.reset){$('#formAsk').classList.add('hidden');$('#formNew').classList.add('hidden');$('#lgLead').textContent='Password reset by email is not available right now.'}}).catch(()=>msg('Cannot reach the server. Check your connection and reload.'));
$('#formAsk').addEventListener('submit',async e=>{e.preventDefault();const f=e.target;msg('');
  const email=f.email.value.trim();if(!/^[^@\s]+@[^@\s]+\.[^@\s.]{2,}$/.test(email)){msg('Enter the email address of your account.');return}
  busy(f,true);const {d}=await post('/api/auth/forgot',{email}).catch(()=>({d:{error:'Network error. Try again.'}}));busy(f,false);
  if(d.ok){msg(d.message,true);f.classList.add('hidden');$('#lgLead').textContent='Check your inbox.'}else msg(d.error||'Could not send the link.')});
$('#formNew').addEventListener('submit',async e=>{e.preventDefault();const f=e.target;msg('');
  if(f.password.value.length<8){msg('Use at least 8 characters.');return}
  if(f.password.value!==f.again.value){msg('The two passwords do not match.');return}
  busy(f,true);const {d}=await post('/api/auth/reset',{token,new_password:f.password.value}).catch(()=>({d:{error:'Network error. Try again.'}}));busy(f,false);
  if(d.ok){token='';f.reset();f.classList.add('hidden');$('#lgLead').textContent='Done.';msg(d.message,true);$('#lgBack').textContent='Go to sign in'}
  else{msg(d.error||'Could not reset the password.');if(d.field==='token'){f.classList.add('hidden');$('#lgLead').textContent='Request a new link from the sign-in page.';$('#lgBack').textContent='Back to sign in'}}});
})();
