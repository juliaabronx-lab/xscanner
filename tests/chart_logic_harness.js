// axiom-pro: pure chart helpers from static/chart.js, run in node with a tiny browser stub. Prints JSON results.
global.localStorage={_d:{},getItem(k){return this._d[k]??null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]}};
global.window=global;
const C=require('../static/chart.js');
const out={};
const b=(t,c,v)=>({t,o:c,h:c,l:c,c,v:v||0});
// monotonic: unsorted, duplicate, NaN, string, ms-free
out.mono=C.monoBars([b(120,2),b(60,1),b(120,3),{t:180,o:NaN,h:1,l:1,c:1},b(0,1),null,b(240.7,4)]).map(k=>[k.t,k.c]);
// merge: server stale (last 120) + live tail (120 forming, 180, 240) -> keeps tail, forming close follows live
out.merge=C.mergeLiveTail([b(60,1),b(120,2,50)],[b(120,2.5),b(180,3),b(240,4)]).map(k=>[k.t,k.c,k.h,k.v]);
out.mergeNoLive=C.mergeLiveTail([b(60,1)],[]).length;
out.mergeNoServer=C.mergeLiveTail([],[b(60,1),b(30,0.5)]).map(k=>k.t);
// a live tail OLDER than server never goes backwards
out.mergeOld=C.mergeLiveTail([b(60,1),b(120,2)],[b(30,9)]).map(k=>k.t);
out.cd=[C.cdLeft('1m',1000),C.cdLeft('1m',1020),C.cdLeft('15s',1001),C.cdLeft('1s',5),C.cdLeft('1h',3600*5+1)];
out.cdText=[C.cdText(42),C.cdText(125),C.cdText(3599),C.cdText(3725),C.cdText(null)];
out.sparse=[C.sparseRange(3,80,6),C.sparseRange(100,80,6),C.sparseRange(0,80,6)];
console.log(JSON.stringify(out));
