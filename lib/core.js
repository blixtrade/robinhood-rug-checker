// Shared helpers: HTTP with retry, EVM JSON-RPC + bytecode inspection, formatting, CSV.
// Zero dependencies. Requires Node.js 22 or newer (built-in fetch).

export const SITE = "https://blixvip.com";
export const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
export const DEAD_ADDRS = new Set([
  ZERO_ADDR,
  "0x000000000000000000000000000000000000dead",
  "0x0000000000000000000000000000000000000001",
]);

// EIP-1967 standard proxy storage slots
export const EIP1967_IMPL_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
export const EIP1967_ADMIN_SLOT = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** True for a 0x-prefixed 40-hex-char EVM address. */
export function isEvmAddress(s) {
  return typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s);
}

const BASE_GAP_MS = {
  "api.dexscreener.com": 250,
  "api.gopluslabs.io": 350,
  "api.honeypot.is": 300,
  "api.geckoterminal.com": 1800,
  "api.rugcheck.xyz": 300,
};
const hostGap = new Map();
const hostQueue = new Map();

function throttle(host) {
  const gap = hostGap.get(host) ?? BASE_GAP_MS[host];
  if (!gap) return Promise.resolve();
  const turn = (hostQueue.get(host) || Promise.resolve()).then(() => sleep(0));
  hostQueue.set(host, turn.then(() => sleep(hostGap.get(host) ?? gap)));
  return turn;
}

/** GET or POST JSON with retries and 429 backoff. */
export async function getJson(url, { retries = 3, timeout = 15000, headers = {}, method = "GET", body } = {}) {
  const host = new URL(url).host;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await throttle(host);
    try {
      const res = await fetch(url, {
        method,
        body,
        headers: { accept: "application/json", "user-agent": "blixtrade-rug-checker", ...headers },
        signal: AbortSignal.timeout(timeout),
      });
      if (res.status === 429) {
        lastErr = new Error(`${host} rate limited (HTTP 429)`);
        if (attempt === retries) throw lastErr;
        const wait = Math.min(10000, (Number(res.headers.get("retry-after")) || (attempt + 1) * 2) * 1000);
        await sleep(wait);
        continue;
      }
      if (res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status} from ${host}`);
        if (attempt === retries) throw lastErr;
        await sleep(500 * 2 ** attempt);
        continue;
      }
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} from ${host}`), { status: res.status, fatal: true });
      return await res.json();
    } catch (err) {
      if (err.fatal || attempt === retries) throw err;
      lastErr = err;
      await sleep(400 * 2 ** attempt);
    }
  }
  throw lastErr;
}

let rpcSeq = 0;
/** Single EVM JSON-RPC call with timeout + retry. */
export async function evmRpc(rpcUrl, method, params = [], { timeout = 12000, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "blixtrade-rug-checker" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcSeq, method, params }),
        signal: AbortSignal.timeout(timeout),
      });
      if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw Object.assign(new Error(json.error.message || `RPC error ${json.error.code}`), { rpcError: true });
      return json.result;
    } catch (err) {
      if (err.rpcError || attempt === retries) throw err;
      lastErr = err;
      await sleep(300 * 2 ** attempt);
    }
  }
  throw lastErr;
}

/** Decode ABI-encoded string or bytes32 return value from eth_call. */
export function decodeAbiString(hex) {
  if (!hex || hex === "0x" || hex.length < 66) return null;
  const raw = hex.slice(2);
  try {
    // Dynamic string: offset (32 bytes) + length (32 bytes) + UTF-8 data
    if (raw.length >= 128) {
      const offset = Number(BigInt("0x" + raw.slice(0, 64))) * 2;
      if (offset === 64 && raw.length >= 128) {
        const len = Number(BigInt("0x" + raw.slice(64, 128)));
        if (len > 0 && len <= 256 && raw.length >= 128 + len * 2) {
          const buf = Buffer.from(raw.slice(128, 128 + len * 2), "hex");
          return buf.toString("utf8").replace(/\0+$/g, "").trim() || null;
        }
      }
    }
    // Fixed bytes32 fallback (e.g. MKR-style tokens)
    if (raw.length === 64) {
      const buf = Buffer.from(raw, "hex");
      const str = buf.toString("utf8").replace(/\0+$/g, "").trim();
      if (/^[\x20-\x7E]+$/.test(str)) return str;
    }
  } catch {}
  return null;
}

/** Decode a 32-byte ABI uint256 word to BigInt. */
export function decodeUint256(hex) {
  if (!hex || hex === "0x" || hex.length < 66) return null;
  try { return BigInt("0x" + hex.slice(2, 66)); } catch { return null; }
}

