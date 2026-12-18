import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { runOneShotCli } from "./cli/runCli.js";
import { startStreamableHttpMcpServer } from "./server/createHttpMcpServer.js";
import { createRealMcpServer } from "./server/createMcpServer.js";

export const runMain = async (argv: readonly string[]): Promise<void> => {
  if (argv[0] === "mcp" && argv[1] !== "doctor") {
    if (argv.includes("--http")) {
      const pIdx = argv.indexOf("--port");
      const port = pIdx !== -1 && argv[pIdx + 1] ? Number(argv[pIdx + 1]) : 8790;
      const hIdx = argv.indexOf("--host");
      const host = hIdx !== -1 && argv[hIdx + 1] ? argv[hIdx + 1]! : "127.0.0.1";
      const running = await startStreamableHttpMcpServer({ port, host });
      process.stderr.write(
        `REAL Streamable HTTP MCP server listening on ${running.mcpUrl}\n`,
      );
      const cleanup = async () => {
        await running.close();
        process.exit(0);
      };
      process.once("SIGINT", () => void cleanup());
      process.once("SIGTERM", () => void cleanup());
      return;
    }
    const created = createRealMcpServer();
    const transport = new StdioServerTransport();
    const cleanup = async () => {
      await created.close();
      process.exit(0);
    };
    process.once("SIGINT", () => void cleanup());
    process.once("SIGTERM", () => void cleanup());
    await created.mcpServer.connect(transport);
    return;
  }

  const exitCode = await runOneShotCli(argv);
  process.exitCode = exitCode;
};

const isDirectExecution =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("/src/main.ts") ||
    process.argv[1].endsWith("/dist/main.js"));

if (isDirectExecution) {
  await runMain(process.argv.slice(2));
}
