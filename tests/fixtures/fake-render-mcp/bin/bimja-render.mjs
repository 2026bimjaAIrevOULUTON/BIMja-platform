// A stand-in for the rendering app's MCP server (bin/bimja-render.mjs mcp), for tests/chatgpt-gateway.mjs.
import readline from "node:readline";
const tools = ["render_engines", "viz_project", "navisworks_status"].map((name) => ({ name, description: name, inputSchema: { type: "object" } }));
readline.createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l); const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }) + "\n");
  if (m.method === "initialize") reply({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "bimja-render", version: "0" } });
  else if (m.method === "tools/list") reply({ tools });
  else if (m.method === "tools/call") reply({ content: [{ type: "text", text: JSON.stringify({ tool: m.params.name, args: m.params.arguments, cwd: process.cwd(), projects: process.env.BIMJA_PROJECTS }) }] });
});
