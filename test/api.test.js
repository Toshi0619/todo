const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server");

let dir;
let dataFile;
const servers = [];

async function start() {
  const server = createApp({ dataFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  return async function call(method, pathname, body) {
    const res = await fetch(base + pathname, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, body: json, type: res.headers.get("content-type") };
  };
}

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "todo-test-"));
  dataFile = path.join(dir, "todos.json");
});

after(async () => {
  for (const s of servers) {
    s.closeAllConnections?.();
    await new Promise((resolve) => s.close(resolve));
  }
  await fs.rm(dir, { recursive: true, force: true });
});

test("追加・更新・削除の一連の流れ", async () => {
  const call = await start();
  assert.deepEqual((await call("GET", "/api/todos")).body, []);

  const created = await call("POST", "/api/todos", { title: "  牛乳を買う  ", due: "2026-12-24" });
  assert.equal(created.status, 201);
  assert.equal(created.body.title, "牛乳を買う");
  assert.equal(created.body.done, false);
  assert.equal(created.body.due, "2026-12-24");
  const id = created.body.id;

  const toggled = await call("PATCH", `/api/todos/${id}`, { done: true });
  assert.equal(toggled.status, 200);
  assert.equal(toggled.body.done, true);
  assert.equal(toggled.body.title, "牛乳を買う");

  const edited = await call("PATCH", `/api/todos/${id}`, { title: "豆乳を買う", due: null });
  assert.equal(edited.body.title, "豆乳を買う");
  assert.equal(edited.body.due, null);
  assert.equal(edited.body.done, true);

  const saved = JSON.parse(await fs.readFile(dataFile, "utf8"));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].title, "豆乳を買う");

  assert.equal((await call("DELETE", `/api/todos/${id}`)).status, 204);
  assert.equal((await call("DELETE", `/api/todos/${id}`)).status, 404);
  assert.equal((await call("PATCH", `/api/todos/${id}`, { done: false })).status, 404);
  assert.deepEqual((await call("GET", "/api/todos")).body, []);
});

test("入力チェック", async () => {
  const call = await start();
  for (const body of [{}, { title: "   " }, { title: 123 }, { title: "x".repeat(201) }]) {
    assert.equal((await call("POST", "/api/todos", body)).status, 400, JSON.stringify(body).slice(0, 40));
  }
  for (const due of ["2026-02-30", "2026/12/24", "tomorrow", 20261224]) {
    assert.equal((await call("POST", "/api/todos", { title: "a", due })).status, 400, String(due));
  }
  assert.equal((await call("POST", "/api/todos", "{broken")).status, 400);
  assert.equal((await call("POST", "/api/todos", "[]")).status, 400);
  assert.equal((await call("POST", "/api/todos", { title: "x".repeat(20000) })).status, 413);

  const { body: todo } = await call("POST", "/api/todos", { title: "ok", due: "" });
  assert.equal(todo.due, null);
  assert.equal((await call("PATCH", `/api/todos/${todo.id}`, { done: "yes" })).status, 400);
  assert.equal((await call("PATCH", `/api/todos/${todo.id}`, { title: "" })).status, 400);
  assert.equal((await call("PUT", `/api/todos/${todo.id}`, {})).status, 405);
  assert.equal((await call("DELETE", "/api/todos")).status, 405);
  await call("DELETE", `/api/todos/${todo.id}`);
});

test("完了済みの一括削除", async () => {
  const call = await start();
  const ids = [];
  for (const title of ["A", "B", "C"]) ids.push((await call("POST", "/api/todos", { title })).body.id);
  await call("PATCH", `/api/todos/${ids[0]}`, { done: true });
  await call("PATCH", `/api/todos/${ids[2]}`, { done: true });

  const res = await call("DELETE", "/api/todos?done=true");
  assert.deepEqual(res.body, { removed: 2 });
  const rest = (await call("GET", "/api/todos")).body;
  assert.deepEqual(rest.map((t) => t.title), ["B"]);
  await call("DELETE", `/api/todos/${ids[1]}`);
});

test("同時リクエストでも取りこぼさず、再起動後も残る", async () => {
  const call = await start();
  await Promise.all(Array.from({ length: 20 }, (_, i) => call("POST", "/api/todos", { title: `t${i}` })));
  assert.equal((await call("GET", "/api/todos")).body.length, 20);

  const reopened = await start(); // 同じファイルを読む別インスタンス
  assert.equal((await reopened("GET", "/api/todos")).body.length, 20);
});

test("静的ファイル", async () => {
  const call = await start();
  const index = await call("GET", "/");
  assert.equal(index.status, 200);
  assert.match(index.type, /text\/html/);
  assert.equal((await call("GET", "/app.js")).status, 200);
  assert.equal((await call("GET", "/nope.html")).status, 404);
  assert.equal((await call("GET", "/api/unknown")).status, 404);
});
