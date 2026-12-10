"use strict";
// The rule-based analysis engine. Runs when no AI key is configured.
// It does not write conclusions of its own. It splits the sources into sentences, scores each
// sentence against a keyword lexicon for every framework heading, ranks them, removes
// near-duplicates, and reports the winners word for word with their source. Ratings come from
// cue words and are labelled as estimates. Output shapes match the AI steps in steps.js.

const { FRAMEWORKS } = require("../public/shared.js");

// A leading "!" marks a term that is enough on its own (worth 2 points). Terms match from the start of a word.
const LEX = {
  pestel: {
    political: "government minister policy !sanction !tariff election geopolit subsid !windfall_tax parliament !trade_war state-owned national_security lobby embargo political war",
    economic: "inflation !interest_rate !recession exchange_rate currency gdp oil_price commodit demand unemployment economic consumer_spending cost_of_living price",
    social: "consumer demograph public_opinion lifestyle protest communit workforce diversity health attitude generation !boycott cultur population",
    technological: "technolog digital !artificial_intelligence automat software innovat research_and_development patent !electric_vehicle batter platform data cyber robot",
    environmental: "climate emission carbon !net_zero renewable pollut spill sustainab biodivers waste greenhouse environment !energy_transition",
    legal: "!lawsuit court !regulat !antitrust fine legislation compliance !litigation ruling sued settlement competition_authority law legal investigation"
  },
  porter: {
    rivalry: "!competitor !rival !market_share compet price_war market_leader largest second-largest dominat",
    buyers: "customer buyer !switching price-sensitive consumer retailer contract loyalty !bargaining",
    suppliers: "!supplier !supply_chain raw_material procure vendor sourcing input_cost shortage component",
    entrants: "!new_entrant !barrier startup start-up capital-intensive licence license entry newcomer disrupt",
    substitutes: "!substitut !alternative replace switch_to instead_of shift_to shift_away"
  },
  swot: {
    strengths: "leading largest strong record profitab brand advantage patent scale market_leader award growth loyal integrated",
    weaknesses: "loss debt declin weak recall criticis scandal depend lawsuit fine layoff write-down impairment delay fell",
    opportunities: "!opportunit expansion new_market growing_demand invest acquisition partnership launch emerging plan forecast",
    threats: "!threat risk competition regulat ban tariff sanction shortage cyber activist boycott pressure"
  },
  marketing_mix: {
    product: "!product_range !product_line product model appliance device range quality feature launch portfolio design manufactur",
    price: "!price !pricing discount premium cost cheaper expensive fee margin",
    place: "!store !outlet !distribut !dealer !e-commerce online retail station countr network channel location branch export",
    promotion: "!advertis !campaign !sponsor marketing loyalty slogan endorse social_media promotion commercial"
  },
  stp: {
    segmentation: "!segment demograph age_group income business_customers consumer household categor division",
    targeting: "!target aimed_at focus cater serve core_customer priorit niche",
    positioning: "!position brand premium reputation known_for slogan image perceived differentiat value"
  },
  ansoff: {
    penetration: "!market_share existing_customers loyalty price_cut promotion increase_sales more_stores",
    product_development: "!new_product launch introduc develop research_and_development new_model new_service innovat unveil",
    market_development: "enter expan !new_market international opened countries overseas export",
    diversification: "!diversif acqui new_business venture unrelated moved_into stake merger subsidiar"
  },
  bmc: {
    key_partners: "!partner !joint_venture alliance supplier agreement collaborat franchise",
    key_activities: "produc manufactur operat refin develop design explor distribut research",
    key_resources: "asset patent brand plant employee reserve factor technology infrastructure fleet",
    value_propositions: "offer quality conven low_price reliab innovat unique premium benefit sustainab",
    customer_relationships: "loyalty !customer_service membership app support subscription community rewards",
    channels: "store online website dealer retail app distribut outlet station e-commerce direct",
    customer_segments: "customer consumer business segment household government industr market",
    cost_structure: "!cost expens !capital_expenditure spending wages invest",
    revenue_streams: "!revenue sales income earn fee subscription licens advertis profit"
  },
  kpi: {
    financial: "revenue profit net_income cash_flow earnings margin dividend debt return_on",
    customer: "market_share customers users subscribers sales_volume units_sold deliveries stores",
    operational: "production output capacity employee cost efficiency barrels safety incident",
    sustainability: "emission carbon renewable net_zero recycl energy_use water"
  }
};
const rx = (w) => new RegExp("\\b" + w.replace(/_/g, "[-\\s]+"), "i");
for (const fw in LEX) for (const slot in LEX[fw]) {
  LEX[fw][slot] = LEX[fw][slot].split(" ").map((t) => ({ word: t.replace(/^!/, "").replace(/_/g, " "), pts: t[0] === "!" ? 2 : 1, re: rx(t.replace(/^!/, "")) }));
}

