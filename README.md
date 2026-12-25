# Robinhood Chain Rug Checker & MCP Server

Zero-dependency, zero-API-key rug pull & on-chain smart-contract bytecode scanner + **native MCP server** for **Robinhood Chain** (Arbitrum Orbit L2 — **Mainnet Chain ID `4663`** and **Testnet Chain ID `46630`**). Disassembles live EVM bytecode, checks **EIP-1967 implementation/beacon, EIP-1822 UUPS & EIP-1167 minimal proxy** slots, on-chain ownership/pause state, Blockscout v2 verification & holder concentration, and DEX liquidity.

[![GitHub stars](https://img.shields.io/github/stars/blixtrade/robinhood-rug-checker?style=flat&color=00c805)](https://github.com/blixtrade/robinhood-rug-checker/stargazers) ![Node 22+](https://img.shields.io/badge/node-%E2%89%A522-5FA04E?logo=node.js&logoColor=white) ![Dependencies: 0](https://img.shields.io/badge/dependencies-0-2ea44f) ![MCP Ready](https://img.shields.io/badge/MCP-ready-7c3aed) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![CI](https://github.com/blixtrade/robinhood-rug-checker/actions/workflows/test.yml/badge.svg)](https://github.com/blixtrade/robinhood-rug-checker/actions/workflows/test.yml)

<p align="center">
  <img src="assets/demo.svg" alt="robinhood-rug-checker terminal demo" width="820">
</p>

## Why direct on-chain RPC inspection matters on Robinhood Chain

New L2 launches move faster than third-party security indexers. `robinhood-rug-checker` queries **`https://rpc.mainnet.chain.robinhood.com`** (and `https://rpc.testnet.chain.robinhood.com` with `--testnet`) directly:

- **Live EVM Bytecode Disassembly**: walks opcodes cleanly (skipping `PUSH` payloads to avoid false positives) to detect `mint()`, `pause()`, `blacklist()`, `setFees()`, `setMaxTx()`, `upgradeTo()`, `DELEGATECALL`, `CREATE2`, `SELFDESTRUCT`, and EIP-1167 minimal clones (including clone target extraction).
- **Full Proxy Storage Inspection**: reads EIP-1967 implementation (`0x360894…bbc`), EIP-1967 beacon (`0xa3f0ad…04c`), and EIP-1822 UUPS (`0xc5f16f…bcf7`) slots directly on-chain.
- **On-Chain ERC-20 & Admin Checks**: calls `name()`, `symbol()`, `totalSupply()`, `owner()`, and `paused()` directly, and suppresses false positives when ownership is safely renounced.
- **Blockscout v2 & DexScreener Enrichment**: adds source verification status, top-10 non-contract holder concentration, DEX liquidity, and thin FDV/liquidity float checks.
- **Built-in MCP server (`--mcp`), batch scanning, Markdown & standalone HTML reports**.

## Quick start (CLI)

Requires **Node.js 22+**. Zero dependencies, zero API keys.

```bash
# Scan a Robinhood Chain Mainnet (4663) token without cloning
npx -y github:blixtrade/robinhood-rug-checker 0x<token-address>

# Scan a Robinhood Chain Testnet (46630) token + save standalone HTML audit report
npx -y github:blixtrade/robinhood-rug-checker 0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02 --testnet --html rh-audit.html

# Batch scan a watchlist with Markdown output and Discord webhook alerting
npx -y github:blixtrade/robinhood-rug-checker --batch-file rh-tokens.txt --testnet --md --fail-on 60
```

## Use as an MCP Server (Claude Desktop / Cursor / Claude Code)

```json
{
  "mcpServers": {
    "robinhood-rug-checker": {
      "command": "npx",
      "args": ["-y", "github:blixtrade/robinhood-rug-checker", "--mcp"]
    }
  }
}
```

Tools exposed: `check_robinhood_token` (`address`, optional `testnet`) and `batch_check_robinhood_tokens`.

## Programmatic API

```js
import { check, toHtml, toMarkdown } from "robinhood-rug-checker";

const report = await check("0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02", { testnet: true });
console.log(report.score, report.verdict, report.findings);
```

## CLI options

| Flag | Description |
|---|---|
| `--testnet` | Use Robinhood Chain Testnet (Chain ID `46630`) |
| `--batch-file <path>` | Read addresses from file (one per line, `#` comments ignored) |
| `--concurrency <1-10>` | Parallel scans in batch mode (default `3`) |
| `--rpc <url>` | Custom RPC URL (or set `ROBINHOOD_RPC_URL`) |
| `--json` / `--csv` / `--md` | Structured JSON, RFC 4180 CSV, or Markdown audit report |
| `--html <path>` | Write standalone dark HTML audit report (`-` for stdout) |
| `--webhook <url>` | POST Discord embed or JSON alert when any token scores `>= --fail-on` |
| `--fail-on <0-100>` | Exit code `2` if risk score `>= n` (default `60`) |
| `--mcp` | Start zero-key MCP stdio server |

## Blix Trade Rug Checker Suite

| Repo | Coverage |
|---|---|
| [**multichain-rug-checker**](https://github.com/blixtrade/multichain-rug-checker) | Universal 16-chain rug scanner & MCP server (ETH, BNB, Base, Arb, Robinhood, Solana, Sui, TON & more) |
| [**solana-rug-checker**](https://github.com/blixtrade/solana-rug-checker) | Solana & pump.fun rug checker (mint/freeze, Token-2022, RugCheck, DexScreener) |
| [**bnb-rug-checker**](https://github.com/blixtrade/bnb-rug-checker) | BNB Smart Chain (BSC / BEP-20) & Four.meme honeypot & rug scanner + MCP |
| [**base-rug-checker**](https://github.com/blixtrade/base-rug-checker) | Base (Chain ID 8453) Clanker, Virtuals, Aerodrome & Uniswap rug scanner + MCP |
| [**eth-rug-checker**](https://github.com/blixtrade/eth-rug-checker) | Ethereum Mainnet (ERC-20) Uniswap honeypot & rug scanner + MCP |
| **robinhood-rug-checker** *(this repo)* | Robinhood Chain (Mainnet 4663 & Testnet 46630) on-chain bytecode & rug scanner + MCP |

## Contributing & License

Run offline tests with `npm test`. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). MIT Licensed.
