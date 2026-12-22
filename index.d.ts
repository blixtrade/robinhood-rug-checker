export interface Finding {
  level: "danger" | "warn" | "ok";
  points: number;
  title: string;
  detail: string;
}
export interface AssessResult {
  score: number;
  verdict: "LOW RISK" | "CAUTION" | "HIGH RISK";
  taxes: { buyPct: number | null; sellPct: number | null };
  findings: Finding[];
}
export declare const NETWORKS: Record<"mainnet" | "testnet", { key: string; id: number; name: string; rpc: string; explorerApi: string; dexChainId: string }>;
export declare const CHAIN: (typeof NETWORKS)["mainnet"];
export declare function isEvmAddress(s: string): boolean;
export declare function gather(address: string, opts?: { testnet?: boolean; rpcUrl?: string }): Promise<Record<string, any>>;
export declare function assess(input: Record<string, any>): AssessResult;
export declare function check(address: string, opts?: { testnet?: boolean; rpcUrl?: string; now?: number }): Promise<Record<string, any> & AssessResult>;
export declare function toCsv(results: Array<Record<string, any>>): string;
