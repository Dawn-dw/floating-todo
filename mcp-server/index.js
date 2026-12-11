#!/usr/bin/env node
import readline from "node:readline";
import { handleJsonRpcMessage, SERVER_NAME, SERVER_VERSION } from "./protocol.js";
import { FileTodoStore } from "./store.js";

function parseArgs(argv) {
  const opts = {
    explicitDataPath: null,
    mcpUrl: null,
    standalone: false,
    help: false,
    version: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--data-path" && argv[i + 1]) {
      opts.explicitDataPath = argv[++i];
    } else if (a === "--mcp-url" && argv[i + 1]) {
      opts.mcpUrl = argv[++i];
    } else if (a === "--standalone") {
      opts.standalone = true;
    } else if (a === "-h" || a === "--help") {
      opts.help = true;
    } else if (a === "-v" || a === "--version") {
      opts.version = true;
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

if (opts.version) {
  process.stdout.write(`${SERVER_NAME} ${SERVER_VERSION}\n`);
  process.exit(0);
}

if (opts.help) {
  process.stdout.write(
    [
      `${SERVER_NAME} MCP stdio server v${SERVER_VERSION}`,
      "",
      "Usage: node mcp-server/index.js [options]",
      "",
      "Options:",
      "  --data-path <path>   Custom path to floating-todo data.json",
      "  --mcp-url <url>      Running app HTTP MCP URL (e.g. http://127.0.0.1:21789/mcp)",
      "  --standalone         Always read/write data.json directly without HTTP proxy",
      "  -v, --version        Print version",
      "  -h, --help           Show help",
      "",
      "Environment variables:",
      "  FLOATING_TODO_DATA_PATH   Custom path to data.json",
      "  FLOATING_TODO_MCP_URL     Override running app HTTP MCP URL",
      "  FLOATING_TODO_STANDALONE  Set to 1 to disable HTTP proxy",
      "",
    ].join("\n")
  );
  process.exit(0);
}

const store = new FileTodoStore(opts.explicitDataPath);

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

let queue = Promise.resolve();

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", (rawLine) => {
  const line = rawLine.trim();
  if (!line) return;

  queue = queue
    .then(async () => {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch (err) {
        writeMessage({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: `Parse error: ${err.message}` },
        });
        return;
      }

      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          writeMessage({
            jsonrpc: "2.0",
            id: null,
            error: { code: -32600, message: "Empty batch" },
          });
          return;
        }
        const results = [];
        for (const item of parsed) {
          const res = await handleJsonRpcMessage(store, item, opts);
          if (res !== null) results.push(res);
        }
        if (results.length > 0) writeMessage(results);
        return;
      }

      const res = await handleJsonRpcMessage(store, parsed, opts);
      if (res !== null) writeMessage(res);
    })
    .catch((err) => {
      process.stderr.write(`[floating-todo-mcp] unexpected error: ${err?.stack || err}\n`);
    });
});

rl.on("close", () => {
  queue.finally(() => process.exit(0));
});
