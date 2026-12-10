"use strict";
// Tavily web search. Returns page text so the analyst model can quote it.

const MAX_TEXT = 6000;

// Pages written by machines about companies, or that only restate other pages. They crowd out real sources.
const SKIP = ["tavily.com", "askcyborg.com", "herm.io", "tamtam.ai", "brand.com"];

// noWiki: the run already has its share of Wikipedia pages, so the search looks elsewhere.
async function search({ key, query, topic, noWiki }) {
  if (!key) throw Object.assign(new Error("No Tavily API key configured"), { status: 500 });
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      query: query,
      topic: topic === "news" ? "news" : "general",
      search_depth: "basic",
      max_results: 8,
      exclude_domains: SKIP.concat(noWiki ? ["wikipedia.org", "wikiwand.com"] : []),
      include_raw_content: "text",
      include_published_date: true
    })
  });
  if (!res.ok) {
    const err = new Error(res.status === 429 || res.status === 432 || res.status === 433 ? "The free search quota is used up for now. Try again later or add your own Tavily key in Settings." : "Search error " + res.status);
    err.status = res.status === 429 || res.status === 432 || res.status === 433 ? 429 : 502;
    throw err;
  }
  const data = await res.json();
  return (data.results || []).filter((r) => r && /^https?:\/\//.test(r.url)).map((r) => ({
    title: String(r.title || r.url).slice(0, 200),
    url: r.url,
    date: r.published_date ? String(r.published_date).slice(0, 10) : "",
    text: String(r.raw_content || r.content || "").replace(/\s+/g, " ").slice(0, MAX_TEXT),
    snippet: String(r.content || "").slice(0, 400)
  })).filter((r) => r.text.length > 200);
}

module.exports = { search };
