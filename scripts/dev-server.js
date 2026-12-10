"use strict";
// Local server: serves public/ and the API routes, the same way Vercel does.
// Run: npm start. It lives in scripts/ so Vercel does not mistake it for the app's entry point.
const http = require("http");
const fs = require("fs");
const path = require("path");

for (const line of (fs.existsSync(".env") ? fs.readFileSync(".env", "utf8") : "").split("\n")) {
  const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const routes = { "/api/step": require("../api/step.js"), "/api/search": require("../api/search.js"), "/api/pdf": require("../api/pdf.js") };
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = path.join(__dirname, "..", "public");

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (routes[url.pathname]) return routes[url.pathname](req, res);
  const file = path.normalize(path.join(root, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(root)) { res.statusCode = 403; return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.statusCode = 404; return res.end("Not found"); }
    res.setHeader("Content-Type", (types[path.extname(file)] || "application/octet-stream") + "; charset=utf-8");
    res.end(data);
  });
}).listen(process.env.PORT || 3000, () => console.log("Strategy Workshop on http://localhost:" + (process.env.PORT || 3000) + (process.env.MOCK_AI === "1" ? " (mock AI)" : "")));
