/* sec-max: was an inline <script> in login.html (CSP no longer allows inline scripts). Runs in <head> so the
   fx-off class is set before first paint. */
try {
  var _fx = JSON.parse(localStorage.getItem('xs_fx_v1') || '{}');
  if (_fx.motion === false || (matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches))
    document.documentElement.classList.add('fx-off');
} catch (e) {}
