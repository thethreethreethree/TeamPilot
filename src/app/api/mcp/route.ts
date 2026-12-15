import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateApiKey, recordApiUsage } from "@/lib/api/publicApi";
import { MCP_TOOLS, runTool, ToolError } from "@/lib/api/mcpTools";

// generate_brief runs the same AI read as the deal page's brief, which allows 90 seconds.
export const maxDuration = 90;

/**
 * POST /api/mcp — EloState's MCP server (Engage plan E4; Gong M32 F32.1–F32.4), Streamable HTTP with JSON replies.
 * Claude, ChatGPT or Copilot connect with a company key that has the MCP scope (Protection → API keys), sent as
 * `Authorization: Bearer els_…`. Methods: initialize, notifications/initialized, ping, tools/list, tools/call.
 * Every request is recorded against the key (the usage report, F31.9). Read-only, except generate_brief, which saves the
 * brief it writes on the deal (recorded as written by the person who made the key).
 */
const PROTOCOL = "2025-03-26";
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const reply = (id: Rpc["id"], result: unknown) => NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: Rpc["id"], code: number, message: string) => NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function POST(req: Request) {
  const caller = await authenticateApiKey(req, "mcp", "/api/mcp");
  if (caller instanceof NextResponse) return caller;
  let msg: Rpc;
  try {
    msg = (await req.json()) as Rpc;
  } catch {
    await recordApiUsage(caller, "/api/mcp", 400);
    return fail(null, -32700, "Parse error");
  }
  if (Array.isArray(msg)) {
    await recordApiUsage(caller, "/api/mcp", 400);
    return fail(null, -32600, "Send one request at a time.");
  }
  // `null`, a number or a string is valid JSON but not a request: reading .method off null threw, an unhandled 500.
  if (typeof msg !== "object" || msg === null) {
    await recordApiUsage(caller, "/api/mcp", 400);
    return fail(null, -32600, "Invalid Request");
  }
  const method = msg.method ?? "";
  // Recorded with the outcome (review 2026-12-14): a failed tool call or an unknown method is not a 200 in the usage
  // report. JSON-RPC answers stay HTTP 200 either way; only the record says what happened.
  const route = `/api/mcp ${method}`.slice(0, 80);
  const record = (status: number) => recordApiUsage(caller, route, status);
  if (method === "notifications/initialized" || method.startsWith("notifications/")) {
    await record(202);
    return new NextResponse(null, { status: 202 });
  }
  if (method === "initialize") {
    await record(200);
    return reply(msg.id, {
      protocolVersion: PROTOCOL,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "elostate", version: "1.0.0" },
      instructions: "EloState sales data: deals, accounts, contacts, AI deal briefs, and answers from call transcripts. Read-only, except generate_brief saves the brief it writes on the deal.",
    });
  }
  if (method === "ping") {
    await record(200);
    return reply(msg.id, {});
  }
  if (method === "tools/list") {
    await record(200);
    return reply(msg.id, { tools: MCP_TOOLS });
  }
  if (method === "tools/call") {
    const name = String(msg.params?.name ?? "");
    const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
    try {
      const text = await runTool(createAdminClient(), caller.companyId, name, args, caller.createdBy);
      await record(200);
      return reply(msg.id, { content: [{ type: "text", text }] });
    } catch (e) {
      if (e instanceof ToolError) {
        await record(400);
        return reply(msg.id, { content: [{ type: "text", text: e.message }], isError: true });
      }
      await record(500);
      console.error(`[mcp] tool ${name} failed key=${caller.keyId}: ${e instanceof Error ? e.message : String(e)}`);
      return reply(msg.id, { content: [{ type: "text", text: "EloState couldn't read that just now. Try again." }], isError: true });
    }
  }
  await record(404);
  return fail(msg.id, -32601, `Method not found: ${method}`);
}

/** GET: this server doesn't open a server-to-client stream (plain JSON replies only). */
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