/** Decode a 32-byte ABI address word to lowercase 0x address. */
export function decodeAddress(hex) {
  if (!hex || hex === "0x" || hex.length < 66) return null;
  const addr = "0x" + hex.slice(26, 66).toLowerCase();
  return isEvmAddress(addr) ? addr : null;
}

/** Decode a 32-byte ABI bool word. */
export function decodeBool(hex) {
  const v = decodeUint256(hex);
  return v === null ? null : v !== 0n;
}

// Known dangerous 4-byte function selectors in EVM token bytecode (PUSH4 <4-byte selector>)
const SELECTOR_SIGS = [
  { key: "mint", selector: "40c10f19", label: "mint(address,uint256)" },
  { key: "mintSimple", selector: "a0712d68", label: "mint(uint256)" },
  { key: "pause", selector: "8456cb59", label: "pause()" },
  { key: "blacklist", selector: "44337ea1", label: "blacklist(address)" },
  { key: "addBot", selector: "01339c21", label: "addBot / launch control" },
  { key: "setBlacklist", selector: "f9f92be4", label: "blacklist(address) / setBlackList" },
  { key: "setTaxFee", selector: "061c82d0", label: "setTaxFeePercent(uint256)" },
  { key: "setFees", selector: "0b78f9c0", label: "setFees(uint256,uint256)" },
  { key: "setMaxTx", selector: "ec28438a", label: "setMaxTxAmount(uint256)" },
  { key: "upgradeTo", selector: "3659cfe6", label: "upgradeTo(address)" },
  { key: "upgradeToAndCall", selector: "4f1ef286", label: "upgradeToAndCall(address,bytes)" },
];

/**
 * Inspect raw EVM runtime bytecode for proxy patterns, dangerous selectors,
 * and selfdestruct/delegatecall opcodes (skipping PUSH data bytes).
 */
export function analyzeBytecode(code) {
  if (!code || code === "0x") return { isContract: false, byteLength: 0, selectors: [], isMinimalProxy: false, hasSelfDestruct: false, hasDelegateCall: false };
  const hex = code.startsWith("0x") ? code.slice(2).toLowerCase() : code.toLowerCase();
  const byteLength = hex.length / 2;
  const isMinimalProxy = hex.startsWith("363d3d373d3d3d363d73") && hex.includes("5af43d82803e903d91602b57fd5bf3");

  // Walk EVM opcodes cleanly so PUSH payloads are not misread as opcodes
  let hasSelfDestruct = false;
  let hasDelegateCall = false;
  const push4Set = new Set();
  for (let i = 0; i < hex.length; i += 2) {
    const op = parseInt(hex.slice(i, i + 2), 16);
    if (op === 0xff) hasSelfDestruct = true;
    else if (op === 0xf4) hasDelegateCall = true;
    if (op >= 0x60 && op <= 0x7f) {
      const pushBytes = op - 0x5f;
      if (pushBytes === 4 && i + 10 <= hex.length) {
        push4Set.add(hex.slice(i + 2, i + 10));
      }
      i += pushBytes * 2;
    }
  }

  const selectors = SELECTOR_SIGS.filter((s) => push4Set.has(s.selector));
  return { isContract: true, byteLength, isMinimalProxy, hasSelfDestruct, hasDelegateCall, selectors };
}

/** Read basic ERC-20 metadata, ownership, pause state, EIP-1967 proxy slots, and bytecode directly via RPC. */
export async function inspectEvmOnChain(rpcUrl, address) {
  const addr = address.toLowerCase();
  const code = await evmRpc(rpcUrl, "eth_getCode", [addr, "latest"]);
  const bytecode = analyzeBytecode(code);
  if (!bytecode.isContract) {
    return { isContract: false, bytecode, name: null, symbol: null, decimals: null, totalSupply: null, owner: null, paused: null, proxyImplementation: null };
  }

  const call = (data) => evmRpc(rpcUrl, "eth_call", [{ to: addr, data }, "latest"]).catch(() => null);
  const [nameHex, symbolHex, decHex, supHex, ownerHex, getOwnerHex, pausedHex, implSlot] = await Promise.all([
    call("0x06fdde03"), // name()
    call("0x95d89b41"), // symbol()
    call("0x313ce567"), // decimals()
    call("0x18160ddd"), // totalSupply()
    call("0x8da5cb5b"), // owner()
    call("0x893d20e8"), // getOwner() (BEP-20)
    call("0x5c975abb"), // paused()
    evmRpc(rpcUrl, "eth_getStorageAt", [addr, EIP1967_IMPL_SLOT, "latest"]).catch(() => null),
  ]);

  const owner = decodeAddress(ownerHex) || decodeAddress(getOwnerHex);
  const implAddr = decodeAddress(implSlot);
  const proxyImplementation = implAddr && !DEAD_ADDRS.has(implAddr) ? implAddr : null;
  const decimalsBig = decodeUint256(decHex);

  return {
    isContract: true,
    bytecode,
    name: decodeAbiString(nameHex),
    symbol: decodeAbiString(symbolHex),
    decimals: decimalsBig !== null && decimalsBig <= 36n ? Number(decimalsBig) : null,
    totalSupply: decodeUint256(supHex)?.toString() ?? null,
    owner,
    ownerRenounced: owner ? DEAD_ADDRS.has(owner) : null,
    paused: decodeBool(pausedHex),
    proxyImplementation,
  };
}

