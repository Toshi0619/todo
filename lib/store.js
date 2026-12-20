// Todo の保存先: JSON ファイル 1 つ。全操作を直列化し、書き込み成功後にだけメモリ上の状態を更新する。
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const MAX_TITLE = 200;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseTitle(value) {
  if (typeof value !== "string") throw new HttpError(400, "title は文字列で指定してください");
  const title = value.trim();
  if (!title) throw new HttpError(400, "やることを入力してください");
  if (title.length > MAX_TITLE) throw new HttpError(400, `やることは ${MAX_TITLE} 文字以内で入力してください`);
  return title;
}

// 期限は "YYYY-MM-DD"（存在する日付のみ）。空なら期限なし。
function parseDue(value) {
  if (value === undefined || value === null || value === "") return null;
  const valid =
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
  if (!valid) throw new HttpError(400, "期限は YYYY-MM-DD 形式で指定してください");
  return value;
}

function createStore(file) {
  let state = null;
  let queue = Promise.resolve();

  // 前の操作が失敗しても後続は動くようにキューをつなぐ
  function run(fn) {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  }

  async function load() {
    if (state) return state;
    try {
      const parsed = JSON.parse(await fs.readFile(file, "utf8"));
      if (!Array.isArray(parsed)) throw new Error(`${file} の形式が正しくありません`);
      state = parsed;
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
      state = [];
    }
    return state;
  }

  // 一時ファイルに書いてから rename して、途中で落ちてもファイルが壊れないようにする
  async function write(next) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(next, null, 2) + "\n");
    await fs.rename(tmp, file);
    state = next;
  }

  function indexOf(todos, id) {
    const i = todos.findIndex((t) => t.id === id);
    if (i < 0) throw new HttpError(404, "Todo が見つかりません");
    return i;
  }

  return {
    list: () => run(async () => (await load()).map((t) => ({ ...t }))),

    add: (input) =>
      run(async () => {
        const todos = await load();
        const todo = {
          id: crypto.randomUUID(),
          title: parseTitle(input.title),
          done: false,
          due: parseDue(input.due),
          createdAt: new Date().toISOString(),
        };
        await write([...todos, todo]);
        return { ...todo };
      }),

    update: (id, input) =>
      run(async () => {
        const todos = await load();
        const i = indexOf(todos, id);
        const patch = {};
        if ("title" in input) patch.title = parseTitle(input.title);
        if ("due" in input) patch.due = parseDue(input.due);
        if ("done" in input) {
          if (typeof input.done !== "boolean") throw new HttpError(400, "done は true / false で指定してください");
          patch.done = input.done;
        }
        const updated = { ...todos[i], ...patch };
        const next = todos.slice();
        next[i] = updated;
        await write(next);
        return { ...updated };
      }),

    remove: (id) =>
      run(async () => {
        const todos = await load();
        const i = indexOf(todos, id);
        await write(todos.filter((_, j) => j !== i));
      }),

    clearDone: () =>
      run(async () => {
        const todos = await load();
        const next = todos.filter((t) => !t.done);
        if (next.length !== todos.length) await write(next);
        return todos.length - next.length;
      }),
  };
}

module.exports = { createStore, HttpError, MAX_TITLE };
