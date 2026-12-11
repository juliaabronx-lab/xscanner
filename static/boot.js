/* sec-max: replaces the inline script in index.html and every inline event-handler attribute so the CSP can drop 'unsafe-inline'
   from script-src. Loaded first, as a classic script. No secrets, no network. */
window.__h0 = location.hash;

/* Broken token logos. Error events do not bubble, so listen in the capture phase on the document.
   data-onerr="hide"   -> hide the image
   data-onerr="remove" -> remove the image
   data-onerr="fb"     -> retry data-fb once, then the letter avatar data-av, then hide */
document.addEventListener('error', function (e) {
  var t = e.target;
  if (!t || t.tagName !== 'IMG') return;
  var m = t.getAttribute('data-onerr');
  if (!m) return;
  if (m === 'hide') t.style.visibility = 'hidden';
  else if (m === 'remove') t.remove();
  else if (m === 'fb') {
    if (!t.dataset.f) { t.dataset.f = '1'; t.src = t.dataset.fb; }
    else if (t.dataset.f === '1') { t.dataset.f = '2'; t.src = t.dataset.av; }
    else t.style.visibility = 'hidden';
  }
}, true);

/* Click actions that used to be inline click-handler attributes inside generated HTML. */
document.addEventListener('click', function (e) {
  var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
  if (!el) return;
  var act = el.getAttribute('data-act');
  if (act === 'copy-ca') { if (typeof copyCa === 'function') copyCa(el.dataset.cp, el); }
  else if (act === 'open-token-drawer') {
    if (window.openToken) { e.preventDefault(); if (typeof closeDrawer === 'function') closeDrawer(); window.openToken(el.dataset.m); }
  }
  else if (act === 'open-token') { if (window.openToken) { e.preventDefault(); window.openToken(el.dataset.m); } }
  else if (act === 'chart-dex') { e.preventDefault(); if (typeof setMode === 'function') setMode('dex'); }
  else if (act === 'goto-pulse') {
    e.preventDefault(); location.hash = 'pulse'; history.pushState({}, '', '/#pulse');
    if (typeof show === 'function') show('pulse');
  }
});
