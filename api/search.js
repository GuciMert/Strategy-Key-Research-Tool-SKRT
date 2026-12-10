"use strict";
const { search } = require("../lib/search.js");
const { secFacts, readArticles, readSite } = require("../lib/read.js");
const { mockSearch } = require("../lib/mock.js");
const { allow, spend, clientIp } = require("../lib/limit.js");

const OVER = "Today's free web search allowance is used up. The research goes on with Wikipedia, public data and recent news. Add your own free Tavily key in Settings for full web search.";
const { send, body, userKey } = require("../lib/http.js");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  try {
    const p = await body(req);
    const query = String(p.query || "").trim().slice(0, 300);
    if (query.length < 3) return send(res, 400, { error: "Query too short" });
    const own = userKey(req, "x-tavily-key"), ip = clientIp(req);
    if (!allow(ip, "search", Number(process.env.SEARCH_LIMIT_PER_HOUR || 150))) return send(res, 429, { error: "Too many searches in the last hour. Try again later." });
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
    // Web search with the site's own free Tavily key has a daily budget; past it the open sources carry on alone.
    let key = own, notice = "";
    if (!own && process.env.TAVILY_API_KEY && !p.site) {
      const over = spend("web", ip, Number(process.env.WEB_SEARCHES_PER_VISITOR_PER_DAY || 30), Number(process.env.WEB_SEARCHES_PER_DAY || 60));
      if (over) notice = OVER;
      else key = process.env.TAVILY_API_KEY;
    }
    if (key && !p.site) {
      try { results.push(...await search({ key: key, query: query, topic: p.topic, noWiki: !!p.noWiki })); }
      catch (e) { if (own || e.status !== 429) throw e; key = ""; notice = OVER; }
    }
    send(res, 200, Object.assign({ results: results, notes: notes, provider: key ? "tavily" : "open" }, notice ? { notice: notice } : {}));
  } catch (e) {
    send(res, e.status || 500, { error: e.message || "Server error" });
  }
};
