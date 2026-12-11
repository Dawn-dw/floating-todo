import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { handleJsonRpcMessage } from "./protocol.js";
import {
  FileTodoStore,
  parseQuickInput,
  rollOverIfNeeded,
  todayIso,
} from "./store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENTRY_FILE = path.join(__dirname, "index.js");

function makeTempDataPath() {
  return path.join(
    os.tmpdir(),
    `floating-todo-mcp-test-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  );
}

test("parseQuickInput recognizes relative days, weekdays, calendar dates, and times", () => {
  const base = new Date(2026, 11, 11); // 2026-12-11 (Friday)

  assert.deepEqual(parseQuickInput("明天 15:00 提交方案", base, base), {
    date: "2026-12-12",
    day: "tomorrow",
    time: "15:00",
    title: "提交方案",
  });
  assert.deepEqual(parseQuickInput("后天 下午3点半 项目复盘", base, base), {
    date: "2026-12-13",
    day: "dayAfterTomorrow",
    time: "15:30",
    title: "项目复盘",
  });
  assert.deepEqual(parseQuickInput("2026-12-25 10:00 圣诞发版", base, base), {
    date: "2026-12-25",
    day: "2026-12-25",
    time: "10:00",
    title: "圣诞发版",
  });
  assert.deepEqual(parseQuickInput("12月20日 晚上8点15分 健身", base, base), {
    date: "2026-12-20",
    day: "2026-12-20",
    time: "20:15",
    title: "健身",
  });
  assert.deepEqual(parseQuickInput("下周三 14:30 评审", base, base), {
    date: "2026-12-16",
    day: "2026-12-16",
    time: "14:30",
    title: "评审",
  });
});

test("rollOverIfNeeded keeps completed history on past dates and carries overdue incomplete items", () => {
  const now = new Date(2026, 11, 11); // 2026-12-11
  const state = {
    viewMode: "day",
    selectedDate: "2026-12-09",
    selectedDay: "today",
    itemsByDate: {
      "2026-12-09": [
        { id: "a", title: "过期未完成", completed: false, notified: true },
        { id: "b", title: "过期已完成", completed: true, notified: true },
      ],
      "2026-12-10": [{ id: "c", title: "昨日未完成", completed: false, notified: false }],
      "2026-12-11": [{ id: "d", title: "今日原有", completed: false, notified: true }],
    },
    recurringItems: [
      { id: "r1", title: "喝水", completed: true, streak: 3, lastDone: "2026-12-09" },
      { id: "r2", title: "跑步", completed: true, streak: 5, lastDone: "2026-12-10" },
    ],
    settings: {},
    memo: { text: "", expanded: false },
    lastActiveDate: "2026-12-09",
  };

  assert.equal(rollOverIfNeeded(state, now), true);
  assert.equal(state.lastActiveDate, "2026-12-11");
  assert.equal(state.selectedDate, "2026-12-11");
  // Completed past history preserved on 2026-12-09
  assert.deepEqual(
    state.itemsByDate["2026-12-09"].map((i) => i.id),
    ["b"]
  );
  // Overdue incomplete carried to today
  assert.deepEqual(
    state.itemsByDate["2026-12-11"].map((i) => i.id),
    ["d", "a", "c"]
  );
  assert.equal(state.itemsByDate["2026-12-11"][1].notified, false);
  assert.equal(state.recurringItems[0].streak, 0);
  assert.equal(state.recurringItems[1].streak, 5);
  assert.equal(state.recurringItems[1].completed, false);
});

test("all 18 MCP tools and 5 resources work end-to-end including week/month plans", async () => {
  const dataPath = makeTempDataPath();
  const store = new FileTodoStore(dataPath);
  const opts = { standalone: true };

  try {
    const init = await handleJsonRpcMessage(
      store,
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
      opts
    );
    assert.equal(init.result.serverInfo.name, "floating-todo");

    const tools = await handleJsonRpcMessage(
      store,
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      opts
    );
    assert.equal(tools.result.tools.length, 18);

    const resources = await handleJsonRpcMessage(
      store,
      { jsonrpc: "2.0", id: 21, method: "resources/list" },
      opts
    );
    assert.equal(resources.result.resources.length, 5);

    // add_todo on a specific calendar date via quickInput
    const addRes = await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "add_todo",
          arguments: { quickInput: "2026-12-25 15:00 提交设计稿", detail: "https://example.com" },
        },
      },
      opts
    );
    const added = addRes.result.structuredContent;
    assert.equal(added.date, "2026-12-25");
    assert.equal(added.item.title, "提交设计稿");
    assert.equal(added.item.time, "15:00");

    // get_week_plan & get_month_plan
    const weekRes = await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 31,
        method: "tools/call",
        params: { name: "get_week_plan", arguments: { date: "2026-12-25" } },
      },
      opts
    );
    assert.equal(weekRes.result.structuredContent.days.length, 7);
    assert.equal(weekRes.result.structuredContent.summary.total, 1);

    const monthRes = await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 32,
        method: "tools/call",
        params: { name: "get_month_plan", arguments: { year: 2026, month: 12 } },
      },
      opts
    );
    assert.equal(monthRes.result.structuredContent.summary.total, 1);
    assert.equal(monthRes.result.structuredContent.itemsByDate["2026-12-25"].length, 1);

    // update_todo + move_todo to arbitrary date
    const updRes = await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "update_todo",
          arguments: { id: added.item.id, title: "提交终版设计稿", time: "16:30" },
        },
      },
      opts
    );
    assert.equal(updRes.result.structuredContent.item.title, "提交终版设计稿");

    const moveRes = await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "move_todo", arguments: { id: added.item.id, toDate: "2026-12-28" } },
      },
      opts
    );
    assert.equal(moveRes.result.structuredContent.toDate, "2026-12-28");

    // set_todo_completed + clear_completed_todos
    const compRes = await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "set_todo_completed", arguments: { id: added.item.id, completed: true } },
      },
      opts
    );
    assert.equal(compRes.result.structuredContent.item.completed, true);

    const clearRes = await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "clear_completed_todos", arguments: { date: "2026-12-28" } },
      },
      opts
    );
    assert.equal(clearRes.result.structuredContent.removedCount, 1);

    // recurring workflow
    const addRec = await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "add_recurring_todo", arguments: { title: "喝水 09:00" } },
      },
      opts
    );
    const rec = addRec.result.structuredContent.item;
    assert.equal(rec.title, "喝水");
    assert.equal(rec.time, "09:00");

    const doneRec = await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "set_recurring_completed", arguments: { id: rec.id, completed: true } },
      },
      opts
    );
    assert.equal(doneRec.result.structuredContent.item.streak, 1);
    assert.equal(doneRec.result.structuredContent.item.lastDone, todayIso());

    // memo + resources/read
    await handleJsonRpcMessage(
      store,
      {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: { name: "update_memo", arguments: { text: "会议号 12345", enableMemo: true } },
      },
      opts
    );
    const weekResource = await handleJsonRpcMessage(
      store,
      { jsonrpc: "2.0", id: 15, method: "resources/read", params: { uri: "todo://week" } },
      opts
    );
    assert.equal(JSON.parse(weekResource.result.contents[0].text).days.length, 7);

    const monthResource = await handleJsonRpcMessage(
      store,
      { jsonrpc: "2.0", id: 16, method: "resources/read", params: { uri: "todo://month" } },
      opts
    );
    assert.ok(JSON.parse(monthResource.result.contents[0].text).daysInMonth >= 28);
  } finally {
    if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
  }
});

test("stdio child process handles MCP handshake and tool calls", async () => {
  const dataPath = makeTempDataPath();
  try {
    const child = spawn(process.execPath, [ENTRY_FILE, "--data-path", dataPath, "--standalone"], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const lines = [];
    let buffer = "";
    const waiters = [];

    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (buffer.includes("\n")) {
        const idx = buffer.indexOf("\n");
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line) {
          const parsed = JSON.parse(line);
          if (waiters.length > 0) waiters.shift()(parsed);
          else lines.push(parsed);
        }
      }
    });

    const nextMsg = () =>
      lines.length > 0
        ? Promise.resolve(lines.shift())
        : new Promise((resolve) => waiters.push(resolve));

    const send = (obj) => child.stdin.write(`${JSON.stringify(obj)}\n`);

    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
    const initResp = await nextMsg();
    assert.equal(initResp.id, 1);
    assert.equal(initResp.result.serverInfo.name, "floating-todo");

    send({ jsonrpc: "2.0", method: "notifications/initialized" });

    send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "add_todo", arguments: { title: "测试 stdio 待办", date: "2026-12-22" } },
    });
    const addResp = await nextMsg();
    assert.equal(addResp.id, 2);
    assert.equal(addResp.result.structuredContent.date, "2026-12-22");

    child.stdin.end();
    await new Promise((resolve) => child.on("close", resolve));

    const saved = JSON.parse(fs.readFileSync(dataPath, "utf8"));
    assert.equal(saved.itemsByDate["2026-12-22"].length, 1);
    assert.equal(saved.itemsByDate["2026-12-22"][0].title, "测试 stdio 待办");
  } finally {
    if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
  }
});

test("hybrid mode proxies to running HTTP MCP when reachable and falls back when offline", async () => {
  const dataPath = makeTempDataPath();
  const store = new FileTodoStore(dataPath);
  let proxiedCalls = 0;

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      proxiedCalls += 1;
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            content: [{ type: "text", text: JSON.stringify({ via: "http-proxy" }) }],
            structuredContent: { via: "http-proxy" },
          },
        })
      );
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const mcpUrl = `http://127.0.0.1:${port}/mcp`;

  try {
    const onlineResp = await handleJsonRpcMessage(
      store,
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_todos", arguments: {} } },
      { mcpUrl }
    );
    assert.equal(proxiedCalls, 1);
    assert.equal(onlineResp.result.structuredContent.via, "http-proxy");

    await new Promise((resolve) => server.close(resolve));

    const offlineResp = await handleJsonRpcMessage(
      store,
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_todos", arguments: {} } },
      { mcpUrl }
    );
    assert.equal(offlineResp.result.structuredContent.date, todayIso());
    assert.deepEqual(offlineResp.result.structuredContent.itemsByDay.today, []);
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
  }
});
