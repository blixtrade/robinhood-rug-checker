import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assess } from "../lib/assess.js";
import { analyzeBytecode } from "../lib/core.js";
import { createMcpHandler } from "../lib/mcp.js";
import { buildMcpTools, run } from "../bin/robinhood-rug-check.js";

const RH_TEST = "0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02";

test("Robinhood assess handles EIP-1967 Beacon, CREATE2, max-tx selector, and renounced ownership suppression", () => {
  const bc = analyzeBytecode("0x6344337ea163ec28438af5");
  const res = assess({
    onChain: {
      isContract: true,
      bytecode: bc,
      owner: "0x0000000000000000000000000000000000000000",
      ownerRenounced: true,
      paused: false,
      proxyBeacon: "0x3333333333333333333333333333333333333333",
      proxyType: "EIP-1967 Beacon",
    },
    smartContract: { is_verified: true, compiler_version: "v0.8.24" },
    pair: { dexId: "rh-dex", liquidity: { usd: 80000 }, fdv: 400000 },
  });
  assert.ok(res.findings.some((f) => /EIP-1967 Beacon/.test(f.title)));
  assert.ok(res.findings.some((f) => /CREATE2/.test(f.title)));
  assert.ok(res.findings.some((f) => /Max-tx/.test(f.title)));
  assert.ok(res.findings.some((f) => /Blacklist selector unreachable/.test(f.title)));
});

test("Robinhood CLI supports --batch-file, --testnet, --md, --html, and --mcp offline", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rh-rug-"));
  const file = join(dir, "rh.txt");
  writeFileSync(file, `${RH_TEST}\n`, "utf8");
  const fakeGather = async (address, { testnet } = {}) => ({
    chain: testnet ? "robinhood-testnet" : "robinhood",
    chainId: testnet ? 46630 : 4663,
    networkName: testnet ? "Robinhood Chain Testnet" : "Robinhood Chain",
    address: address.toLowerCase(),
    onChain: {
      isContract: true,
      name: "RH Demo",
      symbol: "RHD",
      bytecode: { isContract: true, byteLength: 4200, isMinimalProxy: false, hasSelfDestruct: false, hasDelegateCall: false, hasCreate2: false, selectors: [] },
      owner: "0x0000000000000000000000000000000000000000",
      ownerRenounced: true,
      paused: false,
      proxyImplementation: null,
      proxyBeacon: null,
      proxyType: null,
    },
    explorerToken: { name: "RH Demo", symbol: "RHD", holders_count: 120 },
    smartContract: { is_verified: true, compiler_version: "v0.8.24" },
    holders: null,
    pair: { dexId: "rh-swap", priceUsd: "1.0", liquidity: { usd: 50000 }, fdv: 100000 },
    unavailable: [],
  });
  try {
    const out = [];
    let html = "";
    await run(["--batch-file", file, "--testnet", "--md", "--html", "rh.html"], {
      gatherData: fakeGather,
      log: (s) => out.push(s),
      writeFile: (_p, c) => { html = c; },
    });
    assert.ok(out.join("\n").includes("Robinhood Chain Testnet"));
    assert.ok(html.includes("RH Demo"));

    const mcp = createMcpHandler({ serverInfo: { name: "robinhood-rug-checker", version: "1.1.0" }, tools: buildMcpTools({ gatherData: fakeGather }) });
    const call = await mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "check_robinhood_token", arguments: { address: RH_TEST, testnet: true } } });
    const parsed = JSON.parse(call.result.content[0].text);
    assert.equal(parsed.chainId, 46630);
    assert.equal(parsed.score, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
