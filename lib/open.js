"use strict";
// Keyless research: open data sources that need no account.
// Wikipedia (text), Wikidata (company facts), World Bank (home-country economy),
// SEC EDGAR (filed financials, US filers), GDELT (news of the last three months).
// Structured facts are written out as plain sentences so the rest of the pipeline
// (quoting, citation, quote checking) treats them like any other source.

const MAX_TEXT = 6000;
const UA = "StrategyWorkshop/1.0 (" + (process.env.CONTACT || "open-source research tool") + ")";
const BUSINESS = /compan|corporation|business|manufacturer|retailer|bank|airline|conglomerate|multinational|enterprise|brand|firm|maker|chain|group|operator|provider|producer|startup|publisher|studio|carrier|insurer|developer/i;

async function get(url, ms, asText, headers) {
  const res = await fetch(url, { headers: Object.assign({ "User-Agent": UA, Accept: asText ? "text/html" : "application/json" }, headers), signal: AbortSignal.timeout(ms || 8000) });
  if (!res.ok) throw new Error(new URL(url).hostname + " answered " + res.status);
  return asText ? res.text() : res.json();
}
const qs = (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
const wikiApi = (host, o) => get("https://" + host + "/w/api.php?" + qs(Object.assign({ format: "json", formatversion: 2 }, o)));

// ---------- fact sentences ----------
const SCALES = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"]];
function human(n, like) {
  const s = SCALES.find(([v]) => Math.abs(like == null ? n : like) >= v);
  if (!s) return Math.abs(n) >= 1000 ? Math.round(n).toLocaleString("en-US") : String(Math.round(n * 10) / 10);
  return Math.round(n / s[0] * 10) / 10 + " " + s[1];
}
// "The revenue of Shell plc was 381.3 billion US dollars in 2022 (previous: 261.5 billion in 2021)."
function numFact(label, subject, cur, unit, prev) {
  return "The " + label + " of " + subject + " was " + human(cur.v) + (unit ? " " + unit : "") + " in " + cur.y +
    (prev ? " (previous: " + human(prev.v, cur.v) + " in " + prev.y + ")" : "") + ".";
}
const textFact = (label, subject, values) => "The " + label + " of " + subject + (values.length > 1 ? " are " : " is ") + values.join(", ") + ".";

// ---------- Wikidata ----------
const TEXT_PROPS = [["P452", "industry"], ["P1056", "products"], ["P159", "headquarters"], ["P17", "country"], ["P169", "chief executive"], ["P749", "parent organisation"], ["P127", "owners"], ["P355", "subsidiaries"], ["P414", "stock exchange"]];
const NUM_PROPS = [["P2139", "revenue"], ["P2295", "net profit"], ["P3362", "operating income"], ["P2403", "total assets"], ["P1128", "employee count"]];
const val = (c) => c && c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value;
const live = (claims, p) => (claims[p] || []).filter((c) => c.rank !== "deprecated" && val(c) != null);
const year = (t) => { const m = /^[+-](\d{4})/.exec(t || ""); return m ? m[1] : ""; };

async function findEntity(company) {
  const d = await wikiApi("www.wikidata.org", { action: "wbsearchentities", search: company, language: "en", type: "item", limit: 7 });
  const hits = d.search || [];
  return hits.find((h) => BUSINESS.test(h.description || "")) || null;
}

async function wikidataProfile(company) {
  const hit = await findEntity(company);
  if (!hit) return null;
  const d = await wikiApi("www.wikidata.org", { action: "wbgetentities", ids: hit.id, props: "claims|sitelinks|labels", languages: "en", sitefilter: "enwiki" });
  const e = d.entities && d.entities[hit.id];
  if (!e) return null;
  const claims = e.claims || {};
  const name = (e.labels && e.labels.en && e.labels.en.value) || hit.label || company;
  const ids = new Set();
  for (const [p] of TEXT_PROPS) live(claims, p).slice(0, 6).forEach((c) => val(c).id && ids.add(val(c).id));
  for (const [p] of NUM_PROPS) live(claims, p).forEach((c) => { const u = /Q\d+$/.exec(val(c).unit || ""); if (u) ids.add(u[0]); });
  let labels = {};
  if (ids.size) {
    const l = await wikiApi("www.wikidata.org", { action: "wbgetentities", ids: Array.from(ids).slice(0, 50).join("|"), props: "labels", languages: "en" });
    for (const k in l.entities || {}) labels[k] = l.entities[k].labels && l.entities[k].labels.en && l.entities[k].labels.en.value;
  }
  const lines = [], facts = {};
  if (hit.description) lines.push(name + " is described on Wikidata as: " + hit.description + ".");
  for (const [p, label] of TEXT_PROPS) {
    const vs = live(claims, p).slice(0, 6).map((c) => labels[val(c).id]).filter(Boolean);
    if (vs.length) { lines.push(textFact(label, name, vs)); facts[label] = vs; }
  }
  const born = year((val(live(claims, "P571")[0]) || {}).time);
  if (born) lines.push(textFact("founding year", name, [born]));
  for (const [p, label] of NUM_PROPS) {
    const pts = live(claims, p).map((c) => {
      const q = c.qualifiers && c.qualifiers.P585 && c.qualifiers.P585[0] && c.qualifiers.P585[0].datavalue;
      const u = /Q\d+$/.exec(val(c).unit || "");
      return { v: Number(val(c).amount), y: year(q && q.value && q.value.time), unit: u ? labels[u[0]] || "" : "" };
    }).filter((x) => x.y && isFinite(x.v)).sort((a, b) => b.y.localeCompare(a.y));
    if (pts.length) lines.push(numFact(label, name, pts[0], pts[0].unit, pts.find((x) => x.y < pts[0].y && x.unit === pts[0].unit)));
  }
  const site = val(live(claims, "P856")[0]);
  return {
    name: name, id: hit.id, description: hit.description || "", website: typeof site === "string" ? site : "",
    wikipedia: e.sitelinks && e.sitelinks.enwiki ? e.sitelinks.enwiki.title : "",
    country: (facts.country || [])[0] || "",
    source: lines.length > 1 ? { title: "Wikidata: " + name, url: "https://www.wikidata.org/wiki/" + hit.id, date: "", text: lines.join(" ").slice(0, MAX_TEXT), snippet: lines.slice(0, 3).join(" ").slice(0, 400) } : null
  };
}

// ---------- Wikipedia ----------
async function wikiPage(title) {
  const d = await wikiApi("en.wikipedia.org", { action: "query", prop: "extracts", explaintext: 1, exsectionformat: "wiki", redirects: 1, titles: title });
  const page = d.query && d.query.pages && d.query.pages[0];
  if (!page || !page.extract) return null;
  const sections = [];
  let heading = "";
  // Plain-text extracts mark headings as "== Heading ==".
  for (const part of page.extract.split(/\n(?==+ .+ =+\n?)/)) {
    const m = /^(=+) (.+?) =+\n?/.exec(part);
    const body = (m ? part.slice(m[0].length) : part).replace(/\s+/g, " ").trim();
    if (m && m[1].length === 2) heading = m[2];
    const h = m ? (m[1].length > 2 && heading ? heading + ": " + m[2] : m[2]) : "";
    if (/^(See also|References|External links|Further reading|Notes|Bibliography|Citations)$/i.test(heading)) continue;
    if (body.length > 200 || (!m && body.length > 40)) sections.push({ heading: h, anchor: m ? m[2] : "", text: body });
  }
  return { title: page.title, sections: sections };
}
const stems = (s) => String(s || "").toLowerCase().match(/[a-z]{4,}/g) || [];
function sectionSources(page, terms, n) {
  const url = "https://en.wikipedia.org/wiki/" + encodeURIComponent(page.title.replace(/ /g, "_"));
  const scored = page.sections.map((s, i) => {
    const t = s.text.toLowerCase();
    return { s: s, i: i, score: terms.reduce((a, w) => a + Math.min(3, t.split(w.slice(0, 6)).length - 1), 0) / Math.sqrt(s.text.length / 1000 + 1) };
  });
  const picked = terms.length ? scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, n) : scored.slice(0, n);
  return picked.map((x) => ({
    title: "Wikipedia: " + page.title + (x.s.heading ? ", " + x.s.heading : ""),
    url: url + (x.s.anchor ? "#" + encodeURIComponent(x.s.anchor.replace(/ /g, "_")) : ""),
    date: "", text: x.s.text.slice(0, MAX_TEXT), snippet: x.s.text.slice(0, 400)
  }));
}
async function wikiSearchTitles(query, n) {
  const d = await wikiApi("en.wikipedia.org", { action: "query", list: "search", srsearch: query, srlimit: n, srprop: "" });
  return ((d.query && d.query.search) || []).map((x) => x.title);
}

