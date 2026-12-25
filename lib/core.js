// Shared helpers: HTTP with retry, multi-RPC failover, EVM bytecode/proxy inspection, formatting, batch & CSV.
// Zero dependencies. Requires Node.js 22 or newer (built-in fetch).

import { readFileSync } from "node:fs";

export const SITE = "https://blixvip.com";
export const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
export const DEAD_ADDRS = new Set([
  ZERO_ADDR,
  "0x000000000000000000000000000000000000dead",
  "0x0000000000000000000000000000000000000001",
]);

// Standard EVM proxy storage slots
export const EIP1967_IMPL_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
export const EIP1967_ADMIN_SLOT = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";
export const EIP1967_BEACON_SLOT = "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";
export const EIP1822_LOGIC_SLOT = "0xc5f16f0fcc639fa48a6947836d9850f504798523bf8c9a3a87d5876cf622bcf7";

// Well-known LP locker and burn addresses across EVM chains
export const KNOWN_LOCKERS = new Map([
  [ZERO_ADDR, "Burn (0x0000…0000)"],
  ["0x000000000000000000000000000000000000dead", "Burn (0x…dead)"],
  ["0x0000000000000000000000000000000000000001", "Burn (0x…0001)"],
  ["0x663a5c229c09b049e36dcc11a9b0d4a8eb9db214", "UNCX / Unicrypt V2"],
  ["0xc765bddb93b0d1c1a88282ba0fa6b2d00e3e0c83", "UNCX / Unicrypt BSC"],
  ["0x407993575c91ce7643a4d4ccacc9a98c36ee1bbe", "PinkLock V2"],
  ["0x71b5759d73262fbb223956913ecf4ecc51057641", "PinkLock V1"],
  ["0xe2fe530c047f2d85298b07d9333c05737f1435fb", "TeamFinance"],
  ["0xae2fe530c047f2d85298b07d9333c05737f1435f", "TeamFinance V2"],
  ["0x2d045410f002a95efcee67759a92518fa3fce677", "Mudra Locker"],
  ["0x7ee058420e5937496f5a2096f04caa7721cf70cc", "Clanker LP Locker"],
  ["0x33e2e5c3e12867b36b3e11555c78e74f4c8f11e5", "Clanker V3 Locker"],
]);

/** Return human-readable locker name if address/tag matches a known burn or LP locker. */
export function identifyLocker(address, tag = "") {
  const lower = String(address || "").toLowerCase();
  if (KNOWN_LOCKERS.has(lower)) return KNOWN_LOCKERS.get(lower);
  const t = String(tag || "").toLowerCase();
  if (/pink\s?lock|pinksale/.test(t)) return "PinkLock";
  if (/unicrypt|uncx/.test(t)) return "UNCX / Unicrypt";
  if (/team\s?finance/.test(t)) return "TeamFinance";
  if (/mudra/.test(t)) return "Mudra Locker";
  if (/clanker/.test(t)) return "Clanker Locker";
  if (/burn|null|dead/.test(t)) return "Burned";
  return null;
}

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
/**
 * Single EVM JSON-RPC call with multi-endpoint failover, timeout, and retry.
 * Accepts either a single URL string or an ordered array of fallback RPC URLs.
 */
export async function evmRpc(rpcUrls, method, params = [], { timeout = 10000, retries = 1 } = {}) {
  const urls = Array.isArray(rpcUrls) ? rpcUrls.filter(Boolean) : [rpcUrls].filter(Boolean);
  if (!urls.length) throw new Error("No EVM RPC URL configured.");
  let lastErr;
  for (const rpcUrl of urls) {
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
        lastErr = err;
        if (err.rpcError) throw err;
        if (attempt < retries) await sleep(250 * 2 ** attempt);
      }
    }
  }
  throw lastErr;
}

