// Logic tests: npm test
const test = require("node:test");
const assert = require("node:assert");
const SW = require("../public/shared.js");
const { STEPS, cleanBrief } = require("../lib/steps.js");
const { parseJSON } = require("../lib/gemini.js");

const src = { id: "S1", title: "Annual report", url: "https://example.com", date: "2024-03-01", text: "Group revenue rose 4% to $284 billion in 2023, driven by higher volumes in Mobility. The company employs about 103,000 people." };

test("quote check: exact, close and missing", () => {
  assert.strictEqual(SW.checkQuote("Group revenue rose 4% to $284 billion in 2023", src.text), "exact");
  assert.strictEqual(SW.checkQuote("“Group revenue rose 4% to $284 billion in 2023, driven by higher volumes in Mobility.”", src.text), "exact");
  assert.strictEqual(SW.checkQuote("Group revenue rose 4% to $284 billion in 2023, driven by higher volumes in Mobility. The company employs roughly 103,000 people.", src.text), "close");
  assert.strictEqual(SW.checkQuote("Revenue fell sharply because of weak demand across all regions", src.text), "missing");
  assert.strictEqual(SW.checkQuote("rose 4%", src.text), "missing");
});

test("analysis output is cleaned and every quote is checked against its source", () => {
  const p = { framework: "porter", sources: [src], brief: { company: "X" } };
  const out = STEPS.analyze.post({
    summary: "s",
    findings: [
      { id: "f1", slot: "rivalry", headline: "h", rating: "High", explanation: "e", evidence: [{ source: "S1", quote: "The company employs about 103,000 people." }], confidence: "high" },
      { id: "f1", slot: "buyers", headline: "h2", rating: "Huge", evidence: [{ source: "S9", quote: "x" }] },
      { id: "f3", slot: "not_a_slot", headline: "dropped" }
    ]
  }, p);
  assert.strictEqual(out.findings.length, 2);
  assert.strictEqual(out.findings[0].evidence[0].check, "exact");
  assert.strictEqual(out.findings[1].rating, null, "invalid rating removed");
  assert.strictEqual(out.findings[1].evidence.length, 0, "unknown source dropped");
  assert.notStrictEqual(out.findings[1].id, out.findings[0].id, "duplicate ids made unique");
  assert.strictEqual(SW.findingSupport(out.findings[0], { S1: src }), "verified");
  assert.strictEqual(SW.findingSupport(out.findings[1], { S1: src }), "unsupported");
});

test("brief is cleaned at the trust boundary", () => {
  const b = cleanBrief({ company: "A".repeat(500), frameworks: ["swot", "evil", "kpi"], depth: "huge", purpose: "Hack", asOf: "x" });
  assert.strictEqual(b.company.length, 120);
  assert.deepStrictEqual(b.frameworks, ["swot", "kpi"]);
  assert.strictEqual(b.depth, "standard");
  assert.strictEqual(b.purpose, "General understanding");
  assert.match(b.asOf, /^\d{4}-\d{2}-\d{2}$/);
});

test("every step builds a prompt from a minimal payload", () => {
  const brief = { company: "Shell", frameworks: ["porter", "kpi"] };
  for (const [name, s] of Object.entries(STEPS)) {
    const prompt = s.prompt({ brief, framework: "porter", sources: [src], drafts: {}, frameworks: {} });
    assert.ok(prompt.includes("Shell"), name);
  }
});

test("model JSON is parsed even inside code fences", () => {
  assert.deepStrictEqual(parseJSON('{"a":[1,2,],"b":{"c":"x, }",},}'), { a: [1, 2], b: { c: "x, }" } }, "trailing commas are repaired");
  assert.deepStrictEqual(parseJSON("```json\n{\"a\":1}\n```"), { a: 1 });
  assert.deepStrictEqual(parseJSON("Here you go: {\"a\":2} thanks"), { a: 2 });
});