/** Parse argv into { _: positionals, flag: value }. */
export function parseArgs(argv, { booleans = [] } = {}) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-v") { out.version = true; continue; }
    if (a === "-h") { out.help = true; continue; }
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const eq = a.indexOf("=");
    if (eq > 2) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const key = a.slice(2);
    if (key.startsWith("no-")) { out[key.slice(3)] = false; continue; }
    const next = argv[i + 1];
    if (booleans.includes(key) || next === undefined || next.startsWith("--")) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

const useColor = !process.env.NO_COLOR && process.stdout.isTTY;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const c = {
  green: paint(32), red: paint(31), yellow: paint(33), cyan: paint(36),
  dim: paint(2), bold: paint(1), magenta: paint(35),
};

const UNITS = [[1e12, "T", 2], [1e9, "B", 2], [1e6, "M", 2], [1e3, "K", 1], [1, "", 2]];
export function compact(n) {
  n = Number(n);
  if (!Number.isFinite(n)) return "-";
  const abs = Math.abs(n);
  if (abs === 0) return "0";
  if (abs < 1) {
    const s = n.toPrecision(3);
    return Math.abs(Number(s)) >= 1 ? Number(s).toFixed(2) : s;
  }
  let i = UNITS.findIndex(([div]) => abs >= div);
  while (i > 0 && Math.abs(Number((n / UNITS[i][0]).toFixed(UNITS[i][2]))) >= 1000) i--;
  const [div, suffix, digits] = UNITS[i];
  return (n / div).toFixed(digits) + suffix;
}

export const usd = (n) => (Number.isFinite(Number(n)) ? "$" + compact(n) : "-");

export function price(n) {
  n = Number(n);
  if (!Number.isFinite(n)) return "-";
  if (n >= 1) return "$" + n.toFixed(2);
  if (n === 0) return "$0";
  return "$" + n.toPrecision(4).replace(/(\.\d*?)0+(e|$)/, "$1$2").replace(/\.(e|$)/, "$1");
}

export function age(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "-";
  const s = ms / 1000;
  if (s < 60) return Math.round(s) + "s";
  if (s < 3600) return Math.round(s / 60) + "m";
  if (s < 86400) return (s / 3600).toFixed(s < 36000 ? 1 : 0) + "h";
  return Math.round(s / 86400) + "d";
}

/** Escape one RFC 4180 CSV field. */
export function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(results) {
  const headers = ["chain", "address", "name", "symbol", "score", "verdict", "buyTaxPct", "sellTaxPct", "liquidityUsd", "marketCapUsd", "topFlags"];
  const rows = [headers.join(",")];
  for (const r of results) {
    const flags = (r.findings || []).filter((f) => f.level !== "ok").slice(0, 4).map((f) => f.title).join("; ");
    rows.push([
      r.chain || "",
      r.address || "",
      r.name || "",
      r.symbol || "",
      r.score ?? "",
      r.verdict || "",
      r.taxes?.buyPct ?? "",
      r.taxes?.sellPct ?? "",
      r.market?.liquidityUsd ?? "",
      r.market?.marketCap ?? "",
      flags,
    ].map(csvCell).join(","));
  }
  return rows.join("\n");
}

export function footer(pathSuffix, what) {
  if (process.env.BLIX_NO_FOOTER) return;
  console.log(c.dim(`\n${what} on BLIX: ${SITE}${pathSuffix}`));
}

export function main(fn) {
  fn().catch((err) => {
    console.error(c.red("Error: ") + (err?.message || err));
    if (process.env.DEBUG) console.error(err);
    process.exit(1);
  });
}