/** Decode ABI-encoded string or bytes32 return value from eth_call. */
export function decodeAbiString(hex) {
  if (!hex || hex === "0x" || hex.length < 66) return null;
  const raw = hex.slice(2);
  try {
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

// Known privileged/risky 4-byte function selectors in EVM token bytecode (PUSH4 <4-byte selector>)
export const SELECTOR_SIGS = [
  { key: "mint", selector: "40c10f19", label: "mint(address,uint256)", severity: "danger" },
  { key: "mintSimple", selector: "a0712d68", label: "mint(uint256)", severity: "danger" },
  { key: "pause", selector: "8456cb59", label: "pause()", severity: "warn" },
  { key: "unpause", selector: "3f4ba83a", label: "unpause()", severity: "info" },
  { key: "blacklist", selector: "44337ea1", label: "blacklist(address)", severity: "warn" },
  { key: "addBot", selector: "01339c21", label: "addBot / launch control", severity: "warn" },
  { key: "setBlacklist", selector: "f9f92be4", label: "blacklist(address) / setBlackList", severity: "warn" },
  { key: "setTaxFee", selector: "061c82d0", label: "setTaxFeePercent(uint256)", severity: "warn" },
  { key: "setFees", selector: "0b78f9c0", label: "setFees(uint256,uint256)", severity: "warn" },
  { key: "setMaxTx", selector: "ec28438a", label: "setMaxTxAmount(uint256)", severity: "warn" },
  { key: "setMaxWallet", selector: "f8b45b05", label: "maxWallet / setMaxWallet", severity: "info" },
  { key: "excludeFromFee", selector: "437823ec", label: "excludeFromFee(address)", severity: "info" },
  { key: "enableTrading", selector: "8a8c523c", label: "enableTrading()", severity: "info" },
  { key: "upgradeTo", selector: "3659cfe6", label: "upgradeTo(address)", severity: "warn" },
  { key: "upgradeToAndCall", selector: "4f1ef286", label: "upgradeToAndCall(address,bytes)", severity: "warn" },
  { key: "transferOwnership", selector: "f2fde38b", label: "transferOwnership(address)", severity: "info" },
];

/**
 * Inspect raw EVM runtime bytecode for proxy patterns (EIP-1167 minimal clone),
 * dangerous selectors, and SELFDESTRUCT / DELEGATECALL / CREATE2 opcodes (skipping PUSH payloads).
 */
export function analyzeBytecode(code) {
  if (!code || code === "0x") {
    return {
      isContract: false,
      byteLength: 0,
      selectors: [],
      isMinimalProxy: false,
      minimalProxyTarget: null,
      hasSelfDestruct: false,
      hasDelegateCall: false,
      hasCreate2: false,
    };
  }
  const hex = code.startsWith("0x") ? code.slice(2).toLowerCase() : code.toLowerCase();
  const byteLength = hex.length / 2;
  const eip1167Match = hex.match(/^363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3/);
  const isMinimalProxy = Boolean(eip1167Match);
  const minimalProxyTarget = eip1167Match ? `0x${eip1167Match[1]}` : null;

  let hasSelfDestruct = false;
  let hasDelegateCall = false;
  let hasCreate2 = false;
  const push4Set = new Set();
  for (let i = 0; i < hex.length; i += 2) {
    const op = parseInt(hex.slice(i, i + 2), 16);
    if (op === 0xff) hasSelfDestruct = true;
    else if (op === 0xf4) hasDelegateCall = true;
    else if (op === 0xf5) hasCreate2 = true;
    if (op >= 0x60 && op <= 0x7f) {
      const pushBytes = op - 0x5f;
      if (pushBytes === 4 && i + 10 <= hex.length) {
        push4Set.add(hex.slice(i + 2, i + 10));
      }
      i += pushBytes * 2;
    }
  }

  const selectors = SELECTOR_SIGS.filter((s) => push4Set.has(s.selector));
  return {
    isContract: true,
    byteLength,
    isMinimalProxy,
    minimalProxyTarget,
    hasSelfDestruct,
    hasDelegateCall,
    hasCreate2,
    selectors,
  };
}

/** Read ERC-20 metadata, ownership, pause state, EIP-1967/Beacon/EIP-1822 proxy slots, and bytecode via RPC. */
export async function inspectEvmOnChain(rpcUrls, address) {
  const addr = address.toLowerCase();
  const code = await evmRpc(rpcUrls, "eth_getCode", [addr, "latest"]);
  const bytecode = analyzeBytecode(code);
  if (!bytecode.isContract) {
    return {
      isContract: false,
      bytecode,
      name: null,
      symbol: null,
      decimals: null,
      totalSupply: null,
      owner: null,
      ownerRenounced: null,
      paused: null,
      proxyImplementation: null,
      proxyBeacon: null,
      proxyType: null,
    };
  }

  const call = (data) => evmRpc(rpcUrls, "eth_call", [{ to: addr, data }, "latest"]).catch(() => null);
  const slot = (s) => evmRpc(rpcUrls, "eth_getStorageAt", [addr, s, "latest"]).catch(() => null);
  const [nameHex, symbolHex, decHex, supHex, ownerHex, getOwnerHex, pausedHex, implSlot, beaconSlot, uupsSlot] = await Promise.all([
    call("0x06fdde03"), // name()
    call("0x95d89b41"), // symbol()
    call("0x313ce567"), // decimals()
    call("0x18160ddd"), // totalSupply()
    call("0x8da5cb5b"), // owner()
    call("0x893d20e8"), // getOwner() (BEP-20)
    call("0x5c975abb"), // paused()
    slot(EIP1967_IMPL_SLOT),
    slot(EIP1967_BEACON_SLOT),
    slot(EIP1822_LOGIC_SLOT),
  ]);

  const owner = decodeAddress(ownerHex) || decodeAddress(getOwnerHex);
  const implAddr = decodeAddress(implSlot);
  const beaconAddr = decodeAddress(beaconSlot);
  const uupsAddr = decodeAddress(uupsSlot);

  let proxyImplementation = null;
  let proxyType = null;
  if (implAddr && !DEAD_ADDRS.has(implAddr)) {
    proxyImplementation = implAddr;
    proxyType = "EIP-1967";
  } else if (uupsAddr && !DEAD_ADDRS.has(uupsAddr)) {
    proxyImplementation = uupsAddr;
    proxyType = "EIP-1822 UUPS";
  } else if (bytecode.minimalProxyTarget && !DEAD_ADDRS.has(bytecode.minimalProxyTarget)) {
    proxyImplementation = bytecode.minimalProxyTarget;
    proxyType = "EIP-1167 Minimal Clone";
  }
  const proxyBeacon = beaconAddr && !DEAD_ADDRS.has(beaconAddr) ? beaconAddr : null;
  if (!proxyType && proxyBeacon) proxyType = "EIP-1967 Beacon";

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
    proxyBeacon,
    proxyType,
  };
}

/** Read newline-separated addresses from a file, ignoring blank lines and # comments. */
export function readBatchFile(path) {
  let content;
  try {
    content = readFileSync(path, "utf8");
  } catch (err) {
    throw new Error(`Could not read batch file "${path}": ${err.message}`);
  }
  return content
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean);
}

/** Run async mapper over items with bounded concurrency while preserving output order. */
export async function mapConcurrent(items, concurrency, fn) {
  const limit = Math.max(1, Math.min(10, Math.floor(Number(concurrency) || 1)));
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      out[idx] = await fn(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return out;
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
