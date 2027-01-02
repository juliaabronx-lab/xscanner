/* One look for the panel on trading sites and for the portfolio page: dark terminal surfaces, outlined pills, indigo accents. */
/* The looks a person can pick. up, down and ink also colour the PnL card and the marks on the site's chart; bg is the card's own background. */
TD.LOOKS = {
  armory: {name: 'Armory', up: '#b9f227', down: '#ff5a3c', ink: '#14160f', text: '#f1f3e6', page: '#1e2118', bg: '1', font: '"Larp Chakra", "Chakra Petch", sans-serif', files: [['chakra5', 'Larp Chakra', '500'], ['chakra6', 'Larp Chakra', '600'], ['chakra7', 'Larp Chakra', '700']]},
  midnight: {name: 'Midnight', up: '#30d9a0', down: '#f0476f', ink: '#04150f', text: '#eef1fa', page: '#10131e', bg: '2', font: '"Larp Geist", Geist, sans-serif'},
  glass: {name: 'Glass', up: '#3fe0b0', down: '#ff6b8a', ink: '#05211a', text: '#f3fafa', page: '#17514b', bg: 'none', font: '"Larp Onest", Onest, sans-serif', files: [['onest', 'Larp Onest', '100 900']]},
  liquid: {name: 'Liquid glass', up: '#4df0a8', down: '#ff7a90', ink: '#04140d', text: '#ffffff', page: '#2b4a8f', bg: 'none', font: '"Larp Onest", Onest, sans-serif', files: [['onest', 'Larp Onest', '100 900']]},
  neon: {name: 'Neon', up: '#1dffa0', down: '#ff3d6e', up2: '#12d8e8', down2: '#ff8a4c', ink: '#0a0a1f', text: '#ffffff', page: '#12122b', bg: 'none', font: '"Larp Onest", Onest, sans-serif', files: [['onest', 'Larp Onest', '100 900']]},
  classic: {name: 'Classic', up: '#2fe3ac', down: '#ec397a', ink: '#0b0c0f', text: '#fcfcfc', page: '#101114', bg: '6', font: '"Larp Geist", Geist, system-ui, sans-serif'},
};
TD.look = k => TD.LOOKS[k] ? k : 'armory';
TD.CSS = `
.lp{--bg:#101114;--bg2:#0b0c0f;--field:#18181a;--raise:#1d1e24;--line:#22242d;--line2:#2c2e38;--t1:#fcfcfc;--t2:#c8c9d1;--t3:#777a8c;--up:#2fe3ac;--down:#ec397a;--acc:#526fff;--acct:#7f95ff;--warn:#dcc13c;--ink:#0b0c0f;--page:#06070b;--hov:#15161a;--raise2:#2b2e3a;font:500 12px/1.35 "Larp Geist",Geist,Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--t1);font-variant-numeric:tabular-nums;letter-spacing:-.01em;-webkit-font-smoothing:antialiased}
.lp,.lp *{box-sizing:border-box}.lp [hidden]{display:none!important}.lp form{margin:0}.lp button,.lp input,.lp select{font:inherit;color:inherit;margin:0;letter-spacing:inherit}.lp button{cursor:pointer;background:none;border:0;padding:0}.lp button:disabled{opacity:.38;cursor:default}
.lp :focus-visible{outline:1.5px solid var(--acc);outline-offset:1px}.lp .i{width:14px;height:14px;display:block;flex:none}.lp .logo{display:block;flex:none}.lp .sm{width:1em;height:.8em;margin-right:.32em;display:inline-block;vertical-align:-.03em}
.lp .up{color:var(--up)}.lp .down{color:var(--down)}.lp .dim{color:var(--t3)}.lp .warn{color:var(--warn)}
.lp input{width:100%;min-width:0;height:32px;background:var(--field);border:1px solid var(--line);border-radius:6px;padding:0 10px}.lp input:focus{outline:0;border-color:var(--acc)}.lp input::placeholder{color:var(--t3)}.lp input[type=number]{appearance:textfield;-moz-appearance:textfield}.lp input::-webkit-inner-spin-button{display:none}
.lp input[type=checkbox]{appearance:none;width:15px;height:15px;padding:0;border-radius:4px;border:1px solid var(--line2);background:transparent;flex:none;cursor:pointer}.lp input[type=checkbox]:checked{background:var(--acc);border-color:var(--acc);box-shadow:inset 0 0 0 2.5px var(--bg)}
.lp input[type=range]{appearance:none;height:16px;padding:0;border:0;background:linear-gradient(var(--line2),var(--line2)) center/100% 3px no-repeat;cursor:pointer}.lp input[type=range]::-webkit-slider-thumb{appearance:none;width:13px;height:13px;border-radius:50%;background:var(--bg);border:3px solid var(--acc)}
.lp input[type=color]{height:28px;padding:3px;cursor:pointer}
.lp .ib{width:24px;height:24px;border-radius:5px;display:grid;place-items:center;color:var(--t2);flex:none}.lp .ib:hover{background:var(--raise);color:var(--t1)}.lp .ib.on{color:var(--acc)}
.lp .chip{height:22px;border-radius:99px;border:1px solid var(--line2);padding:0 9px;display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--t2);white-space:nowrap}.lp .chip:hover{background:var(--raise)}
.lp .cta{height:36px;width:100%;border-radius:99px;background:var(--acc);color:var(--ink);font-weight:700;font-size:13px}.lp .cta:hover:not(:disabled){filter:brightness(1.1)}.lp .cta.g{background:var(--up)}.lp .cta.r{background:var(--down)}
.lp .btn{height:30px;padding:0 11px;border-radius:6px;background:var(--raise);color:var(--t2);display:inline-flex;align-items:center;gap:7px;white-space:nowrap}.lp .btn:hover:not(:disabled){background:var(--raise2);color:var(--t1)}.lp .btn.on{color:var(--t1);background:var(--raise2)}
.lp .sg{display:flex;border:1px solid var(--line);border-radius:7px;padding:3px;gap:3px}.lp .sg button{flex:1;height:26px;border-radius:5px;color:var(--t2);white-space:nowrap}.lp .sg button:hover{background:var(--raise)}.lp .sg .on{background:color-mix(in srgb,var(--acc) 20%,transparent);color:var(--acct)}.lp .sg .on.g{background:color-mix(in srgb,var(--up) 17%,transparent);color:var(--up)}.lp .sg .on.r{background:color-mix(in srgb,var(--down) 17%,transparent);color:var(--down)}
.lp .empty{padding:26px 14px;text-align:center;color:var(--t3)}.lp .empty b{display:block;color:var(--t1);font-weight:500;margin-bottom:3px}

.lp .ov{position:fixed;inset:0;background:#000000a6;display:grid;place-items:safe center;z-index:5;padding:12px;overflow:auto}
.lp .dlg{background:var(--bg);border:1px solid var(--line2);border-radius:8px;box-shadow:0 24px 80px #000c;overflow:hidden;max-width:100%}
.lp .sh{width:min(700px,calc((100vh - 230px)*1.485));min-width:min(520px,calc(100vw - 24px))}.lp .sh canvas.main{display:block;width:100%;height:auto;background:#05060b}
.lp .bgs{display:flex;gap:8px;padding:8px}.lp .bgs button{flex:1 1 0;max-width:104px;min-width:0;aspect-ratio:1200/808;height:auto;border-radius:5px;overflow:hidden;border:1.5px solid transparent;background:var(--field);color:var(--t3);font-size:11px;display:grid;place-items:center;align-content:center;gap:4px;text-align:center}.lp .bgs button.on{border-color:var(--acc)}.lp .bgs{flex-wrap:nowrap}.lp .bgs button{position:relative}.lp .bgs canvas{width:100%;height:100%;display:block}.lp .bgs span{position:absolute;color:var(--t1);font-size:12px}.lp .bgs .upl{gap:1px;font-size:10.5px;margin-left:auto;border:1px dashed var(--line2)}.lp .bgs .upl:hover{color:var(--t1)}
.lp .acts{display:flex;gap:6px;padding:8px;border-top:1px solid var(--line);flex-wrap:wrap}.lp .sp{flex:1}
.lp .cus{display:grid;grid-template-columns:1.6fr repeat(4,1fr);gap:8px;padding:10px 8px 2px;border-top:1px solid var(--line);align-items:end}.lp .cus label{color:var(--t3);font-size:11px;display:grid;gap:4px}.lp .cus label.c{grid-auto-flow:column;justify-content:start;align-items:center;color:var(--t2);font-size:12px;height:28px;gap:7px}

.lp .cal{width:660px}.lp .ch{display:flex;align-items:center;gap:8px;padding:12px 14px 6px}.lp .ch h2{font:inherit;font-size:14px;margin:0}.lp .ch .m{min-width:104px;text-align:center;font-size:13px}
.lp .ct{padding:2px 14px 8px}.lp .ct>b{font-weight:500;font-size:13px}.lp .split{display:flex;gap:3px;height:2px;margin:7px 0 6px}.lp .split i{border-radius:2px;min-width:3px}.lp .ct p{display:flex;justify-content:space-between;margin:0}
.lp .dw,.lp .dg{display:grid;grid-template-columns:repeat(7,1fr);gap:3px;padding:0 14px}.lp .dw{padding-block:4px 9px;border-bottom:1px solid var(--line);margin-bottom:10px;color:var(--t3);text-align:center;font-size:11px}
.lp .dg button,.lp .dg i{height:62px;border-radius:4px;position:relative;font-size:13px;white-space:nowrap}.lp .dg button{background:transparent;color:var(--t3)}.lp .dg .up{color:var(--up)}.lp .dg .down{color:var(--down)}.lp .dg button:not(:disabled):hover{outline:1px solid currentColor}.lp .dg button:disabled{opacity:1}.lp .dg small{position:absolute;left:6px;top:4px;font-size:10.5px;opacity:.75}.lp .dg .today small{color:var(--acc);opacity:1;font-weight:700}
.lp .cf{display:flex;justify-content:space-between;align-items:center;padding:12px 14px 14px;gap:10px}.lp .wm{display:flex;gap:7px;align-items:center;font-size:15px;letter-spacing:.02em}.lp .wm small{font-size:10px;color:var(--t2)}
/* ---- looks. Each one is a set of colours plus a few shapes; .nu is the newer layout that all of them share except Classic. */
.t-armory{--bg:#1e2118;--bg2:#181a12;--field:#15170f;--raise:#303427;--raise2:#3c4131;--hov:#262a1e;--line:#2d3124;--line2:#454b38;--t1:#f1f3e6;--t2:#b9bea7;--t3:#8f957f;--up:#b9f227;--down:#ff5a3c;--acc:#b9f227;--acct:#d3ff5c;--ink:#14160f;--page:#13150f;--bb:#3a4420;--bt:#d3ff5c;--sb:#47271c;--st:#ff9b85;--tile:#292d20;font-family:"Larp Chakra","Chakra Petch",sans-serif;letter-spacing:0;font-size:12.5px}
.t-midnight{--bg:#10131e;--bg2:#0c0f18;--field:#0b0e17;--raise:#1d2233;--raise2:#293047;--hov:#161a28;--line:#1f2436;--line2:#2c344c;--t1:#eef1fa;--t2:#a8b0c7;--t3:#7f88a5;--up:#30d9a0;--down:#f0476f;--acc:#6d86ff;--acct:#a5b4ff;--ink:#04150f;--page:#080a11;--bb:#15332f;--bt:#4ff0b9;--sb:#331a2a;--st:#ff7e9d;--tile:transparent}
.t-glass{--bg:#1a2a2fe0;--bg2:#ffffff0a;--field:#00000038;--raise:#ffffff1a;--raise2:#ffffff2b;--hov:#ffffff0f;--line:#ffffff14;--line2:#ffffff29;--t1:#f3fafa;--t2:#bccfd1;--t3:#93a9ac;--up:#3fe0b0;--down:#ff6b8a;--acc:#3fe0b0;--acct:#8ff5d6;--ink:#05211a;--page:#0b1518;--bb:#ffffff17;--bt:#f3fafa;--sb:#ff6b8a2b;--st:#ffb0c0;--tile:transparent;font-family:"Larp Onest",Onest,sans-serif}
/* liquid glass: clear, bright along the rim, and it bends what is behind it (TD.lens). .gl is the same glass on the trade card, which keeps its own colours and layout. */
.t-liquid,.gl{--bg:#0d141c85;--bg2:#ffffff0d;--field:#0000003d;--raise:#ffffff1f;--raise2:#ffffff36;--hov:#ffffff12;--line:#ffffff1c;--line2:#ffffff3d;--t1:#fff;--t2:#dde6ee;--t3:#b3c0cc}
.t-liquid{--up:#4df0a8;--down:#ff7a90;--acc:#8ccbff;--acct:#c4e3ff;--ink:#04140d;--page:#070b14;--tile:transparent;font-family:"Larp Onest",Onest,sans-serif}
:is(.t-liquid :is(.p,.bar,.dlg,.toast),.gl .p){backdrop-filter:blur(10px) saturate(1.7) brightness(.92);background:linear-gradient(140deg,#ffffff2e,#ffffff08 32%,#ffffff00 62%,#ffffff1c) var(--bg);border-color:#ffffff47;box-shadow:0 22px 60px #0009,inset 1.5px 1.5px 1px -.5px #ffffff8c,inset -1.5px -1.5px 1px -.5px #ffffff4d,inset 0 0 22px #ffffff12}
.t-liquid :is(.dlg,.card,.list){border-radius:26px}.t-liquid .lc{border-radius:20px;border-color:#ffffff47;box-shadow:0 22px 60px #0009}.t-liquid :is(.bar,.btn,.toast,.cta){border-radius:99px}.t-liquid .pic{border-radius:50%}.t-liquid .dlg{--bg:#0d141cb0}.gl .p{border-radius:18px;--bg:#0d141ca8}.gl .gd button{background:#0000002e}:is(.t-liquid,.gl) select option{background:#18222d}
/* neon: dark navy with a lit two-colour edge. .ne is the same light on the trade card. Buy stays green and sell stays red. */
.t-neon,.ne{--bg:#12122b;--bg2:#0e0e24;--field:#0b0b1e;--raise:#23234a;--raise2:#30305f;--hov:#191938;--line:#26264d;--line2:#3a3a70;--t1:#fff;--t2:#c9c9ee;--t3:#9494c4;--up:#1dffa0;--down:#ff3d6e;--acc:#22c8ff;--acct:#7fe3ff;--ink:#0a0a1f;--page:#0b0b1c;--tile:transparent;--tube:linear-gradient(125deg,#00f0ff,#2b6bff 30%,#8a2cff 62%,#ff00e5)}
.t-neon{font-family:"Larp Onest",Onest,sans-serif}
:is(.t-neon :is(.p,.bar,.dlg,.toast),.ne .p){border:1.5px solid transparent;background:linear-gradient(var(--bg),var(--bg)) padding-box,var(--tube) border-box;box-shadow:0 0 7px #22c8ff73,0 0 30px #8a2cff6b,0 16px 44px #000a}.t-neon .lc{border-color:#8a2cff;box-shadow:0 0 7px #22c8ff73,0 0 30px #8a2cff6b,0 16px 44px #000a}
.t-neon :is(.dlg,.card,.list,.lc){border-radius:18px}.ne .p{border-radius:14px}.t-neon :is(.bar,.btn,.toast,.cta){border-radius:99px}.t-neon .cta{background:linear-gradient(90deg,#00e5ff,#2f7bff)}.t-neon .dg .up,.t-neon .dg .down{text-shadow:0 0 10px currentColor}
.lp.ne .gd button{text-shadow:0 0 9px currentColor;border-color:currentColor}.lp.ne .gd .gb{background:linear-gradient(90deg,#1dffa02e,#12d8e82e);box-shadow:0 0 9px #1dffa04d}.lp.ne .gd .gs{background:linear-gradient(90deg,#ff3d6e33,#ff8a4c26);box-shadow:0 0 9px #ff3d6e4d}.lp.ne .gd .gb:hover:not(:disabled){background:linear-gradient(90deg,#1dffa066,#12d8e866)}.lp.ne .gd .gs:hover:not(:disabled){background:linear-gradient(90deg,#ff3d6e70,#ff8a4c5c)}
.t-armory,.t-armory *{border-radius:0!important}
.lp.t-armory :is(.p,.bar,.lc,.dlg,.card,.list,.toast,.gd button,.gd input,.cta,.btn,.pic,.quick,.pill,.lookb),.t-armory dialog{--k:14px;border:0;clip-path:polygon(var(--k) 0,100% 0,100% calc(100% - var(--k)),calc(100% - var(--k)) 100%,0 100%,0 var(--k))}.t-armory :is(.gd button,.gd input,.btn,.toast,.cta,.quick){--k:8px}.t-armory :is(.pic,.pill){--k:5px}
.t-armory :is(.gd button,.gd input,.cta,.btn,.pill,.lookb):focus-visible{outline-offset:-3px;outline-color:currentColor}.t-armory .pill{background:var(--sb);color:var(--st)}.t-armory .pill.n{background:var(--raise);color:var(--t2)}.t-armory .gd input{border:0;background:var(--field)}
.t-midnight :is(.p,.dlg,.card,.list,.lc,.bar){border-radius:14px}.lp.t-midnight :is(.gd button,.gd input,.cta,.btn){border-radius:9px}
.t-glass :is(.p,.dlg,.card,.list,.lc){border-radius:24px}.t-glass .bar,.t-glass .btn,.t-glass .toast{border-radius:99px}.t-glass :is(.p,.bar,.dlg,.toast){backdrop-filter:blur(26px) saturate(1.5);box-shadow:0 30px 70px #0009,inset 0 1px 0 #ffffff24}.t-glass .dlg{--bg:#1a2a2ff5}.t-glass .pic{border-radius:50%}.t-glass select option{background:#1a2a2f}.t-glass .lc{border-radius:18px}
.lp .rz{position:absolute;right:0;bottom:0;width:16px;height:16px;cursor:nwse-resize;touch-action:none;z-index:2;background:linear-gradient(135deg,transparent 55%,var(--t3) 55% 62%,transparent 62% 74%,var(--t3) 74% 81%,transparent 81%);opacity:.55}.lp .rz:hover,.lp .rz:focus-visible{opacity:1}
.lp .dlg>.rz{right:6px;bottom:6px}.lp .sh{position:relative}.lp .sh .acts{padding-right:26px}
.lp button{transition:background-color .12s,color .12s,border-color .12s,transform .09s,opacity .12s,scale .6s linear(0,0.355,0.801,1.151,1.32,1.318,1.207,1.067,0.955,0.899,0.899,0.933,0.978,1.014,1.032,1.032,1.021,1.007,0.996,0.99,0.99,0.993,0.998,1.001,1)}.lp :is(.cta,.btn,.pill,.chip,.ib):active:not(:disabled){transform:scale(.95)}
@keyframes lp-in{from{opacity:0}}@keyframes lp-rise{from{opacity:0;translate:0 10px;scale:.975}}@keyframes lp-drop{from{opacity:0;transform:translateY(-10px)}}@keyframes lp-land{from{transform:scaleX(0)}}
.lp .ov{animation:lp-in .12s ease-out}.lp .ov>.dlg{animation:lp-rise .17s cubic-bezier(.2,.8,.3,1)}.lp .toast{animation:lp-drop .16s cubic-bezier(.2,.8,.3,1)}
/* the bounce: a button gives way under the press and springs back, windows and messages spring in */
.lp.bo button:active:not(:disabled,.rz,.quick){transform:none!important}.lp.bo button:active:not(:disabled,.rz){scale:.9;transition-duration:.12s,.12s,.12s,0s,.12s,.07s}.lp.bo :is(.ft,.cta,.lookb):active:not(:disabled){scale:.965}
.bo .ov>.dlg{animation:lp-pop .46s linear(0,.22 6%,.58 13%,.9 21%,1.07 29%,1.12 36%,1.09 44%,1.02 54%,.985 63%,.98 69%,.995 81%,1.003 90%,1)}.bo .toast{animation:lp-slam .46s linear(0,.22 6%,.58 13%,.9 21%,1.07 29%,1.12 36%,1.09 44%,1.02 54%,.985 63%,.98 69%,.995 81%,1.003 90%,1)}@keyframes lp-pop{from{opacity:0;scale:.9}}@keyframes lp-slam{from{opacity:0;transform:translateY(-22px) scale(.92)}}
@media(max-width:560px){.lp .dg button,.lp .dg i{height:48px;font-size:10.5px}.lp .dg .sm{display:none}.lp .cus{grid-template-columns:1fr 1fr}.lp .bgs{flex-wrap:wrap}.lp .bgs button{flex:0 0 72px}.lp .ch{flex-wrap:wrap}}
@media(prefers-reduced-motion:reduce){.lp *{transition:none!important;animation:none!important}}
`;
/** A card's own little bounce, played on top of wherever it stands. k is the size it springs back from. */
TD.bump = (el, k = .975) => {
  if (!el?.animate || el.hidden || matchMedia('(prefers-reduced-motion:reduce)').matches) return; TD.still(el);
  const x = (el._w ?? el.offsetWidth) / 2, y = (el._h2 ?? el.offsetHeight) / 2; el._bump = el.animate([{transform: `translate(${x}px,${y}px) scale(${k}) translate(${-x}px,${-y}px)`}, {transform: 'translate(0,0) scale(1) translate(0,0)'}], {duration: 460, easing: 'linear(0,.22 6%,.58 13%,.9 21%,1.07 29%,1.12 36%,1.09 44%,1.02 54%,.985 63%,.98 69%,.995 81%,1.003 90%,1)', composite: 'add'});
};
TD.still = el => { el._bump?.cancel(); el._bump = null };
/** A tap felt in the trackpad, on browsers that offer it. Chrome doesn't yet (Jan 2027, WICG web-haptics), and then this does nothing. */
TD.tap = () => { try { navigator.playHaptics?.('tick') } catch {} };
/* Liquid glass bends the page behind it along its rim. The bend is a small picture as big as the card: red moves a point sideways, green up or down,
   grey leaves it. Where a site refuses the picture, plain grey is left under it and the card is ordinary clear glass. */