const UP = /\b(grow|opportun|increas|rise|rose|boost|subsid|approv|benefit|expan|record|gain|support)/i;
const DOWN = /\b(fine|lawsuit|ban|declin|fell|fall|risk|sanction|protest|loss|tax|cut|threat|penalt|critic|shortage|sued|restrict)/i;
const STRONG = /\b(intens|fierce|many|low switching|price war|aggressive|growing competition|powerful|concentrated|easily|rapid)/i;
const WEAK = /\b(few|barrier|high capital|patent|monopol|loyal|differentiat|dominant|limited|difficult)/i;
const NUMFACT = /^The (.+?) of (.+?) was (-?[\d.,]+)(?: (trillion|billion|million))?(?: (.+?))? in (\d{4})(?: \(previous: (-?[\d.,]+)(?: (?:trillion|billion|million))? in (\d{4})\))?\.$/;
const TEXTFACT = /^The (.+?) of (.+?) (?:is|are) (.+)\.$/;
const STOP = new Set("about after also been before being company could does from have into more most much only other over should some such than that their them then there these they this those very what when where which while with would your whole group market business focus report main largest latest balanced more less please".split(" "));

const words = (s) => String(s || "").toLowerCase().match(/\p{L}[\p{L}-]{3,}/gu) || [];
const keyTerms = (s, skip) => Array.from(new Set(words(s))).filter((w) => !STOP.has(w) && !(skip && skip.has(w)));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (a) => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];

