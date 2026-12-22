import { DEAD_ADDRS, getJson, inspectEvmOnChain, isEvmAddress } from "./core.js";

export const NETWORKS = {
  mainnet: {
    key: "robinhood",
    id: 4663,
    name: "Robinhood Chain",
    rpc: "https://rpc.mainnet.chain.robinhood.com",
    explorerApi: "https://robinhoodchain.blockscout.com/api/v2",
    dexChainId: "robinhood",
  },
  testnet: {
    key: "robinhood-testnet",
    id: 46630,
    name: "Robinhood Chain Testnet",
    rpc: "https://rpc.testnet.chain.robinhood.com",
    explorerApi: "https://explorer.testnet.chain.robinhood.com/api/v2",
    dexChainId: "robinhood",
  },
};

export const CHAIN = NETWORKS.mainnet;

/**
 * Gather on-chain bytecode + ERC-20 + EIP-1967 proxy data directly from Robinhood Chain RPC,
 * enriched with Blockscout v2 contract/holder info and DexScreener liquidity when available.
 */
export async function gather(address, { testnet = false, rpcUrl } = {}) {
  if (!isEvmAddress(address)) {
    throw new Error(`"${address}" is not a valid Robinhood Chain address (expected 0x + 40 hex chars).`);
  }
  const net = testnet ? NETWORKS.testnet : NETWORKS.mainnet;
  const resolvedRpc = rpcUrl || process.env.ROBINHOOD_RPC_URL || net.rpc;
  const lower = address.toLowerCase();

  const [rpcRes, tokenRes, contractRes, holdersRes, dsRes] = await Promise.allSettled([
    inspectEvmOnChain(resolvedRpc, lower),
    getJson(`${net.explorerApi}/tokens/${lower}`, { retries: 1, timeout: 8000 }),
    getJson(`${net.explorerApi}/smart-contracts/${lower}`, { retries: 1, timeout: 8000 }),
    getJson(`${net.explorerApi}/tokens/${lower}/holders`, { retries: 1, timeout: 8000 }),
    getJson(`https://api.dexscreener.com/latest/dex/tokens/${lower}`, { retries: 2, timeout: 10000 }),
  ]);

  const onChain = rpcRes.status === "fulfilled" ? rpcRes.value : null;
  const explorerToken = tokenRes.status === "fulfilled" ? tokenRes.value : null;
  const smartContract = contractRes.status === "fulfilled" ? contractRes.value : null;
  const holders = holdersRes.status === "fulfilled" && Array.isArray(holdersRes.value?.items) ? holdersRes.value.items : null;

  let pair = null;
  if (dsRes.status === "fulfilled" && Array.isArray(dsRes.value?.pairs)) {
    const rhPairs = dsRes.value.pairs.filter((p) => /robinhood/i.test(p.chainId || ""));
    const list = rhPairs.length ? rhPairs : [];
    pair = list.sort((a, b) => (Number(b.liquidity?.usd) || 0) - (Number(a.liquidity?.usd) || 0))[0] || null;
  }

  if (onChain && !onChain.isContract) {
    throw new Error(`${address} has no deployed contract bytecode on ${net.name} (Chain ID ${net.id}).`);
  }
  if (!onChain && !explorerToken) {
    throw new Error(`Could not read ${address} from ${net.name} RPC or explorer.`);
  }

  return {
    chain: net.key,
    chainId: net.id,
    networkName: net.name,
    address: lower,
    onChain,
    explorerToken,
    smartContract,
    holders,
    pair,
    unavailable: [
      rpcRes.status !== "fulfilled" && `${net.name} RPC`,
      tokenRes.status !== "fulfilled" && "Blockscout Explorer",
      dsRes.status !== "fulfilled" && "DexScreener",
    ].filter(Boolean),
  };
}

/**
 * Pure risk assessment (0-100) for Robinhood Chain tokens using on-chain RPC bytecode analysis,
 * EIP-1967 proxy inspection, ownership checks, Blockscout verification/holders, and DEX liquidity.
 */