(() => {
  const NS = 'http://www.w3.org/2000/svg', make = (n, a, kids = []) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e };
  let count = 0;
  function map(w, h, r, rim) {
    const q = 2, W = Math.ceil(w / q), H = Math.ceil(h / q), c = new OffscreenCanvas(W, H), x = c.getContext('2d'), im = x.createImageData(W, H), d = im.data;
    for (let j = 0, i = 0; j < H; j++) for (let k = 0; k < W; k++, i += 4) {
      const px = (k + .5) * q - w / 2, py = (j + .5) * q - h / 2, ax = Math.abs(px) - w / 2 + r, ay = Math.abs(py) - h / 2 + r, mx = Math.max(ax, 0), my = Math.max(ay, 0), l = Math.hypot(mx, my), deep = r - l - Math.min(Math.max(ax, ay), 0);
      let nx = 0, ny = 0; if (l) { nx = mx / l; ny = my / l } else if (ax > ay) nx = 1; else ny = 1;
      const t = Math.max(0, 1 - deep / rim), b = t * t * (3 - 2 * t) * t; d[i] = 128 - Math.sign(px) * nx * b * 127; d[i + 1] = 128 - Math.sign(py) * ny * b * 127; d[i + 2] = 128; d[i + 3] = 255;
    }
    x.putImageData(im, 0, 0); return c;
  }
  /** Keep el's glass bent for as long as it is there. home is where the filter itself lives: the same screen as el. */
  TD.lens = (el, home) => {
    if (el._lens) return; const id = 'lens' + ++count, all = {x: 0, y: 0}, pic = make('feImage', {...all, result: 'p', preserveAspectRatio: 'none'}), bend = make('feDisplacementMap', {in: 'SourceGraphic', in2: 'm', xChannelSelector: 'R', yChannelSelector: 'G'});
    const f = make('filter', {id, ...all, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB'}, [make('feFlood', {'flood-color': 'rgb(128,128,128)', result: 'g'}), pic, make('feMerge', {result: 'm'}, [make('feMergeNode', {in: 'g'}), make('feMergeNode', {in: 'p'})]), bend]), svg = make('svg', {width: 0, height: 0, 'aria-hidden': 'true'}, [f]); svg.style.position = 'absolute'; home.append(svg);
    let w = 0, h = 0, turn = 0;
    const fit = async () => {
      const a = el.offsetWidth, b = el.offsetHeight; if (!a || !b || (a === w && b === h)) return; w = a; h = b; const n = ++turn, rim = Math.min(26, h / 2), r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2, w / 2);
      const u = await new Promise(async ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(await map(w, h, r, rim).convertToBlob()) }); if (n !== turn || !el._lens) return;
      for (const e of [f, pic]) { e.setAttribute('width', w); e.setAttribute('height', h) } pic.setAttribute('href', u); bend.setAttribute('scale', rim * 2.2); el.style.backdropFilter = `blur(2px) url(#${id}) blur(${el.matches('.bar') ? 3 : 8}px) saturate(1.7) brightness(.92)`;
    }, ro = new ResizeObserver(fit); ro.observe(el);
    el._lens = () => { ro.disconnect(); svg.remove(); el._lens = null; el.style.backdropFilter = '' };
  };
})();
