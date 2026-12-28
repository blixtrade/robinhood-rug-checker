<p align="center">
  <img src="assets/hero.png" alt="Robinhood Chain Rug Checker & MCP Server" width="100%">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/blixtrade/.github/main/assets/icons/robinhood.svg" alt="robinhood" height="26">&nbsp;&nbsp;<img src="https://raw.githubusercontent.com/blixtrade/.github/main/assets/icons/arbitrum.png" alt="arbitrum" height="26">&nbsp;&nbsp;<img src="https://raw.githubusercontent.com/blixtrade/.github/main/assets/icons/ethereum.png" alt="ethereum" height="26">&nbsp;&nbsp;<img src="https://raw.githubusercontent.com/blixtrade/.github/main/assets/icons/claude.svg" alt="claude" height="26">&nbsp;&nbsp;<img src="https://raw.githubusercontent.com/blixtrade/.github/main/assets/icons/cursor.svg" alt="cursor" height="26">&nbsp;&nbsp;<img src="https://raw.githubusercontent.com/blixtrade/.github/main/assets/icons/nodejs.svg" alt="nodejs" height="26">
</p>

<p align="center">
  <a href="https://github.com/blixtrade/robinhood-rug-checker/stargazers"><img src="https://img.shields.io/github/stars/blixtrade/robinhood-rug-checker?style=for-the-badge&logo=github&color=00c805&labelColor=0b101b" alt="GitHub stars"></a>
  <a href="https://github.com/blixtrade/robinhood-rug-checker/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/blixtrade/robinhood-rug-checker/test.yml?style=for-the-badge&logo=githubactions&logoColor=white&label=CI&labelColor=0b101b" alt="CI"></a>
  <img src="https://img.shields.io/badge/Dependencies-0-14f195?style=for-the-badge&logo=npm&logoColor=white&labelColor=0b101b" alt="0 Dependencies">
  <img src="https://img.shields.io/badge/MCP-Ready-8b5cf6?style=for-the-badge&logo=anthropic&logoColor=white&labelColor=0b101b" alt="MCP Ready">
  <img src="https://img.shields.io/badge/Chain-Robinhood%20L2-00c805?style=for-the-badge&labelColor=0b101b" alt="Robinhood Chain">
  <img src="https://img.shields.io/badge/Node-%E2%89%A522-5FA04E?style=for-the-badge&logo=node.js&logoColor=white&labelColor=0b101b" alt="Node 22+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge&labelColor=0b101b" alt="MIT"></a>
</p>

<p align="center">
  <b><a href="#-quick-start">⚡ Quick Start</a></b> ·
  <b><a href="#-mcp-server">🤖 MCP Server</a></b> ·
  <b><a href="#-programmatic-api">📦 API</a></b> ·
  <b><a href="https://blixtrade.github.io">🌐 Live Web Scanner</a></b> ·  <b><a href="https://memecoinapi.com/?utm_source=github&utm_medium=readme&utm_campaign=robinhood-rug-checker">🔌 Memecoin API</a></b> ·

  <b><a href="https://github.com/blixtrade">🛠️ All 45+ Tools</a></b>
</p>

<p align="center">
  <img src="assets/demo.svg" alt="robinhood-rug-checker live terminal demo" width="880">
</p>

<p align="center">
  <b>Building a bot, scanner, or AI agent?</b> <a href="https://memecoinapi.com/?utm_source=github&utm_medium=readme&utm_campaign=robinhood-rug-checker"><b>memecoinapi.com</b></a> gives you 88 hosted Solana, pump.fun &amp; multi-chain endpoints + live WebSocket + hosted MCP. &nbsp;<a href="https://memecoinapi.com/keys?utm_source=github&utm_medium=readme&utm_campaign=robinhood-rug-checker"><b>Get an API key &rarr;</b></a>
</p>

---

## 🔬 Why direct on-chain RPC inspection matters on Robinhood Chain

New L2 launches move faster than third-party security indexers. `robinhood-rug-checker` queries **`https://rpc.mainnet.chain.robinhood.com`** (and `https://rpc.testnet.chain.robinhood.com` with `--testnet`) directly:

