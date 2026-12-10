"use strict";
// Tiny helpers shared by the two API routes (Vercel Node functions or the local server).
function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

async function body(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  let raw = "";
  for await (const c of req) { raw += c; if (raw.length > 800000) throw Object.assign(new Error("Request too large"), { status: 413 }); }
  return raw ? JSON.parse(raw) : {};
}

// A visitor may bring their own free key; it is used for this request only and never stored.
const userKey = (req, name) => {
  const v = String(req.headers[name] || "").trim();
  return /^[\w.-]{20,200}$/.test(v) ? v : "";
};

module.exports = { send, body, userKey };
