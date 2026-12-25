// Zero-dependency Model Context Protocol (MCP) JSON-RPC 2.0 stdio server.
// Allows Claude Desktop, Cursor, Windsurf, and Claude Code to run token rug checks directly.

export const MCP_PROTOCOL_VERSION = "2024-11-05";

/**
 * Create a pure JSON-RPC 2.0 MCP request handler (fully unit-testable offline).
 * Each tool entry: { name, description, inputSchema, handler: async (args) => object }
 */
export function createMcpHandler({ serverInfo, tools }) {
  const toolMap = new Map(tools.map((t) => [t.name, t]));

  return async function handleMessage(msg) {
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
      return {
        jsonrpc: "2.0",
        id: msg?.id ?? null,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
      };
    }

    const { id, method, params } = msg;
    // Notifications (no id) expect no response
    if (id === undefined && typeof method === "string" && method.startsWith("notifications/")) {
      return null;
    }

    try {
      if (method === "initialize") {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo,
          },
        };
      }
      if (method === "ping") {
        return { jsonrpc: "2.0", id, result: {} };
      }
      if (method === "tools/list") {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
          },
        };
      }
      if (method === "tools/call") {
        const name = params?.name;
        const tool = toolMap.get(name);
        if (!tool) {
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32602, message: `Unknown tool "${name}"` },
          };
        }
        try {
          const output = await tool.handler(params?.arguments || {});
          const text = typeof output === "string" ? output : JSON.stringify(output, null, 2);
          return {
            jsonrpc: "2.0",
            id,
            result: { content: [{ type: "text", text }] },
          };
        } catch (err) {
          return {
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [{ type: "text", text: `Error: ${err?.message || err}` }],
            },
          };
        }
      }
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        error: { code: -32603, message: err?.message || "Internal MCP error" },
      };
    }
  };
}

/** Start stdio JSON-RPC loop (supports newline-delimited JSON messages per MCP stdio spec). */
export function startMcpServer({ serverInfo, tools, input = process.stdin, output = process.stdout }) {
  const handle = createMcpHandler({ serverInfo, tools });
  let buffer = "";

  const send = (obj) => {
    if (!obj) return;
    output.write(JSON.stringify(obj) + "\n");
  };

  input.setEncoding("utf8");
  input.on("data", (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
        continue;
      }
      handle(parsed).then(send).catch((err) => {
        send({ jsonrpc: "2.0", id: parsed?.id ?? null, error: { code: -32603, message: err?.message || "Internal error" } });
      });
    }
  });
}
