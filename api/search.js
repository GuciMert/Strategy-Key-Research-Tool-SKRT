"use strict";
const { search } = require("../lib/search.js");
const { openSearch } = require("../lib/open.js");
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
    const str = (v, n) => String(v || "").slice(0, n);
    const e = p.entity && typeof p.entity === "object" ? p.entity : {};
    // Open sources need no key. A Tavily key adds full web search on top of the open company profile.
    const open = (!key || p.profile) ? await openSearch({
      query: query, company: str(p.company, 120).trim() || query, profile: !!p.profile,
      articles: (Array.isArray(p.articles) ? p.articles : []).slice(0, 5).map((a) => ({ url: str(a && a.url, 500), title: str(a && a.title, 200), domain: str(a && a.domain, 80), date: str(a && a.date, 10) })),
      entity: { name: str(e.name, 150), wikipedia: str(e.wikipedia, 150), country: str(e.country, 80) }
    }) : { results: [], notes: [] };
    if (!key) return send(res, 200, open);
    const web = await search({ key: key, query: query, topic: p.topic });
    send(res, 200, { results: open.results.concat(web), notes: open.notes, entity: open.entity, provider: "tavily" });

  } catch (e) {
    send(res, e.status || 500, { error: e.message || "Server error" });
  }
};
