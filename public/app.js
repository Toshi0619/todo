// Todo フロントエンド（素の JS）
const $ = (sel) => document.querySelector(sel);
const listEl = $("#list");
const emptyEl = $("#empty");
const statusEl = $("#status");
const addForm = $("#add-form");
const titleInput = $("#new-title");
const dueInput = $("#new-due");
const footerEl = $("#list-footer");
const remainingEl = $("#remaining");
const clearBtn = $("#clear-done");

const FILTERS = {
  all: () => true,
  active: (t) => !t.done,
  done: (t) => t.done,
};
const EMPTY_TEXT = {
  all: "Todo はまだありません。上のフォームから追加しましょう。",
  active: "未完了の Todo はありません 🎉",
  done: "完了した Todo はありません。",
};
const WEEKDAYS = "日月火水木金土";

let todos = [];
let loaded = false;
let editingId = null;

// ---------- ユーティリティ ----------

function currentFilter() {
  const f = location.hash.slice(1);
  return Object.hasOwn(FILTERS, f) ? f : "all";
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("aria-") || key.startsWith("data-")) node.setAttribute(key, value);
    else node[key] = value;
  }
  node.append(...children);
  return node;
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `エラーが発生しました (${res.status})`);
  return data;
}

function showError(err) {
  statusEl.textContent = err.message;
  statusEl.classList.add("error");
}

function clearStatus() {
  statusEl.textContent = "";
  statusEl.classList.remove("error");
}

// 期限の表示用情報（ローカル日付で今日と比較）
function dueInfo(due) {
  if (!due) return null;
  const [y, m, d] = due.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((date - today) / 86400000);
  const year = y === today.getFullYear() ? "" : `${y}/`;
  const label = `${year}${m}/${d}(${WEEKDAYS[date.getDay()]})`;
  if (diff < 0) return { label, state: "overdue", note: "期限切れ" };
  if (diff === 0) return { label, state: "today", note: "今日" };
  if (diff === 1) return { label, state: "soon", note: "明日" };
  return { label, state: "", note: "" };
}

// 未完了 → 期限が近い順（期限なしは後ろ）→ 作成順
function sortTodos(list) {
  const byDue = (a, b) => (a === b ? 0 : !a ? 1 : !b ? -1 : a.localeCompare(b));
  return [...list].sort(
    (a, b) => a.done - b.done || byDue(a.due, b.due) || a.createdAt.localeCompare(b.createdAt),
  );
}

// ---------- 描画 ----------

function renderItem(t) {
  const info = dueInfo(t.due);
  const classes = ["todo", t.done && "done", !t.done && info?.state].filter(Boolean);
  const li = el("li", { className: classes.join(" "), "data-id": t.id });

  const toggle = el("input", { type: "checkbox", className: "toggle", checked: t.done, "aria-label": `「${t.title}」を完了にする` });
  const body = el("div", { className: "body" }, el("span", { className: "title", textContent: t.title, title: "ダブルクリックで編集" }));
  if (info) {
    const note = !t.done && info.note ? ` · ${info.note}` : "";
    body.append(el("span", { className: "due", textContent: `期限 ${info.label}${note}` }));
  }
  const editBtn = el("button", { type: "button", className: "icon edit", textContent: "✎", title: "編集", "aria-label": `「${t.title}」を編集` });
  const delBtn = el("button", { type: "button", className: "icon delete", textContent: "✕", title: "削除", "aria-label": `「${t.title}」を削除` });

  li.append(toggle, body, editBtn, delBtn);
  return li;
}

function renderEditor(t) {
  const form = el(
    "form",
    { className: "edit-form" },
    el("input", { type: "text", name: "title", className: "edit-title", value: t.title, maxLength: 200, required: true, "aria-label": "やること" }),
    el("input", { type: "date", name: "due", value: t.due ?? "", "aria-label": "期限（任意）" }),
    el("button", { type: "submit", textContent: "保存" }),
    el("button", { type: "button", className: "cancel", textContent: "キャンセル" }),
  );
  return el("li", { className: "todo editing", "data-id": t.id }, form);
}

