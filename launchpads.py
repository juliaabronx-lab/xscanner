"""Launchpad identity for Pulse: one stable id + display name per Solana launchpad, from names the public APIs really return.

Sources (nothing is guessed from a token's look or name):
  Jupiter lite  token.launchpad        seen: pump.fun, letsbonk.fun, raydium-launchlab, met-dbc, stonkfun, metadao, dubdub
  GeckoTerminal pool relationships.dex dex ids and names from /networks/solana/dexes (e.g. pump-fun, letsbonk-fun, raydium-launchlab,
                                       meteora-dbc, boop-fun, moonshot, bags-fm, moonit, heaven, daos-fun, zora, wavebreak, printr-v2, ...)
  DexScreener   pair.dexId             only used for post-graduation AMM pools (raydium, meteora, pumpswap ...)
A launchpad string that is not in the table below is NOT dropped: it gets a slug id and its own raw name as the label.
Believe and Jupiter Studio launch through Meteora DBC and no public API names them separately, so they show as "Meteora DBC".
Read-only: pure functions, no I/O.
"""
import re

# id -> display name (names are the ones GeckoTerminal / Jupiter report)
NAMES = {
    "pumpfun": "Pump.fun", "letsbonk": "letsbonk.fun", "launchlab": "Raydium LaunchLab", "meteora-dbc": "Meteora DBC",
    "boop": "Boop.fun", "moonshot": "Moonshot", "bags": "Bags.fm", "moonit": "Moonit", "heaven": "Heaven", "daos": "Daos.fun",
    "zora": "Zora", "wavebreak": "Wavebreak", "printr": "Printr", "stonkfun": "StonkFun", "metadao": "MetaDAO",
    "memefun": "Meme.fun", "easya": "EasyA Kickstart", "tokenmill": "Token Mill", "dubdub": "dubdub",
}
# GeckoTerminal dex id -> launchpad id, for pools that ARE the launchpad's own curve / launch pool
GT_CURVE_DEX = {
    "pump-fun": "pumpfun", "letsbonk-fun": "letsbonk", "raydium-launchlab": "launchlab", "meteora-dbc": "meteora-dbc", "boop-fun": "boop",
    "moonshot": "moonshot", "bags-fm": "bags", "moonit": "moonit", "heaven": "heaven", "daos-fun": "daos", "zora": "zora",
    "wavebreak": "wavebreak", "printr-v2": "printr", "stonkfun": "stonkfun", "memefun": "memefun", "easya-kickstart": "easya",
    "token-mill": "tokenmill", "metadao": "metadao",
}
# pooled AMM that is a launchpad's own graduation pool
GT_GRAD_DEX = {"pumpswap": "pumpfun"}
# launchpads whose own pool is already an AMM (no bonding curve): Gecko / DexScreener dex id -> launchpad id
GT_POOLED_DEX = {"metadao": "metadao"}
# also accept the spellings DexScreener / Jupiter use (normalised, see norm())
ALIASES = {"pump": "pumpfun", "pumpfun": "pumpfun", "metdbc": "meteora-dbc", "meteoradbc": "meteora-dbc", "raydiumlaunchlab": "launchlab",
           "launchlab": "launchlab", "letsbonk": "letsbonk", "bonk": None, "easyakickstart": "easya"}
OTHER = "other"
PUMP = "pumpfun"

_BY_NORM = {}


def norm(s):
    s = re.sub(r"[^a-z0-9]", "", str(s or "").lower())
    return s


def _reg():
    for k, v in NAMES.items(): _BY_NORM[norm(k)] = k
    for k, v in NAMES.items(): _BY_NORM.setdefault(norm(v), k)
    for k, v in {**GT_CURVE_DEX, **GT_POOLED_DEX}.items():
        _BY_NORM.setdefault(norm(k), v)
        base = norm(k)
        for suf in ("fun", "fm"):
            if base.endswith(suf) and len(base) > len(suf) + 2: _BY_NORM.setdefault(base[:-len(suf)], v)
    for k, v in ALIASES.items():
        if v: _BY_NORM[k] = v


_reg()


def from_name(s):
    """Jupiter `launchpad` string (or any launchpad spelling) -> (id, display name). Unknown strings keep their own name."""
    if not s or not isinstance(s, str): return None, None
    key = norm(s)
    if not key: return None, None
    lid = _BY_NORM.get(key)
    if lid: return lid, NAMES.get(lid, lid)
    slug = (re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "")[:24]
    return (slug or None), (re.sub(r"[<>\"'`]", "", s).strip()[:24] or None)


def from_curve_dex(dex):
    """GeckoTerminal dex id of a launchpad curve pool -> launchpad id, else None."""
    return GT_CURVE_DEX.get(dex)


def is_curve_dex(dex):
    """True for a launchpad's own curve / launch pool id in either GeckoTerminal or DexScreener spelling (never the AMM it graduates to)."""
    return bool(dex) and (dex in GT_CURVE_DEX or (norm(dex) in _BY_NORM and dex not in GT_GRAD_DEX and dex not in GT_POOLED_DEX))


def name(lid):
    return NAMES.get(lid) or (lid or "").replace("-", " ").title() or None


def resolve(row):
    """Stable (id, name) for a Pulse row. Order: Jupiter launchpad > curve pool seen on GeckoTerminal > pump.fun mint / PumpSwap pool > other."""
    lp = row.get("lp")
    if lp:
        lid, nm = from_name(lp)
        if lid: return lid, nm
    cd = row.get("cdex")
    if cd:
        lid = from_curve_dex(cd) or from_name(cd)[0]
        if lid: return lid, NAMES.get(lid, lid)
    d = row.get("d")
    if d in ("pumpfun", "pump-fun", "pumpswap") or str(row.get("m", "")).endswith("pump"):
        return PUMP, NAMES[PUMP]
    lid = from_curve_dex(d)
    if lid: return lid, NAMES.get(lid, lid)
    return OTHER, "Other"
