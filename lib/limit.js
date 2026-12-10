"use strict";
// shortcut: in-memory per-IP counter, resets when the serverless instance restarts; move to a KV store if the site gets real traffic.
const hits = new Map();
const WINDOW = 60 * 60 * 1000;

function allow(ip, bucket, max) {
  const k = bucket + ":" + ip, now = Date.now();
  const list = (hits.get(k) || []).filter((t) => now - t < WINDOW);
  if (list.length >= max) { hits.set(k, list); return false; }
  list.push(now);
  hits.set(k, list);
  return true;
}

const clientIp = (req) => String(req.headers["x-forwarded-for"] || (req.socket && req.socket.remoteAddress) || "local").split(",")[0].trim();

module.exports = { allow, clientIp };