export function assess({ onChain, explorerToken, smartContract, holders, pair, now = Date.now() }) {
  const findings = [];
  const add = (level, points, title, detail) => findings.push({ level, points, title, detail });

  // 1. Contract verification & bytecode health
  if (smartContract) {
    if (smartContract.is_verified === true) {
      add("ok", 0, "Verified source code", `Contract verified on Blockscout (${smartContract.compiler_version || "Solidity"}).`);
    } else if (smartContract.is_verified === false) {
      add("danger", 25, "Contract source is unverified", "Unverified bytecode can conceal mint, freeze, or tax backdoors.");
    }
  }

  const bc = onChain?.bytecode;
  if (bc?.isContract) {
    if (bc.hasSelfDestruct) {
      add("danger", 35, "Contract contains SELFDESTRUCT", "Opcode 0xff present in runtime bytecode.");
    }
    if (onChain.proxyImplementation || bc.isMinimalProxy || smartContract?.proxy_type) {
      add("danger", 25, "Upgradeable proxy contract", onChain.proxyImplementation
        ? `EIP-1967 implementation at ${onChain.proxyImplementation} can be swapped by proxy admin.`
        : "Minimal or proxy contract delegates logic to another address.");
    } else if (bc.hasDelegateCall) {
      add("warn", 12, "Uses DELEGATECALL", "Contract executes external code in its own storage context (possible custom proxy).");
    } else {
      add("ok", 0, "No proxy or SELFDESTRUCT detected", `${bc.byteLength.toLocaleString()} bytes of immutable runtime bytecode inspected.`);
    }

    const keys = new Set((bc.selectors || []).map((s) => s.key));
    if (keys.has("mint") || keys.has("mintSimple")) {
      add("danger", 25, "Mint selector found in bytecode", "Bytecode exposes mint(address,uint256) / mint(uint256) — supply may be inflatable.");
    }
    if (keys.has("blacklist") || keys.has("setBlacklist") || keys.has("addBot")) {
      add("warn", 15, "Blacklist / address restriction selector found", "Contract bytecode contains address blocking logic.");
    }
    if (keys.has("setTaxFee") || keys.has("setFees")) {
      add("warn", 15, "Modifiable tax/fee selector found", "Owner may be able to change transfer fees after launch.");
    }
    if (keys.has("pause")) {
      add(onChain.paused ? "danger" : "warn", onChain.paused ? 35 : 12,
        onChain.paused ? "Transfers are currently PAUSED" : "Pause selector found in bytecode",
        onChain.paused ? "paused() returned true on-chain — trading is frozen." : "Contract includes pause() capability to halt transfers.");
    }
    if (keys.has("upgradeTo") || keys.has("upgradeToAndCall")) {
      add("warn", 15, "UUPS upgrade selector found", "Contract bytecode exposes upgradeTo() for swapping logic.");
    }
  }

  // 2. On-chain ownership state
  if (onChain?.owner) {
    if (onChain.ownerRenounced || DEAD_ADDRS.has(onChain.owner)) {
      add("ok", 0, "Ownership renounced", "owner() returns the zero/burn address on-chain.");
    } else {
      add("warn", 10, "Active contract owner", `On-chain owner ${onChain.owner.slice(0, 10)}…${onChain.owner.slice(-4)} holds admin rights.`);
    }
  }

  // 3. Holder concentration (Blockscout v2)
  const totalSupplyBig = (() => {
    try { return BigInt(explorerToken?.total_supply || onChain?.totalSupply || "0"); } catch { return 0n; }
  })();
  if (Array.isArray(holders) && holders.length && totalSupplyBig > 0n) {
    const walletHolders = holders.filter((h) => !h.address?.is_contract && !DEAD_ADDRS.has((h.address?.hash || "").toLowerCase()));
    const pctOf = (v) => Number((BigInt(v || "0") * 10000n) / totalSupplyBig) / 100;
    const top10 = walletHolders.slice(0, 10).reduce((s, h) => s + pctOf(h.value), 0);
    const top1 = walletHolders[0] ? pctOf(walletHolders[0].value) : 0;

    if (top10 > 50) add("danger", 25, `Top 10 wallets hold ${top10.toFixed(1)}%`, "Concentrated holder supply increases dump risk.");
    else if (top10 > 30) add("warn", 12, `Top 10 wallets hold ${top10.toFixed(1)}%`, "Moderately concentrated top wallets.");
    else add("ok", 0, `Top 10 wallets hold ${top10.toFixed(1)}%`, "Supply is distributed across wallets.");

    if (top1 > 15) add("danger", 15, `Largest wallet holds ${top1.toFixed(1)}%`, "Single non-contract holder controls a major share.");
  }

  // 4. DEX Liquidity & trading pattern (DexScreener)
  if (pair) {
    const liq = Number(pair.liquidity?.usd) || 0;
    if (liq < 5000) add("danger", 20, `Liquidity is only $${Math.round(liq).toLocaleString()}`, "Very thin pool — high slippage and pull risk.");
    else if (liq < 25000) add("warn", 10, `Liquidity is $${Math.round(liq).toLocaleString()}`, "Thin pool liquidity.");
    else add("ok", 0, `Liquidity is $${Math.round(liq).toLocaleString()}`, `Deepest pool on ${pair.dexId || "Robinhood Chain"}.`);

    if (pair.pairCreatedAt && now - pair.pairCreatedAt < 3600_000) {
      add("warn", 5, "Pool is under an hour old", "Newly created liquidity pool.");
    }
    const buys = Number(pair.txns?.h24?.buys) || 0;
    const sells = Number(pair.txns?.h24?.sells) || 0;
    if (buys >= 40 && sells === 0) {
      add("danger", 40, "Nobody has sold in 24h", `${buys} buys and 0 sells — honeypot pattern.`);
    }
  } else {
    add("warn", 10, "No indexed DEX pool on DexScreener", "Token may be pre-DEX, RWA/tokenized asset, or illiquid.");
  }

  const score = Math.min(100, findings.reduce((s, f) => s + f.points, 0));
  const verdict = score >= 60 ? "HIGH RISK" : score >= 25 ? "CAUTION" : "LOW RISK";
  const order = { danger: 0, warn: 1, ok: 2 };
  findings.sort((a, b) => order[a.level] - order[b.level] || b.points - a.points);
  return { score, verdict, taxes: { buyPct: null, sellPct: null }, findings };
}