// ---------- World Bank ----------
const WB = [["NY.GDP.MKTP.KD.ZG", "GDP growth rate", "percent"], ["FP.CPI.TOTL.ZG", "consumer price inflation rate", "percent"], ["SL.UEM.TOTL.ZS", "unemployment rate", "percent"], ["NY.GDP.PCAP.CD", "GDP per person", "US dollars"], ["SP.POP.TOTL", "population", ""]];
let wbCountries = null;
async function worldBank(countryLabel) {
  if (!countryLabel) return null;
  if (!wbCountries) wbCountries = (await get("https://api.worldbank.org/v2/country?format=json&per_page=400"))[1] || [];
  const want = countryLabel.toLowerCase();
  const c = wbCountries.filter((x) => x.region && x.region.value !== "Aggregates" && (x.name.toLowerCase() === want || want.includes(x.name.toLowerCase())))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (!c) return null;
  const d = await get("https://api.worldbank.org/v2/country/" + c.id + "/indicator/" + WB.map((w) => w[0]).join(";") + "?source=2&format=json&mrv=4&per_page=60");
  const rows = (d[1] || []).filter((r) => r.value != null);
  const lines = WB.map(([id, label, unit]) => {
    const pts = rows.filter((r) => r.indicator.id === id).map((r) => ({ v: r.value, y: String(r.date) })).sort((a, b) => b.y.localeCompare(a.y));
    return pts.length ? numFact(label, c.name, pts[0], unit, pts[1]) : "";
  }).filter(Boolean);
  if (!lines.length) return null;
  return { title: "World Bank: " + c.name + " economic indicators", url: "https://data.worldbank.org/country/" + c.iso2Code, date: "", text: lines.join(" "), snippet: lines.slice(0, 2).join(" ") };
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
    return series ? numFact(label, co.title, series[0], series[0].unit, series.find((x) => x.y < series[0].y)) : "";
  }))).filter(Boolean);
  if (!lines.length) return null;
  return { title: "SEC EDGAR: " + co.title + ", figures from annual filings", url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=" + cik + "&type=10-K", date: "", text: lines.join(" "), snippet: lines[0] };
}

