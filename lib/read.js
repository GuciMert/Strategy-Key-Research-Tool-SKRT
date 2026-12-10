"use strict";
// The two open sources a browser cannot reach itself, because they send no CORS headers:
// SEC EDGAR figures and the text of news articles.
const dns = require("dns").promises;
const net = require("net");
const { numFact, stems } = require("../public/open.js");

const MAX_TEXT = 6000;
const SITE = process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : "";
const UA = "StrategyWorkshop/1.0 (" + (process.env.CONTACT || SITE || "open-source research tool") + ")";
async function get(url, ms) {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(ms || 8000) });
  if (!res.ok) throw new Error(new URL(url).hostname + " answered " + res.status);
  return res.json();
}

// ---------- SEC EDGAR (the SEC asks automated clients to name a contact, so this runs only when CONTACT is set) ----------
const SEC = [["revenue", [["us-gaap", "Revenues"], ["us-gaap", "RevenueFromContractWithCustomerExcludingAssessedTax"], ["ifrs-full", "Revenue"]]],
  ["net income", [["us-gaap", "NetIncomeLoss"], ["ifrs-full", "ProfitLoss"]]],
  ["operating income", [["us-gaap", "OperatingIncomeLoss"]]],
  ["total assets", [["us-gaap", "Assets"], ["ifrs-full", "Assets"]]]];
let tickers = null;
const plain = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\b(inc|corp|corporation|plc|ltd|co|company|holdings|group|sa|ag|nv)\b/g, "").replace(/\s+/g, " ").trim();
async function secFacts(names) {
  if (!process.env.CONTACT) return null;
  if (!tickers) tickers = Object.values(await get("https://www.sec.gov/files/company_tickers.json", 10000));
  const want = names.map(plain).filter(Boolean);
  const co = tickers.find((t) => want.includes(plain(t.title)));
  if (!co) return null;
  const cik = String(co.cik_str).padStart(10, "0");
  const lines = (await Promise.all(SEC.map(async ([label, concepts]) => {
    const series = (await Promise.all(concepts.map(([tax, tag]) =>
      get("https://data.sec.gov/api/xbrl/companyconcept/CIK" + cik + "/" + tax + "/" + tag + ".json", 8000).then((d) => {
        const unit = d.units && (d.units.USD ? "USD" : Object.keys(d.units)[0]);
        const byEnd = {};
        for (const x of (unit && d.units[unit]) || []) {
          if (!/^(10-K|20-F|40-F)/.test(x.form) || x.fp !== "FY") continue;
          if (x.start && (Date.parse(x.end) - Date.parse(x.start)) / 864e5 < 300) continue; // full-year figures only
          byEnd[x.end] = { v: x.val, y: x.end.slice(0, 4), end: x.end, unit: unit === "USD" ? "US dollars" : unit };
        }
        return Object.values(byEnd).sort((a, b) => b.end.localeCompare(a.end));
      }).catch(() => [])))).filter((s) => s.length).sort((a, b) => b[0].end.localeCompare(a[0].end))[0];
    return series ? numFact(label, co.title, series[0], series[0].unit, series.find((x) => Number(x.y) === Number(series[0].y) - 1)) : "";
  }))).filter(Boolean);
  if (!lines.length) return null;
  return { title: "SEC EDGAR: " + co.title + ", figures from annual filings", url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=" + cik + "&type=10-K", date: "", text: lines.join(" "), snippet: lines[0] };
}

// ---------- news articles ----------
// The visitor's browser asks GDELT for the article list (GDELT refuses connections from cloud hosts and allows browsers),
// then sends the links here to be read. The links therefore come from outside, so every hop is checked before it is fetched.
const BOILER = /cookie|subscribe|newsletter|sign up|sign in|all rights reserved|click here|advertis|privacy policy|terms of (use|service)|javascript|follow us|share this/i;
function articleText(html) {
  const paras = String(html).replace(/<(script|style|noscript|nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, " ").match(/<p[\s>][\s\S]*?<\/p>/gi) || [];
  return paras.map((p) => p.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;|&#34;|&ldquo;|&rdquo;/g, '"').replace(/&#39;|&apos;|&rsquo;|&lsquo;|&#8217;/g, "'").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 80 && !BOILER.test(p)).join(" ").slice(0, MAX_TEXT);
}
const PRIVATE = /^(0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::|f[cd]|fe80)/i;
async function publicUrl(u) {
  let x;
  try { x = new URL(u); } catch (e) { return false; }
  if (!/^https?:$/.test(x.protocol) || x.port || net.isIP(x.hostname) || !/[a-z]\.[a-z]{2,}$/i.test(x.hostname)) return false;
  const addrs = await dns.lookup(x.hostname, { all: true }).catch(() => []);
  return addrs.length > 0 && addrs.every((a) => !PRIVATE.test(a.address));
}
// shortcut: the address is checked just before connecting, not pinned, so a DNS answer could change in between; pin the socket address if this ever runs next to private services.
async function readPage(url) {
  for (let hop = 0; hop < 4; hop++) {
    if (!(await publicUrl(url))) throw new Error("address not allowed");
    const res = await fetch(url, { redirect: "manual", headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(6000) });
    const to = res.status >= 300 && res.status < 400 && res.headers.get("location");
    if (to) { url = new URL(to, url).href; continue; }
    if (!res.ok || !/html/.test(res.headers.get("content-type") || "")) throw new Error("not a readable page");
    return (await res.text()).slice(0, 600000);
  }
  throw new Error("too many redirects");
}
async function readArticles(company, articles) {
  const token = stems(company)[0] || company.toLowerCase();
  const out = await Promise.all(articles.slice(0, 5).map(async (a) => {
    try {
      const text = articleText(await readPage(a.url));
      if (text.length < 400 || !text.toLowerCase().includes(token)) return null;
      return { title: a.title.slice(0, 180) + (a.domain ? " (" + a.domain + ")" : ""), url: a.url, date: /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : "", text: text, snippet: text.slice(0, 400) };
    } catch (e) { return null; }
  }));
  return out.filter(Boolean);
}

module.exports = { secFacts, readArticles, publicUrl };
