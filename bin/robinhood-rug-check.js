#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { age, c, footer, isEvmAddress, main, mapConcurrent, parseArgs, price, readBatchFile, toCsv, usd } from "../lib/core.js";
import { sendWebhook, toHtml, toMarkdown } from "../lib/format.js";
import { startMcpServer } from "../lib/mcp.js";
import { assess, gather } from "../lib/assess.js";

export { readBatchFile };

const HELP = `robinhood-rug-checker: rug pull & bytecode scanner + MCP server for Robinhood Chain (L2)

Usage:
  rh-rug-check <address> [<address> ...] [--batch-file <path>] [options]
  rh-rug-check --mcp

Options:
  --testnet            Scan on Robinhood Chain Testnet (Chain ID 46630) instead of Mainnet (4663)
  --batch-file <path>  Read addresses from a file (one per line, '#' comments ignored)
  --concurrency <n>    Parallel scans for batch mode (1-10, default 3)
  --rpc <url>          Custom Robinhood Chain RPC URL (or set ROBINHOOD_RPC_URL)
  --json               Print full structured JSON output
  --csv                Print RFC 4180 CSV summary table
  --md                 Print GitHub/Discord-ready Markdown audit report
  --html <path>        Write standalone dark HTML audit report ('-' for stdout)
  --webhook <url>      POST alert to Discord or JSON webhook when score >= --fail-on
  --fail-on <n>        Exit with code 2 when risk score is >= n (default 60)
  --mcp                Start zero-key MCP stdio server for Claude / Cursor / Windsurf
  --version, -v        Show package version
  --help, -h           Show this help

Example (Testnet):
  rh-rug-check 0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02 --testnet --html rh-audit.html
`;

const ICON = { danger: c.red("✖"), warn: c.yellow("▲"), ok: c.green("✔") };

function formatRecord(data, result) {
  const name = data.explorerToken?.name || data.onChain?.name || data.pair?.baseToken?.name || "Unknown token";
  const symbol = data.explorerToken?.symbol || data.onChain?.symbol || data.pair?.baseToken?.symbol || "?";
  const holders = data.explorerToken?.holders_count ?? data.explorerToken?.holders ?? null;

  return {
    chain: data.chain,
    chainId: data.chainId,
    chainName: data.networkName,
    address: data.address,
    name,
    symbol,
    ...result,
    holders: holders != null ? Number(holders) : null,
    owner: data.onChain?.owner || null,
    proxyImplementation: data.onChain?.proxyImplementation || null,
    proxyType: data.onChain?.proxyType || null,
    bytecodeBytes: data.onChain?.bytecode?.byteLength ?? null,
    unavailable: data.unavailable,
    market: data.pair ? {
      dex: data.pair.dexId,
      priceUsd: Number(data.pair.priceUsd),
      liquidityUsd: data.pair.liquidity?.usd ?? null,
      marketCap: data.pair.marketCap ?? data.pair.fdv ?? null,
      url: data.pair.url,
    } : null,
  };
}

export function buildMcpTools({ gatherData = gather } = {}) {
  return [
    {
      name: "check_robinhood_token",
      description: "Scan any Robinhood Chain (Mainnet 4663 or Testnet 46630) contract using direct RPC EVM bytecode disassembly, EIP-1967/Beacon/UUPS proxy inspection, and Blockscout holders. Zero API keys.",
      inputSchema: {
        type: "object",
        properties: {
          address: { type: "string", description: "0x-prefixed 40-hex Robinhood Chain contract address." },
          testnet: { type: "boolean", description: "Set true to query Robinhood Chain Testnet (46630)." },
        },
        required: ["address"],
      },
      handler: async ({ address, testnet = false }) => {
        const data = await gatherData(address, { testnet: Boolean(testnet) });
        return formatRecord(data, assess(data));
      },
    },
    {
      name: "batch_check_robinhood_tokens",
      description: "Scan up to 10 Robinhood Chain contracts in parallel and return sorted risk scores.",
      inputSchema: {
        type: "object",
        properties: {
          addresses: { type: "array", items: { type: "string" } },
          testnet: { type: "boolean" },
        },
        required: ["addresses"],
      },
      handler: async ({ addresses, testnet = false }) => {
        if (!Array.isArray(addresses) || !addresses.length) throw new Error("addresses must be a non-empty array.");
        const rows = await mapConcurrent(addresses.slice(0, 10), 3, async (addr) => {
          const data = await gatherData(addr, { testnet: Boolean(testnet) });
          return formatRecord(data, assess(data));
        });
        return rows.sort((a, b) => b.score - a.score);
      },
    },
  ];
}