function render() {
  const filter = currentFilter();

  for (const a of document.querySelectorAll(".filters a")) {
    const f = a.dataset.filter;
    a.classList.toggle("active", f === filter);
    if (f === filter) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
    a.querySelector(".count").textContent = todos.filter(FILTERS[f]).length;
  }

  const visible = sortTodos(todos.filter(FILTERS[filter]));
  listEl.replaceChildren(...visible.map((t) => (t.id === editingId ? renderEditor(t) : renderItem(t))));

  emptyEl.hidden = !loaded || visible.length > 0;
  emptyEl.textContent = EMPTY_TEXT[filter];

  footerEl.hidden = todos.length === 0;
  remainingEl.textContent = `未完了 ${todos.filter((t) => !t.done).length} 件`;
  clearBtn.disabled = !todos.some((t) => t.done);
}

// ---------- 操作 ----------

async function load({ quiet = false } = {}) {
  if (!quiet) statusEl.textContent = "読み込み中…";
  try {
    todos = await api("GET", "/api/todos");
    loaded = true;
    clearStatus();
  } catch (err) {
    showError(err);
  }
  render();
}

async function updateTodo(id, patch) {
  try {
    const updated = await api("PATCH", `/api/todos/${id}`, patch);
    todos = todos.map((t) => (t.id === id ? updated : t));
    clearStatus();
    return true;
  } catch (err) {
    showError(err);
    return false;
  }
}

function startEdit(id) {
  editingId = id;
  render();
  const input = listEl.querySelector(".edit-title");
  input?.focus();
  input?.select();
}

function stopEdit() {
  editingId = null;
  render();
}

addForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = titleInput.value.trim();
  if (!title) return;
  const btn = addForm.querySelector("button");
  btn.disabled = true;
  try {
    const todo = await api("POST", "/api/todos", { title, due: dueInput.value || null });
    todos.push(todo);
    addForm.reset();
    clearStatus();
    // 「完了」タブ表示中に追加したら、追加したものが見えるように切り替える
    if (currentFilter() === "done") location.hash = "";
    render();
  } catch (err) {
    showError(err);
  } finally {
    btn.disabled = false;
    titleInput.focus();
  }
});

const idOf = (node) => node.closest("[data-id]")?.dataset.id;

listEl.addEventListener("change", async (e) => {
  if (!e.target.matches(".toggle")) return;
  await updateTodo(idOf(e.target), { done: e.target.checked });
  render(); // 失敗時もチェック状態をサーバーの値に戻す
});

listEl.addEventListener("click", async (e) => {
  const id = idOf(e.target);
  if (!id) return;
  if (e.target.closest(".edit")) return startEdit(id);
  if (e.target.closest(".cancel")) return stopEdit();
  if (e.target.closest(".delete")) {
    try {
      await api("DELETE", `/api/todos/${id}`);
      todos = todos.filter((t) => t.id !== id);
      clearStatus();
    } catch (err) {
      showError(err);
    }
    render();
  }
});

listEl.addEventListener("dblclick", (e) => {
  if (e.target.matches(".title")) startEdit(idOf(e.target));
});

listEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  const ok = await updateTodo(idOf(e.target), { title: form.get("title"), due: form.get("due") || null });
  if (ok) stopEdit(); // 失敗時は入力内容を残したまま編集を続けられる
});

listEl.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && editingId) stopEdit();
});

clearBtn.addEventListener("click", async () => {
  const count = todos.filter((t) => t.done).length;
  if (!count || !confirm(`完了済みの ${count} 件を削除しますか？`)) return;
  try {
    await api("DELETE", "/api/todos?done=true");
    todos = todos.filter((t) => !t.done);
    clearStatus();
  } catch (err) {
    showError(err);
  }
  render();
});

window.addEventListener("hashchange", () => {
  editingId = null;
  render();
});

// 別タブ・別端末での変更を、タブに戻ってきたときに反映する
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !editingId) load({ quiet: true });
});

load();
