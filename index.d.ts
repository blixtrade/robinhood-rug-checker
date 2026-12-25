export declare const NETWORKS: Record<string, any>;
export interface Finding { level: "danger" | "warn" | "ok"; points: number; title: string; detail: string; }
export interface Assessment { score: number; verdict: "LOW RISK" | "CAUTION" | "HIGH RISK"; taxes: { buyPct: number | null; sellPct: number | null }; findings: Finding[]; }
export declare const CHAIN: Record<string, any>;
export declare const MCP_PROTOCOL_VERSION: string;
export declare function gather(address: string, opts?: Record<string, any>): Promise<Record<string, any>>;
export declare function assess(data: Record<string, any>): Assessment;
export declare function check(address: string, opts?: Record<string, any>): Promise<Record<string, any> & Assessment>;
export declare function isEvmAddress(s: unknown): boolean;
export declare function analyzeBytecode(code: string): Record<string, any>;
export declare function inspectEvmOnChain(rpcUrls: string | string[], address: string): Promise<Record<string, any>>;
export declare function identifyLocker(address: string, tag?: string): string | null;
export declare function readBatchFile(filePath: string): string[];
export declare function mapConcurrent<T, R>(items: T[], concurrency: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]>;
export declare function toCsv(results: Array<Record<string, any>>): string;
export declare function toMarkdown(results: Record<string, any> | Array<Record<string, any>>, opts?: { title?: string }): string;
export declare function toHtml(results: Record<string, any> | Array<Record<string, any>>, opts?: { title?: string; generatedAt?: string }): string;
export declare function buildWebhookPayload(url: string, results: Record<string, any> | Array<Record<string, any>>): Record<string, any>;
export declare function sendWebhook(url: string, results: Record<string, any> | Array<Record<string, any>>, opts?: { timeout?: number }): Promise<{ ok: boolean; status: number }>;
export declare function createMcpHandler(opts: Record<string, any>): (msg: Record<string, any>) => Promise<Record<string, any> | null>;
export declare function startMcpServer(opts: Record<string, any>): void;
