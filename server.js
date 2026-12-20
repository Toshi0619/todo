// Todo: 依存ゼロの Node.js サーバー（データは JSON ファイルに保存）
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createStore, HttpError } = require("./lib/store");

const PUBLIC_DIR = path.join(__dirname, "public");
const MAX_BODY = 16 * 1024;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "リクエストが大きすぎます");
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new HttpError(400, "JSON の形式が正しくありません");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new HttpError(400, "JSON オブジェクトを送ってください");
  }
  return body;
}

function createApp({ dataFile }) {
  const store = createStore(dataFile);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const notAllowed = () => sendJson(res, 405, { error: "許可されていないメソッドです" });
    try {
      // GET /api/todos, POST /api/todos, DELETE /api/todos?done=true（完了済みを一括削除）
      if (url.pathname === "/api/todos") {
        if (req.method === "GET") return sendJson(res, 200, await store.list());
        if (req.method === "POST") return sendJson(res, 201, await store.add(await readJson(req)));
        if (req.method === "DELETE" && url.searchParams.get("done") === "true") {
          return sendJson(res, 200, { removed: await store.clearDone() });
        }
        return notAllowed();
      }

      // PATCH /api/todos/:id, DELETE /api/todos/:id
      const match = url.pathname.match(/^\/api\/todos\/([0-9a-f-]+)$/i);
      if (match) {
        if (req.method === "PATCH") return sendJson(res, 200, await store.update(match[1], await readJson(req)));
        if (req.method === "DELETE") {
          await store.remove(match[1]);
          res.writeHead(204);
          return res.end();
        }
        return notAllowed();
      }

      if (url.pathname.startsWith("/api/")) return sendJson(res, 404, { error: "見つかりません" });
      if (req.method !== "GET" && req.method !== "HEAD") return notAllowed();

      // 静的ファイル
      const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const filePath = path.join(PUBLIC_DIR, rel);
      if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
        res.writeHead(403);
        return res.end();
      }
      const data = await fs.readFile(filePath);
      res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] ?? "application/octet-stream" });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch (err) {
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      if (err.code === "ENOENT" || err.code === "EISDIR") {
        res.writeHead(404);
        return res.end("Not found");
      }
      console.error(err);
      sendJson(res, 500, { error: "サーバーでエラーが発生しました" });
    }
  });
}

module.exports = { createApp };

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3001;
  const dataFile = process.env.DATA_FILE || path.join(__dirname, "data", "todos.json");
  createApp({ dataFile }).listen(PORT, () => {
    console.log(`Todo: http://localhost:${PORT}`);
  });
}
