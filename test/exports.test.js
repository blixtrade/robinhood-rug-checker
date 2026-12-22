import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as mod from "../index.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const bin = join(root, "bin/robinhood-rug-check.js");

test("public exports are defined", () => {
  for (const name of ["CHAIN", "gather", "assess", "check", "isEvmAddress", "toCsv"]) {
    assert.ok(name in mod, `missing export ${name}`);
  }
});

test("CLI --version and --help work offline", () => {
  const ver = execFileSync(process.execPath, [bin, "--version"], { encoding: "utf8" }).trim();
  assert.match(ver, /^\d+\.\d+\.\d+$/);
  const help = execFileSync(process.execPath, [bin, "--help"], { encoding: "utf8" });
  assert.ok(help.includes("robinhood-rug-checker"));
});

test("CLI rejects invalid address before network calls", () => {
  assert.throws(() => execFileSync(process.execPath, [bin, "not-an-address"], { stdio: "pipe" }));
});
