/**
 * Minimal MCP server (stdio, newline-delimited JSON-RPC 2.0) exposing the plan tools.
 *
 *   claude mcp add floorplan -- npx vite-node scripts/floorplan-mcp.ts
 *
 * Hand-rolled to avoid a new dependency: it implements initialize, ping, tools/list and tools/call.
 */
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { AGENT_TOOLS, runAgentTool } from "../src/domain/floorplan/agentTools";

type Request = { jsonrpc: "2.0"; id?: number | string; method: string; params?: Record<string, unknown> };

const send = (message: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

function handle(request: Request) {
  const { id, method, params } = request;
  if (id === undefined) return; // notification (e.g. notifications/initialized): no response

  switch (method) {
    case "initialize":
      return send({
        id,
        result: {
          protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "floorplan-studio", version: "0.1.0" },
        },
      });
    case "ping":
      return send({ id, result: {} });
    case "tools/list":
      return send({ id, result: { tools: AGENT_TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
    case "tools/call": {
      const args = (params?.arguments ?? {}) as Record<string, unknown>;
      const result = runAgentTool(String(params?.name ?? ""), args, randomUUID);
      return send({ id, result: { content: [{ type: "text", text: result.text }], isError: result.isError } });
    }
    default:
      return send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  try {
    handle(JSON.parse(line) as Request);
  } catch {
    send({ id: null, error: { code: -32700, message: "Parse error" } });
  }
});
