/* The address of a coin's pump.fun bonding curve, worked out from the coin's own address. Axiom shows the curve address in its
   links, and this proves which coin it belongs to before any price service has listed it. */
const ABC = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const P = 2n ** 255n - 19n, D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;

export function decode(s) {
  let n = 0n; for (const c of s) { const i = ABC.indexOf(c); if (i < 0) return null; n = n * 58n + BigInt(i) }
  const out = new Uint8Array(32); for (let i = 31; i >= 0; i--) { out[i] = Number(n & 255n); n >>= 8n }
  return n ? null : out;
}
export function encode(b) {
  let n = 0n, s = ''; for (const x of b) n = n * 256n + BigInt(x);
  while (n) { s = ABC[Number(n % 58n)] + s; n /= 58n }
  for (const x of b) { if (x) break; s = '1' + s }
  return s;
}
const pow = (b, e) => { let r = 1n; for (b %= P; e; e >>= 1n, b = b * b % P) if (e & 1n) r = r * b % P; return r };
function onCurve(bytes) {
  let y = 0n; for (let i = 31; i >= 0; i--) y = y * 256n + BigInt(i === 31 ? bytes[i] & 127 : bytes[i]);
  if (y >= P) return false;
  const y2 = y * y % P, x2 = (y2 - 1n + P) * pow(D * y2 + 1n, P - 2n) % P;
  return x2 === 0n || pow(x2, (P - 1n) / 2n) === 1n;
}
export async function curveOf(mint) {
  const m = decode(mint); if (!m) return null;
  const text = s => new TextEncoder().encode(s);
  for (let bump = 255; bump > 0; bump--) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array([...text('bonding-curve'), ...m, bump, ...decode(PUMP), ...text('ProgramDerivedAddress')])));
    if (!onCurve(h)) return encode(h);
  }
  return null;
}