export async function run(argv, {
  gatherData = gather,
  log = console.log,
  exit = process.exit,
  setExitCode = (code) => { process.exitCode = code; },
  writeFile = writeFileSync,
  webhookSender = sendWebhook,
  mcpStarter = startMcpServer,
} = {}) {
  const args = parseArgs(argv, { booleans: ["testnet", "json", "csv", "md", "mcp", "help", "version"] });
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  if (args.version) { log(pkg.version); return []; }
  if (args.mcp) {
    mcpStarter({ serverInfo: { name: "robinhood-rug-checker", version: pkg.version }, tools: buildMcpTools({ gatherData }) });
    return [];
  }
  if (args.help) { log(HELP); exit(0); return []; }

  const batchPath = args["batch-file"];
  if (batchPath !== undefined && (typeof batchPath !== "string" || !batchPath)) {
    throw new Error("Option --batch-file requires a <path>.");
  }
  const addresses = [...args._, ...(batchPath === undefined ? [] : readBatchFile(batchPath))];
  if (!addresses.length) { log(HELP); exit(1); return []; }

  const failOn = args["fail-on"] !== undefined ? Number(args["fail-on"]) : 60;
  if (!Number.isFinite(failOn) || failOn < 0 || failOn > 100) {
    throw new Error(`Invalid --fail-on value "${args["fail-on"]}". Expected 0-100.`);
  }
  const concurrency = args.concurrency !== undefined ? Number(args.concurrency) : 3;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 10) {
    throw new Error(`Invalid --concurrency value "${args.concurrency}". Expected integer 1-10.`);
  }
  for (const addr of addresses) {
    if (!isEvmAddress(addr)) throw new Error(`"${addr}" is not a valid Robinhood Chain address.`);
  }

  const results = await mapConcurrent(addresses, concurrency, async (addr) => {
    const data = await gatherData(addr, { testnet: Boolean(args.testnet), rpcUrl: args.rpc });
    return { data, record: formatRecord(data, assess(data)) };
  });
  const records = results.map((x) => x.record);

  if (args.html) {
    const html = toHtml(records, { title: "Robinhood Chain Token Security Report" });
    if (args.html === true || args.html === "-") log(html);
    else {
      writeFile(args.html, html, "utf8");
      if (!args.json && !args.csv && !args.md) log(c.green(`Saved HTML report to ${args.html}`));
    }
  }

  if (args.json) log(JSON.stringify(records.length === 1 ? records[0] : records, null, 2));
  else if (args.csv) log(toCsv(records));
  else if (args.md) log(toMarkdown(records, { title: "Robinhood Chain Token Security Audit" }));
  else if (args.html !== true && args.html !== "-") {
    for (const { data, record } of results) {
      const colour = record.score >= 60 ? c.red : record.score >= 25 ? c.yellow : c.green;
      log(`\n${c.bold(`${record.name} (${record.symbol})`)}  ${c.dim(record.address)}  ${c.cyan(`[${data.networkName} · ${data.chainId}]`)}`);
      const meta = [];
      if (data.pair) {
        meta.push(price(data.pair.priceUsd), `mcap ${usd(data.pair.marketCap ?? data.pair.fdv)}`, `liq ${usd(data.pair.liquidity?.usd)}`);
        if (data.pair.pairCreatedAt) meta.push(`age ${age(Date.now() - data.pair.pairCreatedAt)}`);
      }
      if (record.holders != null) meta.push(`${record.holders.toLocaleString()} holders`);
      if (record.bytecodeBytes) meta.push(`${record.bytecodeBytes.toLocaleString()}B bytecode`);
      if (meta.length) log(c.dim(meta.join("  ·  ")));
      log(`\nRisk score ${colour(c.bold(`${record.score}/100`))}  ${colour(record.verdict)}\n`);
      for (const f of record.findings) log(`  ${ICON[f.level]} ${f.level === "ok" ? f.title : c.bold(f.title)}\n    ${c.dim(f.detail)}`);
      if (record.unavailable.length) log(c.yellow(`\n  Not checked: ${record.unavailable.join(", ")} unavailable.`));
    }
    log(c.dim("\nDirect on-chain RPC inspection works even before third-party indexers pick up a token."));
    footer("/rug-pull-scanner", "Live multi-chain safety tools");
  }

  const flagged = records.filter((r) => r.score >= failOn);
  if (args.webhook && flagged.length) {
    if (typeof args.webhook !== "string") throw new Error("Option --webhook requires a URL.");
    await webhookSender(args.webhook, flagged);
  }
  if (flagged.length) setExitCode(2);
  return records;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(() => run(process.argv.slice(2)));
}
