#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { age, c, footer, isEvmAddress, main, parseArgs, price, toCsv, usd } from "../lib/core.js";
import { assess, gather } from "../lib/assess.js";

const HELP = `robinhood-rug-checker: rug pull & bytecode scanner for Robinhood Chain (L2)

Usage:
  rh-rug-check <address> [<address> ...] [options]

Options:
  --testnet       Scan on Robinhood Chain Testnet (Chain ID 46630) instead of Mainnet (4663)
  --rpc <url>     Custom Robinhood Chain RPC URL (or set ROBINHOOD_RPC_URL)
  --json          Print full structured JSON output
  --csv           Print RFC 4180 CSV summary table
  --fail-on <n>   Exit with code 2 when risk score >= n (default 60)
  --version, -v   Show package version
  --help, -h      Show this help

Example (Testnet):
  rh-rug-check 0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02 --testnet
`;

const ICON = { danger: c.red("✖"), warn: c.yellow("▲"), ok: c.green("✔") };

main(async () => {
  const args = parseArgs(process.argv.slice(2), { booleans: ["testnet", "json", "csv", "help", "version"] });
  if (args.version) {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    console.log(pkg.version);
    return;
  }
  if (args.help || !args._.length) {
    console.log(HELP);
    process.exit(args.help ? 0 : 1);
  }
  const failOn = args["fail-on"] !== undefined ? Number(args["fail-on"]) : 60;
  if (!Number.isFinite(failOn) || failOn < 0 || failOn > 100) {
    throw new Error(`Invalid --fail-on value "${args["fail-on"]}". Expected 0-100.`);
  }

  const results = [];
  for (const addr of args._) {
    if (!isEvmAddress(addr)) throw new Error(`"${addr}" is not a valid Robinhood Chain address.`);
    const data = await gather(addr, { testnet: Boolean(args.testnet), rpcUrl: args.rpc });
    const result = assess(data);
    const name = data.explorerToken?.name || data.onChain?.name || data.pair?.baseToken?.name || "Unknown token";
    const symbol = data.explorerToken?.symbol || data.onChain?.symbol || data.pair?.baseToken?.symbol || "?";
    const holders = data.explorerToken?.holders_count ?? data.explorerToken?.holders ?? null;

    results.push({
      chain: data.chain,
      chainId: data.chainId,
      address: data.address,
      name,
      symbol,
      ...result,
      holders: holders != null ? Number(holders) : null,
      owner: data.onChain?.owner || null,
      proxyImplementation: data.onChain?.proxyImplementation || null,
      bytecodeBytes: data.onChain?.bytecode?.byteLength ?? null,
      unavailable: data.unavailable,
      market: data.pair ? {
        dex: data.pair.dexId,
        priceUsd: Number(data.pair.priceUsd),
        liquidityUsd: data.pair.liquidity?.usd ?? null,
        marketCap: data.pair.marketCap ?? data.pair.fdv ?? null,
        url: data.pair.url,
      } : null,
    });
    if (args.json || args.csv) continue;

    const colour = result.score >= 60 ? c.red : result.score >= 25 ? c.yellow : c.green;
    console.log(`\n${c.bold(`${name} (${symbol})`)}  ${c.dim(data.address)}  ${c.cyan(`[${data.networkName} · ${data.chainId}]`)}`);
    const meta = [];
    if (data.pair) {
      meta.push(price(data.pair.priceUsd), `mcap ${usd(data.pair.marketCap ?? data.pair.fdv)}`, `liq ${usd(data.pair.liquidity?.usd)}`);
      if (data.pair.pairCreatedAt) meta.push(`age ${age(Date.now() - data.pair.pairCreatedAt)}`);
    }
    if (holders != null) meta.push(`${Number(holders).toLocaleString()} holders`);
    if (data.onChain?.bytecode?.byteLength) meta.push(`${data.onChain.bytecode.byteLength.toLocaleString()}B bytecode`);
    if (meta.length) console.log(c.dim(meta.join("  ·  ")));

    console.log(`\nRisk score ${colour(c.bold(`${result.score}/100`))}  ${colour(result.verdict)}\n`);
    for (const f of result.findings) {
      console.log(`  ${ICON[f.level]} ${f.level === "ok" ? f.title : c.bold(f.title)}\n    ${c.dim(f.detail)}`);
    }
    if (data.unavailable.length) {
      console.log(c.yellow(`\n  Not checked: ${data.unavailable.join(", ")} unavailable.`));
    }
  }

  if (args.json) console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
  else if (args.csv) console.log(toCsv(results));
  else {
    console.log(c.dim("\nDirect on-chain RPC inspection works even before third-party indexers pick up a token."));
    footer("/rug-pull-scanner", "Live multi-chain safety tools");
  }
  if (results.some((r) => r.score >= failOn)) process.exitCode = 2;
});
