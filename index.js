export { CHAIN, NETWORKS, gather, assess } from "./lib/assess.js";
export { isEvmAddress, analyzeBytecode, inspectEvmOnChain, identifyLocker, readBatchFile, mapConcurrent, toCsv, usd, price, age } from "./lib/core.js";
export { toMarkdown, toHtml, buildWebhookPayload, sendWebhook, escapeHtml } from "./lib/format.js";
export { createMcpHandler, startMcpServer, MCP_PROTOCOL_VERSION } from "./lib/mcp.js";
import { gather, assess } from "./lib/assess.js";

/** Inspect a Robinhood Chain token contract (Mainnet 4663 or Testnet 46630) and return a 0-100 risk score. */
export async function check(address, { testnet = false, rpcUrl, now = Date.now() } = {}) {
  const data = await gather(address, { testnet, rpcUrl });
  return { ...data, ...assess({ ...data, now }) };
}
