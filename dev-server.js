/**
 * Local dev server (no dependencies):  node dev-server.js   ->  http://localhost:3000
 *  - serves this folder as a static site
 *  - handles POST /api/chat using GEMINI_API_KEY from the local .env file
 * Works alongside VS Code Live Server too: the assistant on 127.0.0.1:5500 calls this server for answers.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");

// 1) load .env BEFORE requiring chat-core (it reads GEMINI_MODEL at load time)
try {
  fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#") && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  });
} catch (_) { /* no .env: the bot will use its offline fallback */ }

const { handleChat } = require("./server/chat-core");
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".ico": "image/x-icon", ".mp4": "video/mp4", ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8", ".webp": "image/webp"
};

function cors(req, res) {
  const origin = req.headers.origin || "";
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Vary", "Origin");
  }
}

const server = http.createServer((req, res) => {
  cors(req, res);
  const url = decodeURIComponent((req.url || "/").split("?")[0]);

  if (url === "/api/chat") {
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    if (req.method !== "POST") { res.writeHead(405); return res.end(); }
    let raw = "";
    req.on("data", (c) => { raw += c; if (raw.length > 20000) req.destroy(); });
    req.on("end", async () => {
      let payload = {};
      try { payload = JSON.parse(raw || "{}"); } catch (_) { /* ignore */ }
      const { status, body } = await handleChat(payload, process.env.GEMINI_API_KEY);
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    });
    return;
  }

  // static files (never expose dotfiles like .env, or server code)
  let rel = path.normalize(url).replace(/^(\.\.[\\/])+/, "");
  if (rel.endsWith(path.sep) || rel === "") rel = path.join(rel, "index.html");
  const parts = rel.split(/[\\/]/).filter(Boolean);
  if (parts.some((p) => p.startsWith(".")) || parts[0] === "server" || parts[0] === "node_modules") {
    res.writeHead(404); return res.end("Not found");
  }
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(buf);
  });
});

server.listen(PORT, () => {
  console.log("Portfolio running at  http://localhost:" + PORT);
  console.log(process.env.GEMINI_API_KEY ? "Gemini key loaded from .env: assistant answers use Gemini." : "No GEMINI_API_KEY found: assistant uses its offline fallback.");
});