- **Live EVM Bytecode Disassembly**: walks opcodes cleanly (skipping `PUSH` payloads to avoid false positives) to detect `mint()`, `pause()`, `blacklist()`, `setFees()`, `setMaxTx()`, `upgradeTo()`, `DELEGATECALL`, `CREATE2`, `SELFDESTRUCT`, and EIP-1167 minimal clones (including clone target extraction).
- **Full Proxy Storage Inspection**: reads EIP-1967 implementation (`0x360894…bbc`), EIP-1967 beacon (`0xa3f0ad…04c`), and EIP-1822 UUPS (`0xc5f16f…bcf7`) slots directly on-chain.
- **On-Chain ERC-20 & Admin Checks**: calls `name()`, `symbol()`, `totalSupply()`, `owner()`, and `paused()` directly, and suppresses false positives when ownership is safely renounced.
- **Blockscout v2 & DexScreener Enrichment**: adds source verification status, top-10 non-contract holder concentration, DEX liquidity, and thin FDV/liquidity float checks.
- **Built-in MCP server (`--mcp`), batch scanning, Markdown & standalone HTML reports**.

## ⚡ Quick Start

Requires **Node.js 22+**. Zero dependencies, zero API keys.

```bash
# Scan a Robinhood Chain Mainnet (4663) token without cloning
npx -y github:blixtrade/robinhood-rug-checker 0x<token-address>

# Scan a Robinhood Chain Testnet (46630) token + save standalone HTML audit report
npx -y github:blixtrade/robinhood-rug-checker 0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02 --testnet --html rh-audit.html

# Batch scan a watchlist with Markdown output and Discord webhook alerting
npx -y github:blixtrade/robinhood-rug-checker --batch-file rh-tokens.txt --testnet --md --fail-on 60
```

## 🤖 MCP Server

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

## 📦 Programmatic API

```js
import { check, toHtml, toMarkdown } from "robinhood-rug-checker";

const report = await check("0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02", { testnet: true });
console.log(report.score, report.verdict, report.findings);
```

## ⚙️ CLI Options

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

## 🔗 Blix Trade Rug Checker Suite

| Repo | Coverage |
|---|---|
| [**multichain-rug-checker**](https://github.com/blixtrade/multichain-rug-checker) | Universal 16-chain rug scanner & MCP server (ETH, BNB, Base, Arb, Robinhood, Solana, Sui, TON & more) |
| [**solana-rug-checker**](https://github.com/blixtrade/solana-rug-checker) | Solana & pump.fun rug checker (mint/freeze, Token-2022, RugCheck, DexScreener) |
| [**bnb-rug-checker**](https://github.com/blixtrade/bnb-rug-checker) | BNB Smart Chain (BSC / BEP-20) & Four.meme honeypot & rug scanner + MCP |
| [**base-rug-checker**](https://github.com/blixtrade/base-rug-checker) | Base (Chain ID 8453) Clanker, Virtuals, Aerodrome & Uniswap rug scanner + MCP |
| [**eth-rug-checker**](https://github.com/blixtrade/eth-rug-checker) | Ethereum Mainnet (ERC-20) Uniswap honeypot & rug scanner + MCP |
| **robinhood-rug-checker** *(this repo)* | Robinhood Chain (Mainnet 4663 & Testnet 46630) on-chain bytecode & rug scanner + MCP |

## 🔌 Hosted API & Data Feeds

Building a trading bot, dashboard, or AI agent? **[memecoinapi.com](https://memecoinapi.com/?utm_source=github&utm_medium=readme-footer&utm_campaign=robinhood-rug-checker)** provides 88 hosted Solana, pump.fun, and multi-chain endpoints (token metadata, rug/safety checks, holders, bundles, snipers, wallet PnL, trending, live WebSocket & hosted MCP). **[Get an API key →](https://memecoinapi.com/keys?utm_source=github&utm_medium=readme-footer&utm_campaign=robinhood-rug-checker)**

## 🧪 Contributing & License

Run offline tests with `npm test`. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). MIT Licensed.