// ---------- keyless mode: open data sources + rule-based engine ----------
test("keyless run: open sources are read and the rule engine fills frameworks with exact quotes", async () => {
  require("./stub-fetch.js");
  process.env.CONTACT = "test";
  const { openSearch } = require("../public/open.js");
  const { secFacts, readArticles, readSite, publicUrl } = require("../lib/read.js");
  const { pickLinks } = require("../public/open.js");
  const { engineStep } = require("../lib/engine.js");
  const brief = { company: "Shell", purpose: "Investment view", depth: "standard", asOf: "2026-12-10", frameworks: ["pestel", "porter", "kpi", "bcg"], answers: [] };

  const prof = await openSearch({ query: "Shell company overview", company: "Shell", profile: true });
  assert.strictEqual(prof.entity.wikipedia, "Shell plc", "picked the company, not the seashell");
  assert.deepStrictEqual(prof.notes, []);
  prof.results.push(await secFacts(["Shell"]));
  assert.deepStrictEqual(prof.entity.links, ["https://news.example.com/shell-lawsuit-ruling"], "archive copies and PDFs are left out");
  assert.deepStrictEqual(pickLinks(prof.entity.links, "Shell lawsuit court", "Shell", [], 3), prof.entity.links);
  assert.deepStrictEqual(pickLinks(prof.entity.links, "Shell pricing discount", "Shell", [], 3), []);
  const site = await readSite(prof.entity.website, "Shell");
  assert.deepStrictEqual(site.map((s) => s.title), ["Shell official site: Who we are | Shell Global"], "home page had no text, the about page did");
  prof.results.push(...site);
  const titles = prof.results.map((r) => r.title).join(" | ");
  assert.match(titles, /Wikipedia: Shell plc/); assert.match(titles, /Wikidata/); assert.match(titles, /World Bank: United Kingdom/); assert.match(titles, /SEC EDGAR/);
  const wd = prof.results.find((r) => /^Wikidata/.test(r.title)).text;
  assert.match(wd, /The revenue of Shell plc was 381\.3 billion United States dollar in 2022 \(previous: 261\.5 billion in 2021\)\./);
  assert.match(prof.results.find((r) => /^SEC/.test(r.title)).text, /The revenue of SHELL PLC was 316\.6 billion US dollars in 2023 \(previous: 381\.3 billion in 2022\)\./, "quarter figure ignored");

  const art = (path) => ({ url: "https://news.example.com" + path, title: "Shell to build charging hubs", domain: "news.example.com", date: "2026-12-01" });
  const more = await openSearch({ query: "Shell regulation lawsuit court", company: "Shell", entity: prof.entity });
  more.results.push(...await readArticles("Shell", [art("/shell-charging"), art("/go"), { url: "http://127.0.0.1/admin", title: "x", domain: "", date: "" }]));
  assert.ok(more.results.some((r) => /Controversies/.test(r.title)), "best matching Wikipedia section");
  const news = more.results.find((r) => r.url.includes("news.example.com"));
  assert.strictEqual(news.date, "2026-12-01");
  assert.doesNotMatch(news.text, /newsletter/);
  assert.strictEqual(more.results.filter((r) => /example|127/.test(r.url)).length, 1, "private addresses and redirects into them are not read");
  for (const bad of ["http://localhost/", "http://10.0.0.1/", "https://intranet.test.dev/", "https://news.example.com:8080/", "ftp://news.example.com/"]) assert.strictEqual(await publicUrl(bad), false, bad);

  const seen = new Set();
  const sources = prof.results.concat(more.results, (await openSearch({ query: "Shell competitor rival supplier", company: "Shell", entity: prof.entity })).results,
    (await openSearch({ query: "Shell electric vehicle alternative substitute", company: "Shell", entity: prof.entity })).results)
    .filter((r) => !seen.has(r.url) && seen.add(r.url)).map((r, i) => Object.assign({ id: "S" + (i + 1) }, r));

  const c = STEPS.clarify.post(engineStep("clarify", { brief: brief, snippets: prof.results }), {});
  assert.strictEqual(c.company.name, "Shell plc");
  assert.ok(c.questions[0].options.includes("Petroleum industry"), JSON.stringify(c.questions));
  assert.deepStrictEqual(c.recommended.map((r) => r.framework), ["kpi", "swot", "porter"]);
  const plan = STEPS.plan.post(engineStep("plan", { brief: brief }), { brief: brief });
  assert.strictEqual(plan.queries.length, 8);

  const drafts = {};
  for (const k of brief.frameworks) {
    const p = { brief: brief, framework: k, sources: sources };
    drafts[k] = STEPS.analyze.post(engineStep("analyze", p), p);
    for (const f of drafts[k].findings) for (const e of f.evidence) assert.strictEqual(e.check, "exact", k + " " + f.headline);
  }
  const slotOf = (k, re) => (drafts[k].findings.find((f) => re.test(f.evidence[0].quote)) || {}).slot;
  assert.strictEqual(slotOf("pestel", /Dutch court/), "legal");
  assert.strictEqual(slotOf("pestel", /windfall tax/), "political");
  assert.strictEqual(slotOf("porter", /intense competition/), "rivalry");
  assert.strictEqual(drafts.porter.findings.find((f) => f.slot === "rivalry").rating, "High");
  assert.strictEqual(slotOf("porter", /instead of petrol/), "substitutes");
  const rev = drafts.kpi.findings.find((f) => /^Revenue/.test(f.headline));
  assert.deepStrictEqual([rev.metric.value, rev.metric.previous, rev.metric.period, rev.confidence], ["316.6", "381.3", "2023", "high"]);
  assert.strictEqual(drafts.bcg.findings.length, 0);
  assert.match(drafts.bcg.gaps[0], /does not estimate/);

  const sum = Object.fromEntries(Object.entries(drafts).map(([k, d]) => [k, { summary: d.summary, gaps: d.gaps, findings: d.findings.map((f) => ({ id: f.id, slot: f.slot, rating: f.rating, headline: f.headline, confidence: f.confidence, sources: f.evidence.map((e) => e.source) })) }]));
  const crit = STEPS.critique.post(engineStep("critique", { brief: brief, drafts: sum }), { brief: brief });
  assert.match(crit.verdict, /extracts checked/);

  const fb = { brief: brief, framework: "pestel", sources: sources, feedback: "focus on electric vehicle charging" };
  const revised = STEPS.revise.post(engineStep("revise", fb), fb);
  assert.match(revised.summary, /Reader feedback applied/);
  assert.ok(revised.findings.some((f) => /charging/.test(f.headline)), "feedback terms pull matching evidence up");

  const sp = { brief: brief, frameworks: sum, sources: sources.slice(0, 8) };
  const syn = STEPS.synthesize.post(engineStep("synthesize", sp), sp);
  assert.match(syn.executiveSummary[0], /On record: industry: petroleum industry; headquarters location: London/);
  assert.ok(syn.risks.length >= 2, "risks are found even when no threat heading was chosen");
  assert.ok(syn.keyTakeaways.length >= 3 && /\[S\d+\]/.test(syn.keyTakeaways[0]));
  assert.ok(syn.snapshot.length >= 4 && syn.snapshot.every((x) => x.check === "exact"));
});

