# Robinhood Chain Rug Checker

Zero-dependency rug pull and on-chain smart-contract scanner for **Robinhood Chain** (Arbitrum Orbit L2 — **Mainnet Chain ID `4663`** and **Testnet Chain ID `46630`**). Inspects live EVM bytecode, EIP-1967 proxy slots, on-chain ownership/pause state, Blockscout verification & holder concentration, and DEX liquidity without any API keys.

[![GitHub stars](https://img.shields.io/github/stars/blixtrade/robinhood-rug-checker?style=flat&color=00c805)](https://github.com/blixtrade/robinhood-rug-checker/stargazers) ![Node 22+](https://img.shields.io/badge/node-%E2%89%A522-5FA04E?logo=node.js&logoColor=white) ![Dependencies: 0](https://img.shields.io/badge/dependencies-0-2ea44f) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![CI](https://github.com/blixtrade/robinhood-rug-checker/actions/workflows/test.yml/badge.svg)](https://github.com/blixtrade/robinhood-rug-checker/actions/workflows/test.yml)

<p align="center">
  <img src="assets/demo.svg" alt="robinhood-rug-checker terminal demo" width="820">
</p>

> Part of the free open-source **[Blix Trade](https://github.com/blixtrade)** toolkit.

## Why direct on-chain RPC inspection matters on Robinhood Chain

New L2 launches often move faster than third-party security APIs. `robinhood-rug-checker` queries **`https://rpc.mainnet.chain.robinhood.com`** (and `https://rpc.testnet.chain.robinhood.com` with `--testnet`) directly:

- **Live EVM Bytecode Disassembly**: walks opcodes (skipping `PUSH` payloads to avoid false positives) to detect `mint()`, `pause()`, `blacklist()`, `setFees()`, `upgradeTo()`, `DELEGATECALL`, `SELFDESTRUCT`, and EIP-1167 minimal clones.
- **EIP-1967 Proxy Slot Verification**: reads implementation storage slot `0x360894…bbc` directly on-chain.
- **On-Chain ERC-20 & Admin Checks**: calls `name()`, `symbol()`, `totalSupply()`, `owner()`, and `paused()` straight from the node.
- **Blockscout v2 & DexScreener Enrichment**: automatically adds source verification status, top-10 wallet concentration, and DEX liquidity when available.

## Quick start

Requires **Node.js 22+**. Zero dependencies, zero API keys.

```bash
git clone https://github.com/blixtrade/robinhood-rug-checker.git
cd robinhood-rug-checker

# Scan a Robinhood Chain Mainnet (4663) token
node bin/robinhood-rug-check.js 0x<token-address>

# Scan a Robinhood Chain Testnet (46630) token
node bin/robinhood-rug-check.js 0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02 --testnet
```

## Programmatic API

```js
import { check } from "robinhood-rug-checker";

const report = await check("0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02", { testnet: true });
console.log(report.score, report.verdict, report.findings);
```

## CLI options

| Flag | Description |
|---|---|
| `--testnet` | Use Robinhood Chain Testnet (Chain ID `46630`) |
| `--rpc <url>` | Custom RPC URL (or set `ROBINHOOD_RPC_URL`) |
| `--json` | Structured JSON output |
| `--csv` | RFC 4180 CSV summary |
| `--fail-on <n>` | Exit code `2` if risk score `>= n` (default `60`) |
| `--version`, `-v` | Print package version |

## Blix Trade Rug Checker Suite

| Repo | Coverage |
|---|---|
| [**solana-rug-checker**](https://github.com/blixtrade/solana-rug-checker) | Solana & pump.fun rug checker (mint/freeze, Token-2022, RugCheck, DexScreener) |
| [**bnb-rug-checker**](https://github.com/blixtrade/bnb-rug-checker) | BNB Smart Chain (BSC / BEP-20) & Four.meme honeypot and rug scanner |
| **robinhood-rug-checker** *(this repo)* | Robinhood Chain (Mainnet 4663 & Testnet 46630) on-chain bytecode & rug scanner |
| [**base-rug-checker**](https://github.com/blixtrade/base-rug-checker) | Base (Chain ID 8453) Clanker, Aerodrome & Uniswap rug scanner |
| [**eth-rug-checker**](https://github.com/blixtrade/eth-rug-checker) | Ethereum Mainnet (ERC-20) Uniswap honeypot & rug scanner |
| [**multichain-rug-checker**](https://github.com/blixtrade/multichain-rug-checker) | Universal 15-chain rug scanner (ETH, BNB, Base, Arbitrum, Polygon, Avalanche, Robinhood, Solana, Sui, TON & more) |

