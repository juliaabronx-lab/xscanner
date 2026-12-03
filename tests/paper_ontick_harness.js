// Minimal DOM harness: prove paperOnTick closes over PB and updates #itSpot in the same turn.
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'static', 'paper.js'), 'utf8');

const close = src.lastIndexOf('})();');
const tick = src.indexOf('window.paperOnTick=function');
if (tick < 0 || tick > close) {
  throw new Error('paperOnTick is declared outside the paper.js IIFE');
}

function el(id, extras) {
  const classSet = new Set();
  const node = {
    id, style: {}, hidden: false, textContent: '', innerHTML: '',
    className: '', dataset: {}, children: [],
    classList: {
      add(c) { classSet.add(c); node.className = [...classSet].join(' '); },
      remove(c) { classSet.delete(c); node.className = [...classSet].join(' '); },
      toggle(c, on) {
        if (on === false) classSet.delete(c);
        else if (on === true) classSet.add(c);
        else if (classSet.has(c)) classSet.delete(c);
        else classSet.add(c);
        node.className = [...classSet].join(' ');
      },
      contains(c) { return classSet.has(c); },
    },
    setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 400, top: 300, right: 690, bottom: 620, width: 290, height: 320, x: 400, y: 300 }; },
    offsetWidth: 290, offsetHeight: 320,
    appendChild(c) { node.children.push(c); return c; },
    closest() { return null; },
  };
  Object.assign(node, extras || {});
  return node;
}

const byId = {};
const itSpot = el('itSpot');
itSpot.textContent = 'STALE';
byId.itSpot = itSpot;
const itCard = el('itCard');
itCard.classList.remove('hidden');
byId.itCard = itCard;

const documentElement = { dataset: { view: 'token' }, style: {} };
const body = el('body');
body.appendChild = (c) => { if (c && c.id) byId[c.id] = c; return c; };

const document = {
  readyState: 'loading',
  documentElement,
  body,
  getElementById(id) { return byId[id] || null; },
  querySelector(sel) {
    if (sel === 'meta[name="xs-csrf"]') return { content: 'test-csrf' };
    if (sel === '.chartcard' || sel === '#chWrap') {
      return { getBoundingClientRect() { return { left: 40, top: 80, right: 800, bottom: 600, width: 760, height: 520 }; } };
    }
    return byId[sel.replace('#', '')] || null;
  },
  querySelectorAll() { return []; },
  addEventListener() {},
  createElement(tag) { return el(tag); },
};

const store = {};
const localStorage = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem(k, v) { store[k] = String(v); },
  removeItem(k) { delete store[k]; },
};

const windowObj = {
  document, localStorage,
  matchMedia(q) { return { matches: /max-width:700px/.test(q) ? false : false, addListener() {}, addEventListener() {} }; },
  addEventListener() {},
  fetch() { return Promise.resolve({ ok: true, status: 200, json: async () => ({}) }); },
  xsSetQuote(mint, px, extra) {
    windowObj.XS_QUOTE = windowObj.XS_QUOTE || {};
    windowObj.XS_QUOTE[mint] = { px, live: px, ...(extra || {}) };
    return px;
  },
  xsQuote(mint) { return (windowObj.XS_QUOTE || {})[mint] || null; },
  innerWidth: 1400, innerHeight: 900,
  location: { pathname: '/token/MintMintMintMintMintMintMintMintMintMint1111', hash: '' },
};

windowObj.window = windowObj;
windowObj.globalThis = windowObj;
const location = windowObj.location;

// Evaluate the IIFE in this scope (paper.js uses window/document/localStorage as free vars).
const fn = new Function('window', 'document', 'localStorage', 'location', src + '\n//# sourceURL=paper.js');
fn(windowObj, document, localStorage, location);

if (typeof windowObj.paperOnTick !== 'function') throw new Error('paperOnTick was not attached to window');
if (typeof windowObj.paperOnAuth !== 'function') throw new Error('paperOnAuth missing');

// Open the panel the same way a token page does.
document.documentElement.dataset.view = 'token';
if (typeof windowObj.paperSyncInstant === 'function') windowObj.paperSyncInstant();
if (typeof windowObj.paperOnToken === 'function') {
  windowObj.paperOnToken({ mint: 'MintMintMintMintMintMintMintMintMintMint1111', symbol: 'GATO', market: { px: 0.0008616 } });
}
itSpot.textContent = 'STALE';

let threw = null;
try {
  windowObj.paperOnTick({ mint: 'MintMintMintMintMintMintMintMintMintMint1111', px: 0.0008612, mc: 8612 });
} catch (e) {
  threw = e;
}
if (threw) throw new Error('paperOnTick threw: ' + threw.name + ': ' + threw.message);

const txt = String(itSpot.textContent || '');
if (txt === 'STALE' || txt === '—' || txt === '') {
  throw new Error('itSpot was not updated in the same turn, still ' + JSON.stringify(txt));
}
if (txt.indexOf('8616') !== -1) throw new Error('itSpot still shows the old price: ' + txt);
if (txt.indexOf('8612') === -1) throw new Error('itSpot does not contain the new tick: ' + txt);
if (!windowObj.XS_QUOTE || !windowObj.XS_QUOTE['MintMintMintMintMintMintMintMintMintMint1111']) {
  throw new Error('xsSetQuote was not called');
}
const q = windowObj.XS_QUOTE['MintMintMintMintMintMintMintMintMintMint1111'];
if (Math.abs(q.px - 0.0008612) > 1e-12) throw new Error('shared quote is not the tick');

console.log('PASS paperOnTick same-turn itSpot=' + txt);
