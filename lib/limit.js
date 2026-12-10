"use strict";
// shortcut: counters live in memory, so they reset when the serverless instance restarts and are not shared between instances; move to a KV store if the site gets real traffic.
const hits = new Map();
const WINDOW = 60 * 60 * 1000;

// Burst guard: at most max requests per IP in a rolling hour.
function allow(ip, bucket, max) {
  const k = bucket + ":" + ip, now = Date.now();
  const list = (hits.get(k) || []).filter((t) => now - t < WINDOW);
  if (list.length >= max) { hits.set(k, list); return false; }
  list.push(now);
  hits.set(k, list);
  return true;
}

// Daily budgets (UTC day) for the site's own free API keys: one per visitor and one for the whole site.
const days = new Map();
const today = () => new Date().toISOString().slice(0, 10);
function used(key) {
  const d = days.get(key);
  return d && d.day === today() ? d.n : 0;
}
// Takes one unit from the visitor's and the site's budget. Returns "" when allowed, else "visitor" or "site".
function spend(bucket, ip, visitorMax, siteMax) {
  const v = bucket + ":" + ip, s = bucket + ":site";
  if (used(v) >= visitorMax) return "visitor";
  if (used(s) >= siteMax) return "site";
  if (days.size > 5000) for (const [k, d] of days) if (d.day !== today()) days.delete(k);
  for (const k of [v, s]) days.set(k, { day: today(), n: used(k) + 1 });
  return "";
}

const clientIp = (req) => String(req.headers["x-forwarded-for"] || (req.socket && req.socket.remoteAddress) || "local").split(",")[0].trim();

module.exports = { allow, spend, clientIp };