// A full stop after an initial or a company suffix (A.Ş., F.C., Inc., Ltd.) does not end the sentence.
const ABBREV = /(?:\p{Lu}|\b(?:Inc|Ltd|Co|Corp|No|St|Dr|Mr|Mrs|Ms|vs|Jr|Sr|plc|approx|est))\.$/u;
function sentences(text) {
  const out = [];
  for (const piece of String(text || "").split(/(?<=[.!?]["')\]]?)\s+(?=[\p{Lu}"'(\d])/u)) {
    if (out.length && ABBREV.test(out[out.length - 1])) out[out.length - 1] += " " + piece.trim();
    else out.push(piece.trim());
  }
  return out;
}
function jaccard(a, b) {
  let hit = 0;
  for (const w of a) if (b.has(w)) hit++;
  return hit / (a.size + b.size - hit || 1);
}
function shorten(s) {
  const w = s.split(" ");
  if (w.length <= 24) return s;
  // Cut at the last clause break before 220 characters; a comma inside a number (4,500) is not a break.
  const head = s.slice(0, 220), breaks = Array.from(head.matchAll(/[,;:](?=\s)/g));
  const cut = breaks.length ? breaks[breaks.length - 1].index : -1;
  return cut > 60 ? head.slice(0, cut) + "." : w.slice(0, 22).join(" ") + " …";
}

// Every usable sentence in the sources, with what the scorer needs to know about it.
function candidates(sources, company) {
  const token = (words(company)[0] || company.toLowerCase()).slice(0, 12);
  const out = [];
  for (const src of sources) {
    const title = src.title.toLowerCase();
    const data = /^(wikidata|world bank|sec edgar):/.test(title);
    const owned = data || title.includes(token);
    sentences(src.text).forEach((s) => {
      const fact = data && (NUMFACT.test(s) || TEXTFACT.test(s));
      const n = s.split(" ").length;
      if (!fact && (n < 8 || n > 55 || !/[a-z]{3}/.test(s) || /[|{}<>]|https?:/.test(s))) return;
      if (!owned && !s.toLowerCase().includes(token)) return;
      out.push({ text: s, src: src, fact: fact, data: data, lower: s.toLowerCase(), set: new Set(words(s)) });
    });
  }
  return out;
}

function boostTerms(p) {
  const b = p.brief || {};
  const own = new Set(words(b.company));
  let text = [b.focus, b.purposeNote, p.feedback].concat((b.answers || []).map((a) => a.answer)).join(" ");
  if (/risks and threats/i.test(text)) text += " risk threat fine lawsuit decline loss";
  if (/growth and opportunities/i.test(text)) text += " growth expansion opportunity launch invest";
  return keyTerms(text, own).slice(0, 24);
}

function scoreFor(c, lex, boosts, asOfYear, kpi) {
  const hits = lex.filter((t) => t.re.test(c.text));
  let pts = hits.reduce((a, t) => a + t.pts, 0);
  // One precise term is enough; loose terms need three between them, or sentences land under headings they only brush against.
  if (kpi ? !hits.length || !/\d/.test(c.text) : pts < 3 && !hits.some((t) => t.pts > 1)) return null;
  if (/\d/.test(c.text)) pts += 0.75;
  const years = (c.text.match(/\b(19|20)\d{2}\b/g) || []).map(Number);
  if (years.length) pts += Math.max(...years) >= asOfYear - 2 ? 0.5 : Math.max(...years) < asOfYear - 8 ? -1 : 0;
  const boosted = boosts.filter((w) => c.lower.includes(w.slice(0, 7)));
  pts += boosted.length * 1.5;
  if (c.text.split(" ").length > 40) pts -= 0.5;
  // Show the reader the word as it stands in the sentence, not the stem it was matched by.
  const seen = (t) => { const m = t.re.exec(c.text); return (m[0] + c.text.slice(m.index + m[0].length).match(/^[\p{L}-]*/u)[0]).toLowerCase(); };
  return { pts: pts, hits: Array.from(new Set(hits.map(seen))), boosted: boosted };
}

function rate(fw, slot, picked, slotCount) {
  const t = picked.c.text;
  if (fw.key === "pestel") return UP.test(t) === DOWN.test(t) ? "Mixed" : UP.test(t) ? "Opportunity" : "Threat";
  if (fw.key === "porter") return STRONG.test(t) === WEAK.test(t) ? "Medium" : STRONG.test(t) ? "High" : "Low";
  if (fw.key === "swot") return picked.pts >= 5 ? "High" : picked.pts >= 3.5 ? "Medium" : "Low";
  if (fw.key === "ansoff") return slotCount >= 3 ? "Strong" : slotCount === 2 ? "Some" : "Little";
  if (fw.key === "kpi") return "No target";
  return null;
}

function kpiFacts(cands) {
  const out = [];
  for (const c of cands) {
    const m = c.fact && !/^world bank/i.test(c.src.title) && NUMFACT.exec(c.text);
    if (!m) continue;
    const unit = [m[4], m[5]].filter(Boolean).join(" ");
    out.push({
      slot: /employee/.test(m[1]) ? "operational" : "financial",
      headline: cap(m[1]) + ": " + m[3] + (unit ? " " + unit : "") + " in " + m[6],
      rating: "No target",
      explanation: "A reported figure." + (m[7] ? " The change is measured against " + m[8] + "." : "") + " No published target was found for it.",
      evidence: [{ source: c.src.id, quote: c.text }],
      confidence: /^sec edgar/i.test(c.src.title) ? "high" : "medium",
      openQuestion: /^wikidata/i.test(c.src.title) ? "Does the latest annual report give the same figure?" : "",
      metric: { value: m[3].replace(/,/g, ""), unit: unit, period: m[6], target: "", previous: (m[7] || "").replace(/,/g, "") }
    });
  }
  // The same figure can come from two data sources. Keep the first (SEC is listed before Wikidata when both exist).
  const seen = new Set();
  return out.sort((a, b) => (a.confidence === "high" ? 0 : 1) - (b.confidence === "high" ? 0 : 1)).filter((f) => { const k = f.headline.split(":")[0]; return !seen.has(k) && seen.add(k); });
}

function analyze(p) {
  const fw = FRAMEWORKS[p.framework];
  const b = p.brief || {};
  const sources = Array.isArray(p.sources) ? p.sources : [];
  const lex = LEX[fw.key];
  if (fw.key === "bcg") {
    return { summary: "Not attempted in rule-based mode. A BCG matrix needs market growth and relative market share for each business unit, and the open sources do not give these in a form rules can read.", findings: [],
      gaps: ["BCG placement needs growth and share figures per business unit. The rule-based engine does not estimate them. With an AI key the report gives a judgement-based placement and says so."] };
  }
  const perSlot = { quick: 2, standard: 3, deep: 4 }[b.depth] || 3;
  const asOfYear = Number(String(b.asOf || "").slice(0, 4)) || new Date().getFullYear();
  const boosts = boostTerms(p);
  const cands = candidates(sources, b.company || "");
  const bySlot = {};
  fw.slots.forEach((s) => { bySlot[s.key] = []; });
  for (const c of cands) {
    if (fw.key === "kpi" && c.fact) continue; // handled as metrics below
    let best = null;
    for (const s of fw.slots) {
      const r = scoreFor(c, lex[s.key], boosts, asOfYear, fw.key === "kpi");
      if (r && (!best || r.pts > best.pts)) best = Object.assign(r, { slot: s.key, c: c });
    }
    if (best) bySlot[best.slot].push(best);
  }
  const findings = fw.key === "kpi" ? kpiFacts(cands) : [];
  const gaps = [];
  for (const s of fw.slots) {
    const ranked = bySlot[s.key].sort((x, y) => y.pts - x.pts);
    const picked = [];
    for (const r of ranked) {
      const twin = picked.find((x) => jaccard(x.c.set, r.c.set) > 0.5);
      if (twin) { if (twin.c.src.id !== r.c.src.id && !twin.also) twin.also = r; continue; }
      if (picked.filter((x) => x.c.src.id === r.c.src.id).length >= 2) continue;
      if (picked.length < perSlot) picked.push(r);
    }
    for (const r of picked) {
      const evidence = [{ source: r.c.src.id, quote: r.c.text }];
      if (r.also) evidence.push({ source: r.also.c.src.id, quote: r.also.c.text });
      findings.push({
        slot: s.key, headline: shorten(r.c.text), rating: rate(fw, s.key, r, picked.length),
        explanation: "Placed under " + s.title + " for what it says about " + list(r.hits.slice(0, 3)) + "." +
          (r.boosted.length ? " It matches what you asked about (" + list(r.boosted.slice(0, 3)) + ")." : "") +
          (r.also ? " Two sources say this independently." : ""),
        evidence: evidence,
        confidence: r.also || (r.c.data && /\d/.test(r.c.text) && !/^world bank/i.test(r.c.src.title)) ? "high" : r.pts >= 4 ? "medium" : "low",
        openQuestion: ""
      });
    }
    if (!picked.length && !findings.some((f) => f.slot === s.key)) gaps.push(s.title + ": no sentence in the sources matched this heading.");
  }
  findings.forEach((f, i) => { f.id = "f" + (i + 1); });
  const counts = fw.slots.map((s) => [s.title, findings.filter((f) => f.slot === s.key).length]).sort((a, b) => b[1] - a[1]);
  const used = new Set(findings.flatMap((f) => f.evidence.map((e) => e.source))).size;
  const summary = !findings.length ? "The sources held no sentence that matched the " + fw.name + " headings." :
    findings.length + " extracts from " + used + " source" + (used === 1 ? "" : "s") + ". Most of the evidence is on " + counts[0][0].toLowerCase() + "." +
    (gaps.length ? " Nothing usable on " + list(counts.filter((c) => !c[1]).map((c) => c[0].toLowerCase())) + "." : "") +
    (p.feedback ? " Reader feedback applied: the evidence was re-ranked toward " + (list(boosts.slice(0, 6)) || "your comments") + "." : "");
  return { summary: summary, findings: findings, gaps: gaps };
}

const BY_PURPOSE = {
  "Investment view": ["kpi", "swot", "porter"], "Job interview preparation": ["swot", "bmc", "pestel"], "Competitor analysis": ["porter", "swot", "marketing_mix"],
  "Market entry decision": ["pestel", "porter", "ansoff"], "Course or case study": ["swot", "pestel", "porter"], "General understanding": ["swot", "bmc", "pestel"]
};

function clarify(p) {
  const b = p.brief || {};
  const snips = Array.isArray(p.snippets) ? p.snippets : [];
  const all = snips.map((s) => String(s.snippet || "")).join(" ");
  const wd = snips.find((s) => /^Wikidata:/.test(s.title || ""));
  const lead = snips.find((s) => /^Wikipedia:/.test(s.title || ""));
  const areas = [];
  for (const s of sentences(all)) { const m = TEXTFACT.exec(s); if (m && m[1] === "industry") areas.push(...m[3].split(", ")); }
  const questions = [];
  if (!b.focus) questions.push({ question: "Which part of " + b.company + " should the report focus on?", options: ["The whole group"].concat(Array.from(new Set(areas)).slice(0, 4).map(cap)), why: "Evidence that matches your choice is ranked higher." });
  questions.push({ question: "What should the evidence lean toward?", options: ["Balanced", "Risks and threats", "Growth and opportunities"], why: "Changes which sentences rank first under each heading." });
  return {
    company: { name: wd ? wd.title.replace(/^Wikidata: /, "") : b.company, oneLine: lead ? sentences(lead.snippet)[0] || "" : "", website: "" },
    questions: questions.filter((q) => q.options.length > 1),
    recommended: (BY_PURPOSE[b.purpose] || BY_PURPOSE["General understanding"]).map((k) => ({ framework: k, reason: "Fits when " + FRAMEWORKS[k].useWhen + "." }))
  };
}

// Search terms a person would type: the words of the heading and its hint, not the matching stems.
const searchWords = (fwKey, slot) => {
  const s = FRAMEWORKS[fwKey].slots.find((x) => x.key === slot);
  return Array.from(new Set(words(s.title + " " + s.hint))).filter((w) => !STOP.has(w)).slice(0, 4);
};

function plan(p) {
  const b = p.brief || {};
  const n = { quick: 5, standard: 8, deep: 12 }[b.depth] || 8;
  const fws = (b.frameworks || []).filter((k) => LEX[k]);
  const queries = [{ q: b.company + " strategy annual results outlook", frameworks: [], topic: "news", why: "General picture" }];
  for (let round = 0; queries.length < n && round < 9; round++) {
    for (const k of fws) {
      const s = FRAMEWORKS[k].slots[round];
      if (s && queries.length < n) queries.push({ q: b.company + " " + searchWords(k, s.key).join(" "), frameworks: [k], topic: "news", why: FRAMEWORKS[k].name + ": " + s.title });
    }
  }
  return { queries: queries };
}

function critique(p) {
  const b = p.brief || {};
  const drafts = p.drafts || {};
  const issues = [], followUp = [];
  let total = 0, weak = 0, empty = 0;
  for (const k of Object.keys(drafts).filter((x) => LEX[x] && x !== "bcg")) {
    const d = drafts[k] || {}, fw = FRAMEWORKS[k];
    const fs = Array.isArray(d.findings) ? d.findings : [];
    total += fs.length;
    for (const s of fw.slots) {
      if (fs.some((f) => f.slot === s.key)) continue;
      empty++;
      issues.push({ framework: k, findingId: null, problem: s.title + " has no evidence.", fix: "Search again with terms for this heading and re-rank." });
      if (followUp.length < 4) followUp.push({ q: b.company + " " + searchWords(k, s.key).reverse().join(" ") + " news", frameworks: [k], topic: "news" });
    }
    for (const f of fs.filter((x) => x.confidence === "low").slice(0, 3)) {
      weak++;
      issues.push({ framework: k, findingId: f.id, problem: "Weak keyword match from a single source.", fix: "Replace it if a new source gives a stronger sentence for this heading." });
    }
  }
  return { verdict: total + " extracts checked. " + empty + " heading" + (empty === 1 ? " has" : "s have") + " no evidence and " + weak + " extract" + (weak === 1 ? " rests" : "s rest") + " on a weak single-source match.", issues: issues, followUpQueries: followUp };
}

function synthesize(p) {
  const b = p.brief || {};
  const fws = p.frameworks || {};
  const keys = Object.keys(fws).filter((k) => FRAMEWORKS[k]);
  const rank = { high: 0, medium: 1, low: 2 };
  const all = keys.flatMap((k) => (fws[k].findings || []).map((f) => Object.assign({ fw: k }, f))).sort((x, y) => rank[x.confidence] - rank[y.confidence]);
  const ref = (f) => f.headline.replace(/\s*…$/, "").replace(/[.]$/, "") + " " + (f.sources || []).slice(0, 2).map((s) => "[" + s + "]").join("");
  const top = keys.map((k) => all.find((f) => f.fw === k)).filter(Boolean);
  const gaps = keys.flatMap((k) => (fws[k].gaps || []).map((g) => FRAMEWORKS[k].name + ". " + g));
  const takeaways = Array.from(new Set(top.concat(all).map((f) => ref(f) + "."))).slice(0, 6);
  const risky = all.filter((f) => /^(threats|weaknesses)$/.test(f.slot) || f.rating === "Threat" || (f.fw === "porter" && f.rating === "High"));
  const snapshot = [];
  for (const s of Array.isArray(p.sources) ? p.sources : []) {
    if (!/^(Wikidata|SEC EDGAR):/.test(s.title || "")) continue;
    for (const line of sentences(s.text)) {
      const n = NUMFACT.exec(line), t = !n && TEXTFACT.exec(line);
      const label = cap((n || t || [])[1] || "");
      if (!label || snapshot.some((x) => x.label === label) || snapshot.length >= 8) continue;
      snapshot.push({ label: label, value: n ? [n[3], n[4], n[5]].filter(Boolean).join(" ") + " (" + n[6] + ")" : t[3], source: s.id, quote: line });
    }
  }
  const names = keys.map((k) => FRAMEWORKS[k].name);
  // Risks: threat-type findings first, then any sentence in the sources that reports trouble for the company.
  const risks = risky.map((f) => ref(f) + ".");
  if (risks.length < 3) {
    const trouble = candidates(Array.isArray(p.sources) ? p.sources : [], b.company || "").filter((c) => !c.fact && DOWN.test(c.text))
      .map((c) => ({ c: c, n: (c.text.match(new RegExp(DOWN.source, "gi")) || []).length })).sort((x, y) => y.n - x.n);
    for (const t of trouble) if (risks.length < 5 && !risks.some((r) => r.startsWith(shorten(t.c.text).slice(0, 40)))) risks.push(shorten(t.c.text).replace(/[.…\s]+$/, "") + " [" + t.c.src.id + "].");
  }
  // One best extract per heading, across the chosen frameworks.
  const perSlot = [];
  for (const f of all) if (!perSlot.some((x) => x.fw === f.fw && x.slot === f.slot)) perSlot.push(f);
  const slotTitle = (f) => FRAMEWORKS[f.fw].slots.find((s) => s.key === f.slot).title;
  const facts = snapshot.filter((x) => /^(Industry|Headquarters location|Country|Parent organisation|Revenue|Employee count)$/.test(x.label)).map((x) => x.label.toLowerCase() + ": " + x.value);
  return {
    title: b.company + ": " + (names.length > 3 ? names.length + " strategy frameworks" : list(names)),
    executiveSummary: [
      [b.companyLine, facts.length ? "On record: " + facts.join("; ") + (snapshot[0] ? " [" + snapshot[0].source + "]" : "") + "." : ""].filter(Boolean).join(" "),
      perSlot.length ? "What the sources say. " + perSlot.slice(0, 5).map((f) => slotTitle(f) + ": " + ref(f)).join(". ") + "." : "The open sources returned too little about this company to fill the frameworks.",
      gaps.length ? "Nothing usable was found on " + list(gaps.slice(0, 4).map((g) => g.split(". ")[1].split(":")[0].toLowerCase())) + "." : ""
    ].filter(Boolean),
    keyTakeaways: takeaways,
    implications: [], // connecting findings needs reasoning, which this engine does not do
    risks: Array.from(new Set(risks)).slice(0, 5),
    openQuestions: gaps.slice(0, 6),
    snapshot: snapshot
  };
}

// Two companies: each gets its own summary, then the facts both have on record are set side by side.
// The engine does not judge which company is better placed, so no row has a winner.
function compare(p) {
  const b = p.brief || {}, r = p.rival;
  const A = synthesize(Object.assign({}, p, { rival: null }));
  const B = synthesize({ brief: Object.assign({}, b, { company: r.company, companyLine: r.companyLine }), frameworks: r.frameworks, sources: r.sources });
  const val = (x) => x.value + (x.source ? " [" + x.source + "]" : "");
  const rows = A.snapshot.filter((x) => B.snapshot.some((y) => y.label === x.label)).map((x) => ({ dimension: x.label, a: val(x), b: val(B.snapshot.find((y) => y.label === x.label)), edge: "even" }));
  for (const k of Object.keys(p.frameworks || {}).filter((x) => FRAMEWORKS[x])) {
    const n = (fws) => { const fs = ((fws[k] || {}).findings || []); return fs.length + " extract" + (fs.length === 1 ? "" : "s") + " under " + new Set(fs.map((f) => f.slot)).size + " of " + FRAMEWORKS[k].slots.length + " headings"; };
    rows.push({ dimension: FRAMEWORKS[k].name + " evidence", a: n(p.frameworks), b: n(r.frameworks), edge: "even" });
  }
  const mix = (x, y, n) => x.slice(0, n).map((t) => b.company + ". " + t).concat(y.slice(0, n).map((t) => r.company + ". " + t));
  return {
    title: b.company + " and " + r.company + ": side by side",
    executiveSummary: [A.executiveSummary[0], B.executiveSummary[0], "The two companies were researched the same way and their evidence is set side by side below. This engine does not judge which one is better placed; with a Gemini key an AI model writes that comparison."].filter(Boolean),
    keyTakeaways: A.keyTakeaways.slice(0, 3).concat(B.keyTakeaways.slice(0, 3)),
    comparison: rows.slice(0, 10), implications: [],
    risks: mix(A.risks, B.risks, 3), openQuestions: mix(A.openQuestions, B.openQuestions, 3), snapshot: []
  };
}

function engineStep(step, p) {
  if (step === "clarify") return clarify(p);
  if (step === "plan") return plan(p);
  if (step === "analyze" || step === "revise") return analyze(p);
  if (step === "critique") return critique(p);
  if (step === "synthesize") return p.rival ? compare(p) : synthesize(p);
  return {};
}

module.exports = { engineStep, sentences, candidates, LEX };
