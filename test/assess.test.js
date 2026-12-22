import test from "node:test";
import assert from "node:assert/strict";
import { assess } from "../lib/assess.js";
import { analyzeBytecode } from "../lib/core.js";

test("immutable verified renounced Robinhood Chain token scores LOW RISK", () => {
  const res = assess({
    onChain: {
      isContract: true,
      owner: "0x0000000000000000000000000000000000000000",
      ownerRenounced: true,
      paused: false,
      proxyImplementation: null,
      bytecode: { isContract: true, byteLength: 4200, isMinimalProxy: false, hasSelfDestruct: false, hasDelegateCall: false, selectors: [] },
    },
    smartContract: { is_verified: true, compiler_version: "v0.8.26" },
    explorerToken: { total_supply: "1000000" },
    holders: [
      { address: { hash: "0x1111111111111111111111111111111111111111", is_contract: false }, value: "50000" },
      { address: { hash: "0x2222222222222222222222222222222222222222", is_contract: false }, value: "40000" },
    ],
    pair: { dexId: "rhswap", liquidity: { usd: 120000 }, pairCreatedAt: Date.now() - 86400_000 * 10, txns: { h24: { buys: 80, sells: 75 } } },
  });
  assert.equal(res.score, 0);
  assert.equal(res.verdict, "LOW RISK");
});

test("proxy + mint + pause + selfdestruct + concentrated holders scores HIGH RISK", () => {
  const res = assess({
    onChain: {
      isContract: true,
      owner: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      ownerRenounced: false,
      paused: true,
      proxyImplementation: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      bytecode: {
        isContract: true,
        byteLength: 8100,
        isMinimalProxy: false,
        hasSelfDestruct: true,
        hasDelegateCall: true,
        selectors: [
          { key: "mint", selector: "40c10f19", label: "mint(address,uint256)" },
          { key: "pause", selector: "8456cb59", label: "pause()" },
          { key: "blacklist", selector: "44337ea1", label: "blacklist(address)" },
          { key: "setFees", selector: "0b78f9c0", label: "setFees(uint256,uint256)" },
        ],
      },
    },
    smartContract: { is_verified: false },
    explorerToken: { total_supply: "1000" },
    holders: [{ address: { hash: "0x1111111111111111111111111111111111111111", is_contract: false }, value: "700" }],
    pair: null,
  });
  assert.equal(res.score, 100);
  assert.equal(res.verdict, "HIGH RISK");
  assert.ok(res.findings.some((f) => /proxy/i.test(f.title)));
  assert.ok(res.findings.some((f) => /PAUSED/.test(f.title)));
  assert.ok(res.findings.some((f) => /Mint selector/i.test(f.title)));
});

test("bytecode scanner flags EIP-1167 minimal clones", () => {
  const clone = "0x363d3d373d3d3d363d73bebebebebebebebebebebebebebebebebebebebe5af43d82803e903d91602b57fd5bf3";
  const info = analyzeBytecode(clone);
  assert.equal(info.isMinimalProxy, true);
  assert.equal(info.hasDelegateCall, true);
});