test("an unknown company gives a clear note instead of a wrong company", async () => {
  const { openSearch } = require("../public/open.js");
  const r = await openSearch({ query: "Zzzqx overview", company: "Zzzqx", profile: true });
  assert.strictEqual(r.results.length, 0);
  assert.match(r.notes.join(" "), /No open source recognised/);
});

// ---------- quota protection and comparison ----------
function call(handler, body, headers) {
  return new Promise((resolve) => {
    const res = { setHeader() {}, end(s) { resolve({ status: res.statusCode, data: JSON.parse(s) }); } };
    handler({ method: "POST", headers: headers || {}, body: body }, res);
  });
}

test("past the daily AI budget the site's key is not used and the rule engine answers", async () => {
  const env = { GEMINI_API_KEY: process.env.GEMINI_API_KEY, MOCK_AI: process.env.MOCK_AI, AI: process.env.AI_STEPS_PER_VISITOR_PER_DAY };
  Object.assign(process.env, { GEMINI_API_KEY: "k".repeat(30), MOCK_AI: "", AI_STEPS_PER_VISITOR_PER_DAY: "0" });
  const realFetch = global.fetch;
  global.fetch = () => { throw new Error("the model must not be called"); };
  try {
    const r = await call(require("../api/step.js"), { step: "plan", brief: { company: "Shell", frameworks: ["swot"] } }, { "x-forwarded-for": "203.0.113.9" });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.engine, "rules");
    assert.match(r.data.notice, /free AI allowance/);
    assert.ok(r.data.queries.length > 0, "the visitor still gets a plan");
  } finally {
    global.fetch = realFetch;
    process.env.GEMINI_API_KEY = env.GEMINI_API_KEY || ""; process.env.MOCK_AI = env.MOCK_AI || ""; process.env.AI_STEPS_PER_VISITOR_PER_DAY = env.AI || "";
  }
});

test("daily budget counts per visitor and for the whole site", () => {
  const { spend } = require("../lib/limit.js");
  assert.strictEqual(spend("t", "1.1.1.1", 2, 3), "");
  assert.strictEqual(spend("t", "1.1.1.1", 2, 3), "");
  assert.strictEqual(spend("t", "1.1.1.1", 2, 3), "visitor");
  assert.strictEqual(spend("t", "2.2.2.2", 2, 3), "");
  assert.strictEqual(spend("t", "3.3.3.3", 2, 3), "site", "a third visitor finds the site budget spent");
});

test("comparison: the rule engine sets two companies side by side without picking a winner", () => {
  const { engineStep } = require("../lib/engine.js");
  const fw = (h) => ({ swot: { summary: "", gaps: [], findings: [{ id: "f1", slot: "strengths", headline: h, confidence: "high", sources: ["S1"] }] } });
  const wd = (n, id, rev) => ({ id: id, title: "Wikidata: " + n, url: "https://www.wikidata.org/wiki/Q" + id, date: "", text: "The revenue of " + n + " was " + rev + " billion United States dollar in 2022. The industry of " + n + " is home appliances." });
  const out = STEPS.synthesize.post(engineStep("synthesize", {
    brief: cleanBrief({ company: "Alpha", frameworks: ["swot"] }), frameworks: fw("Alpha leads its home market"), sources: [wd("Alpha", "S1", "10")],
    rival: { company: "Beta", companyLine: "", frameworks: fw("Beta leads in exports"), sources: [wd("Beta", "S101", "20")] }
  }), { sources: [wd("Alpha", "S1", "10")], rival: { company: "Beta", sources: [wd("Beta", "S101", "20")] } });
  const rev = out.comparison.find((x) => x.dimension === "Revenue");
  assert.match(rev.a, /10 billion.*\[S1\]/);
  assert.match(rev.b, /20 billion.*\[S101\]/);
  assert.ok(out.comparison.every((x) => x.edge === "even"), "no winner without reasoning");
  assert.match(out.title, /Alpha and Beta/);
  assert.match(STEPS.synthesize.prompt({ brief: { company: "Alpha" }, frameworks: {}, sources: [], rival: { company: "Beta", frameworks: {}, sources: [] } }), /Company B: Beta/);
});