// ---------- GDELT news ----------
let lastGdelt = 0;
const BOILER = /cookie|subscribe|newsletter|sign up|sign in|all rights reserved|click here|advertis|privacy policy|terms of (use|service)|javascript|follow us|share this/i;
function articleText(html) {
  const paras = String(html).replace(/<(script|style|noscript|nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, " ").match(/<p[\s>][\s\S]*?<\/p>/gi) || [];
  return paras.map((p) => p.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;|&#34;|&ldquo;|&rdquo;/g, '"').replace(/&#39;|&apos;|&rsquo;|&lsquo;/g, "'").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 80 && !BOILER.test(p)).join(" ").slice(0, MAX_TEXT);
}
// shortcut: host check by name only, no DNS pinning. URLs come from GDELT's index, not from visitors; upgrade if users can ever supply URLs.
const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && /[a-z]\.[a-z]{2,}$/i.test(x.hostname) && !/(^|\.)(localhost|local|internal)$/i.test(x.hostname); } catch (e) { return false; } };

async function gdelt(company, terms, notes) {
  const wait = lastGdelt + Number(process.env.GDELT_GAP_MS || 5200) - Date.now(); // GDELT asks for at most one request every 5 seconds
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGdelt = Date.now();
  const words = terms.slice(0, 4);
  const query = '"' + company.replace(/"/g, "") + '"' + (words.length > 1 ? " (" + words.join(" OR ") + ")" : words.length ? " " + words[0] : "") + " sourcelang:english";
  let list;
  try {
    list = (await get("https://api.gdeltproject.org/api/v2/doc/doc?" + qs({ query: query, mode: "artlist", format: "json", maxrecords: 12, sort: "HybridRel" }), 12000)).articles || [];
  } catch (e) { notes.push("News search skipped: " + e.message + "."); return []; }
  const seen = new Set();
  const picks = list.filter((a) => a && safeUrl(a.url) && a.title && !seen.has(a.domain) && seen.add(a.domain)).slice(0, 5);
  const out = await Promise.all(picks.map(async (a) => {
    try {
      const text = articleText(await get(a.url, 6000, true));
      if (text.length < 400 || !text.toLowerCase().includes(stems(company)[0] || company.toLowerCase())) return null;
      const d = String(a.seendate || "");
      return { title: String(a.title).slice(0, 180) + " (" + a.domain + ")", url: a.url, date: /^\d{8}/.test(d) ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8) : "", text: text, snippet: text.slice(0, 400) };
    } catch (e) { return null; }
  }));
  return out.filter(Boolean);
}

