// Japanese HQ MCP server (stdio); see docs/MCP.md. Set JHQ_MCP_READONLY=1 to expose only read tools.
// Run: node server/mcp.ts   (JHQ_DB=/path/to/jhq.db to point at another database)
// stdout carries the protocol, so every log goes to stderr.
console.log = console.info = console.debug = (...a: unknown[]) => console.error(...a);

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { openDb } from "./db.ts";
import { refreshScheduler } from "./srs.ts";
import { tools, resources, ToolError, type ToolDef } from "./mcp-tools.ts";
import { writeTools, type WriteToolDef } from "./mcp-write.ts";

const db = openDb();
await refreshScheduler(db); // use the learner's personal FSRS weights, if fitted
const server = new McpServer({ name: "japanese-hq", version: "0.1.0" });

const READONLY = process.env.JHQ_MCP_READONLY === "1";
const all: [string, ToolDef | WriteToolDef, boolean][] = [
  ...Object.entries(tools(db)).map(([n, d]) => [n, d, true] as [string, ToolDef, boolean]),
  ...(READONLY ? [] : Object.entries(writeTools(db)).map(([n, d]) => [n, d, false] as [string, WriteToolDef, boolean])),
];

for (const [name, def, readOnly] of all) {
  server.registerTool(
    name,
    {
      title: def.title, description: def.description, inputSchema: def.input,
      annotations: { readOnlyHint: readOnly, destructiveHint: !readOnly && !!(def as WriteToolDef).destructive },
    },
    async (args: Record<string, unknown>) => {
      try {
        const data = (def.handler as (a: unknown) => unknown)(args);
        return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
      } catch (e) {
        const msg = e instanceof ToolError || e instanceof z.ZodError ? e.message : `Internal error: ${(e as Error).message}`;
        if (!(e instanceof ToolError)) console.error(e);
        return { isError: true, content: [{ type: "text" as const, text: msg }] };
      }
    },
  );
}

for (const [name, r] of Object.entries(resources(db))) {
  server.registerResource(name, r.uri, { title: r.title, description: r.description, mimeType: "application/json" }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(r.read()) }],
  }));
}

await server.connect(new StdioServerTransport());
console.error(`Japanese HQ MCP server ready (${READONLY ? "read-only" : "read + write"}).`);

for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { db.close(); process.exit(0); });
