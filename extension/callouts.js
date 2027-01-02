/* Connecting GMGN. Its free key is made on GMGN's site by the person themselves and pasted here, on a page of the extension, so no trading site can see it. */
'use strict';
const {ask, esc, BRAND, Cards} = TD, $ = s => document.querySelector(s), sheet = new CSSStyleSheet(), MAKE = 'https://gmgn.ai/ai/generateapi', HOSTS = {origins: ['https://openapi.gmgn.ai/*']};
sheet.replaceSync(TD.CSS); document.adoptedStyleSheets = [sheet];
chrome.storage.local.get('ui').then(d => { const look = TD.look(d.ui?.theme); document.body.className = `lp t-${look}`; Cards.font(look) });
/* GMGN asks for a public key before it makes an API key. Only trading needs the private half, so that half is never kept: a key made here can only read. */
async function publicKey() {
  const k = await crypto.subtle.generateKey({name: 'Ed25519'}, false, ['sign', 'verify']), b = new Uint8Array(await crypto.subtle.exportKey('spki', k.publicKey));
  return `-----BEGIN PUBLIC KEY-----\n${btoa(String.fromCharCode(...b))}\n-----END PUBLIC KEY-----\n`;
}
const say = (t, c = '') => { const e = $('.say'); e.textContent = t; e.className = 'say ' + c };
async function draw(done) {
  const {key} = await ask('callsKey', {});
  $('#main').innerHTML = key || done ? `<h1>GMGN is connected</h1><p>Callouts show in ${BRAND} at the side of your trading page. You can close this window.</p><p class="say" role="status"></p><button type="button" class="btn" id="off">Disconnect</button>`
    : `<h1>Connect GMGN</h1><p>Callouts come from GMGN, which gives everyone a free key to read them.</p><ol>
      <li><b>1. Make your key on GMGN</b><p>Sign in there first. GMGN may ask you to set up 2-step verification before it gives a key. The form already has a public key in it: leave that as it is, leave any trading option off, and create the key. GMGN then shows your new <b class="in">API key</b>, which usually starts with gmgn_. Copy that one.</p><button type="button" class="btn" id="make">Open GMGN</button></li>
      <li><b>2. Paste the API key here</b><p>Chrome then asks whether ${BRAND} may read from GMGN's API.</p><form><input type="password" id="key" autocomplete="off" spellcheck="false" aria-label="GMGN API key" placeholder="GMGN API key"><button class="cta">Connect</button></form></li></ol><p class="say" role="status"></p><p class="note">The key stays in this browser, goes only to GMGN, and is left out of backups.</p>`;
}
document.addEventListener('click', async e => {
  if (e.target.id === 'make') { const q = await publicKey().then(k => '?pbk=' + encodeURIComponent(k), () => ''); chrome.tabs.create({url: MAKE + q}) }
  if (e.target.id === 'off') { await ask('callsKey', {key: ''}); await chrome.permissions.remove(HOSTS).catch(() => {}); draw() }
});
/** What is wrong with a pasted text, or nothing. The form on GMGN shows a public key before it gives the API key, so that one is easy to copy by mistake. */
const wrong = s => /PRIVATE KEY/i.test(s) ? `That is a private key. Never share it with anyone. ${BRAND} needs the API key instead.`
  : /PUBLIC KEY|^MCowBQYDK2Vw/i.test(s) ? "That is the public key from GMGN's form. Create the key there first, then copy the API key GMGN shows you."
  : /^https?:/i.test(s) ? 'That is a link. Copy the API key itself from GMGN.' : '';
document.addEventListener('input', e => { if (e.target.id !== 'key') return; const no = wrong(e.target.value.trim()); if (no) e.target.value = ''; say(no, no ? 'down' : '') });
document.addEventListener('submit', async e => {
  e.preventDefault(); const key = $('#key').value.trim(), b = $('.cta'); if (!/^[\x21-\x7e]{8,300}$/.test(key)) return say('Paste the API key from GMGN first. It has no spaces in it.', 'down');
  // asked first: Chrome shows its question only straight after a click
  if (!await chrome.permissions.request(HOSTS).catch(() => false)) return say('Chrome needs your yes to read from GMGN. Press Connect again.', 'down');
  b.disabled = true; say('Checking the key…'); try { await ask('callsKey', {key}); draw(true) } catch (x) { say(x.message, 'down'); b.disabled = false }
});
draw();
