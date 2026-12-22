export { CHAIN, NETWORKS, gather, assess } from "./lib/assess.js";
export { isEvmAddress, analyzeBytecode, inspectEvmOnChain, toCsv, usd, price, age } from "./lib/core.js";
import { gather, assess } from "./lib/assess.js";

/** Inspect a Robinhood Chain token contract (Mainnet 4663 or Testnet 46630) and return a 0-100 risk score. */
export async function check(address, { testnet = false, rpcUrl, now = Date.now() } = {}) {
  const data = await gather(address, { testnet, rpcUrl });
  return { ...data, ...assess({ ...data, now }) };
}
