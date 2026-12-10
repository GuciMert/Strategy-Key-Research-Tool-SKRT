"use strict";
const { search } = require("../lib/search.js");
const { secFacts, readArticles, readSite } = require("../lib/read.js");
const { mockSearch } = require("../lib/mock.js");
const { allow, clientIp } = require("../lib/limit.js");
const { send, body, userKey } = require("../lib/http.js");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  try {
    const p = await body(req);
    const query = String(p.query || "").trim().slice(0, 300);
    if (query.length < 3) return send(res, 400, { error: "Query too short" });
    const own = userKey(req, "x-tavily-key");
    const key = own || process.env.TAVILY_API_KEY;
    if (!own && !allow(clientIp(req), "search", Number(process.env.SEARCH_LIMIT_PER_HOUR || 40))) {
      return send(res, 429, { error: "Hourly search limit reached. Try again later." });
    }
    if (process.env.MOCK_AI === "1") return send(res, 200, { results: mockSearch(query), provider: "mock" });
    // The browser searches Wikipedia, Wikidata and the World Bank itself. This route adds what a browser cannot fetch:
    // SEC figures (first search of a run), the text of news articles it found, and Tavily web search when a key exists.
    const str = (v, n) => String(v || "").slice(0, n);
    const company = str(p.company, 120).trim() || query;
    const articles = (Array.isArray(p.articles) ? p.articles : []).slice(0, 6).map((a) => ({ url: str(a && a.url, 500), title: str(a && a.title, 200), domain: str(a && a.domain, 80), date: str(a && a.date, 10) }));
    const results = [], notes = [];
    if (p.profile) { const sec = await secFacts([company, str(p.name, 150)]).catch(() => null); if (sec) results.push(sec); }
    if (p.site) results.push(...await readSite(str(p.site, 300), company).catch(() => []));
    if (articles.length) results.push(...await readArticles(company, articles));
    if (key) results.push(...await search({ key: key, query: query, topic: p.topic }));
    send(res, 200, { results: results, notes: notes, provider: key ? "tavily" : "open" });
  } catch (e) {
    send(res, e.status || 500, { error: e.message || "Server error" });
  }
};