// ---------- one search ----------
// profile: the first search of a run. Resolves the company and returns its base facts.
async function openSearch({ query, company, entity, profile, asOf }) {
  const notes = [], results = [];
  const soft = (label, p) => p.catch((e) => { notes.push(label + " unavailable: " + e.message + "."); return null; });
  entity = entity || {};
  if (profile) {
    const wd = await soft("Wikidata", wikidataProfile(company));
    entity = { name: (wd && wd.name) || company, wikipedia: (wd && wd.wikipedia) || "", country: (wd && wd.country) || "", description: (wd && wd.description) || "", website: (wd && wd.website) || "" };
    if (!entity.wikipedia) {
      // Fallback for companies Wikidata search misses. Only accept a page that carries the name, so a typo never yields a different company.
      const first = (stems(company)[0] || company.toLowerCase());
      entity.wikipedia = ((await soft("Wikipedia", wikiSearchTitles(company + " company", 3))) || []).find((t) => t.toLowerCase().includes(first)) || "";
    }
    const [page, wb, sec] = await Promise.all([
      entity.wikipedia ? soft("Wikipedia", wikiPage(entity.wikipedia)) : null,
      soft("World Bank", worldBank(entity.country)),
      soft("SEC EDGAR", secFacts([company, entity.name]))
    ]);
    if (page) results.push(...sectionSources(page, [], 2));
    for (const s of [wd && wd.source, sec, wb]) if (s) results.push(s);
    if (!results.length) notes.push("No open source recognised \"" + company + "\" as a company. Check the spelling or use its full legal name.");
    return { results: results, notes: notes, entity: entity, provider: "open" };
  }
  const own = new Set(stems(company + " " + (entity.name || "")));
  const terms = Array.from(new Set(stems(query))).filter((w) => !own.has(w) && !/^(company|with|from|that|this|their|what|which|about)$/.test(w));
  const recent = !asOf || Date.now() - Date.parse(asOf) < 80 * 864e5; // GDELT only searches the last three months
  const [page, others, news] = await Promise.all([
    entity.wikipedia ? soft("Wikipedia", wikiPage(String(entity.wikipedia).slice(0, 150))) : null,
    soft("Wikipedia", wikiSearchTitles((entity.name || company) + " " + terms.slice(0, 3).join(" "), 3)),
    recent ? gdelt(company, terms, notes) : []
  ]);
  if (page) results.push(...sectionSources(page, terms, 2));
  const extra = (others || []).filter((t) => !page || t !== page.title).slice(0, 1);
  for (const t of extra) { const p = await soft("Wikipedia", wikiPage(t)); if (p) results.push(...sectionSources(p, terms.concat(stems(company)), 1)); }
  results.push(...news);
  return { results: results, notes: notes, entity: entity, provider: "open" };
}

module.exports = { openSearch, human, numFact, textFact, articleText, sectionSources, wikidataProfile, stems };
