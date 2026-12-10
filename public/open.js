/* Keyless research, run in the visitor's browser (and by the tests in Node).
   Wikipedia (text), Wikidata (company facts) and the World Bank (home-country economy) all allow
   browser requests without an account. Asking from the browser also means each visitor uses their
   own rate limit; these services throttle cloud servers hard.
   Structured facts are written out as plain sentences so the rest of the pipeline
   (quoting, citation, quote checking) treats them like any other source. */
(function (root) {
  "use strict";
  const MAX_TEXT = 6000;
const BUSINESS = /compan|corporation|business|manufacturer|retailer|bank|airline|conglomerate|multinational|enterprise|brand|firm|maker|chain|group|operator|provider|producer|startup|publisher|studio|carrier|insurer|developer/i;

async function get(url, ms) {
  const once = () => fetch(url, { signal: AbortSignal.timeout(ms || 8000) });
  let res = await once();
  if (res.status === 429 || res.status === 503) { await new Promise((r) => setTimeout(r, 2000)); res = await once(); } // busy: wait and try once more
  if (!res.ok) throw new Error(new URL(url).hostname + " answered " + res.status);
  return res.json();
}
const qs = (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
const wikiApi = (host, o) => get("https://" + host + "/w/api.php?" + qs(Object.assign({ format: "json", formatversion: 2, origin: "*" }, o)));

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
const textFact = (label, subject, values) => "The " + label + " of " + subject + (/s$/.test(label) ? " are " : " is ") + values.join(", ") + ".";

// ---------- Wikidata ----------
// [property, label, how many values to keep]
const TEXT_PROPS = [["P452", "industry", 3], ["P1056", "products", 6], ["P159", "headquarters location", 1], ["P17", "country", 1], ["P169", "chief executive", 1], ["P749", "parent organisation", 1], ["P127", "owners", 6], ["P355", "subsidiaries", 6], ["P414", "stock exchanges", 4]];
const NUM_PROPS = [["P2139", "revenue"], ["P2295", "net profit"], ["P3362", "operating income"], ["P2403", "total assets"], ["P1128", "employee count"]];
const val = (c) => c && c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value;
// Current values only: Wikidata marks the best value "preferred"; otherwise drop values that carry an end date (former CEOs, old listings).
const live = (claims, p) => {
  const ok = (claims[p] || []).filter((c) => c.rank !== "deprecated" && val(c) != null);
  const pref = ok.filter((c) => c.rank === "preferred");
  if (pref.length) return pref;
  const current = ok.filter((c) => !(c.qualifiers && c.qualifiers.P582));
  return current.length ? current : ok;
};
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
  for (const [p, , n] of TEXT_PROPS) live(claims, p).slice(0, n + 2).forEach((c) => val(c).id && ids.add(val(c).id));
  for (const [p] of NUM_PROPS) live(claims, p).forEach((c) => { const u = /Q\d+$/.exec(val(c).unit || ""); if (u) ids.add(u[0]); });
  let labels = {};
  if (ids.size) {
    const l = await wikiApi("www.wikidata.org", { action: "wbgetentities", ids: Array.from(ids).slice(0, 50).join("|"), props: "labels", languages: "en" });
    for (const k in l.entities || {}) labels[k] = l.entities[k].labels && l.entities[k].labels.en && l.entities[k].labels.en.value;
  }
  const lines = [], facts = {};
  if (hit.description) lines.push(name + " is described on Wikidata as: " + hit.description + ".");
  for (const [p, label, n] of TEXT_PROPS) {
    const vs = Array.from(new Set(live(claims, p).slice(0, n + 2).map((c) => labels[val(c).id]).filter(Boolean))).slice(0, n);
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
    if (pts.length) lines.push(numFact(label, name, pts[0], pts[0].unit, pts.find((x) => Number(x.y) === Number(pts[0].y) - 1 && x.unit === pts[0].unit)));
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
const pages = new Map(); // per-instance cache: the same company page is needed by every search of a run
async function wikiPage(title) {
  if (pages.has(title)) return pages.get(title);
  const page = await loadWikiPage(title);
  if (page) { if (pages.size > 30) pages.clear(); pages.set(title, page); }
  return page;
}
async function loadWikiPage(title) {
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
const stems = (s) => String(s || "").toLowerCase().match(/\p{L}{4,}/gu) || []; // \p{L}: names like Arçelik or Nestlé stay whole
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
// The outside pages a Wikipedia article cites: annual reports, press, regulators. They are the route from Wikipedia to primary sources.
const SKIP_LINK = /archive\.org|archive\.(today|is|ph)|wikipedia\.org|wikimedia\.org|wikidata\.org|doi\.org|books\.google|jstor\.org|twitter\.com|\/\/x\.com|facebook\.com|youtube\.com|instagram\.com|linkedin\.com|\.pdf($|\?)|worldcat\.org|viaf\.org|id\.loc\.gov|isni\.org/i;
async function wikiLinks(title) {
  const d = await wikiApi("en.wikipedia.org", { action: "query", prop: "extlinks", ellimit: 500, titles: title });
  const all = ((d.query && d.query.pages && d.query.pages[0] && d.query.pages[0].extlinks) || []).map((x) => x.url).filter((u) => /^https?:\/\//.test(u) && !SKIP_LINK.test(u));
  return Array.from(new Set(all)).slice(0, 200);
}
// Cited pages whose address mentions what this search is about.
function pickLinks(links, query, company, used, n) {
  const own = new Set(stems(company));
  const terms = Array.from(new Set(stems(query))).filter((w) => !own.has(w)).map((w) => w.slice(0, 6));
  return (links || []).filter((u) => !used.includes(u)).map((u) => ({ u: u, score: terms.filter((t) => u.toLowerCase().includes(t)).length }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, n).map((x) => x.u);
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
  // Wikidata and the World Bank name a few countries differently.
  const ALIAS = { turkey: "turkiye", "south korea": "korea, rep.", russia: "russian federation", egypt: "egypt, arab rep.", iran: "iran, islamic rep.", vietnam: "viet nam", "people's republic of china": "china", "czech republic": "czechia" };
  const want = ALIAS[countryLabel.toLowerCase()] || countryLabel.toLowerCase();
  const c = wbCountries.filter((x) => x.region && x.region.value !== "Aggregates" && (x.name.toLowerCase() === want || want.includes(x.name.toLowerCase())))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (!c) return null;
  const d = await get("https://api.worldbank.org/v2/country/" + c.id + "/indicator/" + WB.map((w) => w[0]).join(";") + "?source=2&format=json&mrv=4&per_page=60");
  const rows = (d[1] || []).filter((r) => r.value != null);
  const lines = WB.map(([id, label, unit]) => {
    const pts = rows.filter((r) => r.indicator.id === id).map((r) => ({ v: r.value, y: String(r.date) })).sort((a, b) => b.y.localeCompare(a.y));
    return pts.length ? numFact(label, c.name, pts[0], unit, pts.find((x) => Number(x.y) === Number(pts[0].y) - 1)) : "";
  }).filter(Boolean);
  if (!lines.length) return null;
  return { title: "World Bank: " + c.name + " economic indicators", url: "https://data.worldbank.org/country/" + c.iso2Code, date: "", text: lines.join(" "), snippet: lines.slice(0, 2).join(" ") };
}

// ---------- one search ----------
// profile: the first search of a run. Resolves the company and returns its base facts.
async function openSearch({ query, company, entity, profile }) {
  const notes = [], results = [];
  const soft = (label, p) => p.catch(() => { notes.push(label + " did not answer this time, so this search went on without it."); return null; });
  entity = entity || {};
  if (profile) {
    const wd = await soft("Wikidata", wikidataProfile(company));
    entity = { name: (wd && wd.name) || company, wikipedia: (wd && wd.wikipedia) || "", country: (wd && wd.country) || "", description: (wd && wd.description) || "", website: (wd && wd.website) || "" };
    if (!entity.wikipedia) {
      // Fallback for companies Wikidata search misses. Only accept a page that carries the name, so a typo never yields a different company.
      const first = (stems(company)[0] || company.toLowerCase());
      entity.wikipedia = ((await soft("Wikipedia", wikiSearchTitles(company + " company", 3))) || []).find((t) => t.toLowerCase().includes(first)) || "";
    }
    const [page, wb] = await Promise.all([
      entity.wikipedia ? soft("Wikipedia", wikiPage(entity.wikipedia)) : null,
      soft("World Bank", worldBank(entity.country))
    ]);
    if (page) results.push(...sectionSources(page, [], 2));
    for (const s of [wd && wd.source, wb]) if (s) results.push(s);
    if (page) entity.links = (await soft("Wikipedia", wikiLinks(page.title))) || [];
    if (!results.length) notes.push("No open source recognised \"" + company + "\" as a company. Check the spelling or use its full legal name.");
    return { results: results, notes: notes, entity: entity };
  }
  const own = new Set(stems(company + " " + (entity.name || "")));
  const terms = Array.from(new Set(stems(query))).filter((w) => !own.has(w) && !/^(company|with|from|that|this|their|what|which|about)$/.test(w));
  // One Wikipedia request at a time: anonymous clients get low rate limits.
  const page = entity.wikipedia ? await soft("Wikipedia", wikiPage(String(entity.wikipedia).slice(0, 150))) : null;
  if (page) results.push(...sectionSources(page, terms, 2));
  const others = terms.length ? await soft("Wikipedia", wikiSearchTitles((entity.name || company) + " " + terms.slice(0, 3).join(" "), 3)) : null;
  for (const t of (others || []).filter((x) => !page || x !== page.title).slice(0, 1)) {
    const p = await soft("Wikipedia", wikiPage(t));
    // A page about someone else is only useful where it talks about this company.
    const token = stems(company)[0] || company.toLowerCase();
    if (p) results.push(...sectionSources({ title: p.title, sections: p.sections.filter((s) => s.text.toLowerCase().includes(token)) }, terms, 1));
  }
  return { results: results, notes: notes, entity: entity };
}


  const api = { openSearch, pickLinks, numFact, human, stems };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SWOpen = api;
})(this);
