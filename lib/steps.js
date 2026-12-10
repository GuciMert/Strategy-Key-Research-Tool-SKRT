"use strict";
// The agent's thinking steps. Prompts live here, on the server, so the public endpoint
// only runs these steps and cannot be used as a general chatbot.

const { FRAMEWORKS, PURPOSES, checkQuote } = require("../public/shared.js");

const STYLE = [
  "Write plain, specific English for a smart reader who is not a specialist.",
  "Short sentences. Concrete facts, numbers and dates over adjectives.",
  "Never use: delve, landscape, robust, leverage, navigate, ever-evolving, testament, tapestry, pivotal, crucial, seamless, cutting-edge, in today's world, it is important to note.",
  "No exclamation marks, no marketing tone, no filler openings.",
  "State facts directly and let the citation show where they come from. Never open a sentence with: based on the sources, according to the provided data, the sources indicate, the sources note."
].join(" ");

const SYSTEM = "You are a careful strategy analyst. You only state what the provided sources support, and you say clearly when something is your inference or is unknown. " + STYLE + " Reply with a single JSON object and nothing else.";

// ---------- input cleaning (the request body comes from the browser) ----------
const str = (v, n) => String(v == null ? "" : v).slice(0, n || 500);
function cleanBrief(b) {
  b = b || {};
  return {
    company: str(b.company, 120).trim(),
    focus: str(b.focus, 300),
    purpose: PURPOSES.includes(b.purpose) ? b.purpose : "General understanding",
    purposeNote: str(b.purposeNote, 500),
    asOf: /^\d{4}-\d{2}-\d{2}$/.test(b.asOf) ? b.asOf : new Date().toISOString().slice(0, 10),
    frameworks: Array.isArray(b.frameworks) ? b.frameworks.filter((k) => FRAMEWORKS[k]).slice(0, 9) : [],
    depth: ["quick", "standard", "deep"].includes(b.depth) ? b.depth : "standard",
    companyLine: str(b.companyLine, 300),
    answers: Array.isArray(b.answers) ? b.answers.slice(0, 5).map((x) => ({ question: str(x && x.question, 300), answer: str(x && x.answer, 300) })) : []
  };
}
function cleanSources(list, max) {
  return (Array.isArray(list) ? list : []).slice(0, max || 20).map((s) => ({
    id: str(s.id, 8), title: str(s.title, 200), url: str(s.url, 500), date: str(s.date, 10), text: str(s.text, 6000)
  })).filter((s) => /^S\d+$/.test(s.id));
}

// The second company of a comparison, as sent by the browser: its name, framework results and sources.
function rival(p) {
  const r = p && p.rival;
  if (!r || typeof r !== "object" || !str(r.company, 120).trim()) return null;
  return { company: str(r.company, 120).trim(), companyLine: str(r.companyLine, 300), frameworks: r.frameworks && typeof r.frameworks === "object" ? r.frameworks : {}, sources: cleanSources(r.sources, 40) };
}

function briefText(b) {
  const lines = [
    "Company: " + b.company + (b.companyLine ? " (" + b.companyLine + ")" : ""),
    "Scope / market focus: " + (b.focus || "the company as a whole"),
    "Reader's purpose: " + b.purpose + (b.purposeNote ? " — " + b.purposeNote : ""),
    "Analysis date (write as of this date): " + b.asOf
  ];
  for (const a of b.answers) if (a.answer) lines.push("Clarification — " + a.question + " " + a.answer);
  return lines.join("\n");
}

const sourcesText = (sources) => sources.map((s) => "[" + s.id + "] " + s.title + (s.date ? " (published " + s.date + ")" : "") + "\nURL: " + s.url + "\n" + s.text).join("\n\n---\n\n");

function frameworkSpec(fw) {
  return fw.name + ": " + fw.about + "\nSlots (use these keys exactly):\n" + fw.slots.map((s) => "- " + s.key + ": " + s.title + (s.hint ? " — " + s.hint : "")).join("\n") +
    (fw.rating ? "\nRating field \"" + fw.rating.label + "\", one of: " + fw.rating.values.join(", ") : "\nNo rating: set rating to null.");
}

// ---------- steps ----------
const STEPS = {
  clarify: {
    prompt(p) {
      const b = cleanBrief(p.brief);
      const snippets = (Array.isArray(p.snippets) ? p.snippets : []).slice(0, 6).map((s) => "- " + str(s.title, 150) + ": " + str(s.snippet, 400)).join("\n");
      return [
        briefText(b),
        "Frameworks chosen by the reader: " + (b.frameworks.length ? b.frameworks.map((k) => FRAMEWORKS[k].name).join(", ") : "none, recommend some"),
        "Available frameworks:\n" + Object.values(FRAMEWORKS).map((f) => "- " + f.key + ": " + f.name + ", useful when " + f.useWhen).join("\n"),
        "Quick web results about the company:\n" + (snippets || "(none)"),
        "Task: before researching, decide what you need to ask the reader. Ask at most 3 short multiple-choice questions, only where the answer changes the research: for example which business unit, country or market to focus on (Porter's Five Forces always needs one specific market), which competitors to compare against, or which time period. Skip questions the brief already answers. Each question has 2-5 short options.",
        "Also recommend 2-4 frameworks that best fit the purpose (always do this, even if the reader chose some), each with a one-sentence reason tied to the purpose.",
        'JSON shape: {"company":{"name":"","oneLine":"what the company does, one sentence","website":""},"questions":[{"question":"","options":["",""],"why":"one short sentence"}],"recommended":[{"framework":"key","reason":""}]}'
      ].join("\n\n");
    },
    post(out) {
      const q = Array.isArray(out.questions) ? out.questions : [];
      return {
        company: { name: str(out.company && out.company.name, 120), oneLine: str(out.company && out.company.oneLine, 300), website: str(out.company && out.company.website, 200) },
        questions: q.slice(0, 3).map((x) => ({ question: str(x.question, 200), why: str(x.why, 200), options: (Array.isArray(x.options) ? x.options : []).slice(0, 5).map((o) => str(o, 120)) })).filter((x) => x.question && x.options.length),
        recommended: (Array.isArray(out.recommended) ? out.recommended : []).filter((r) => r && FRAMEWORKS[r.framework]).slice(0, 4).map((r) => ({ framework: r.framework, reason: str(r.reason, 250) }))
      };
    }
  },

  plan: {
    prompt(p) {
      const b = cleanBrief(p.brief);
      const n = { quick: 5, standard: 8, deep: 12 }[b.depth];
      return [
        briefText(b),
        "Frameworks to complete: " + b.frameworks.map((k) => k + " (" + FRAMEWORKS[k].name + ")").join(", "),
        "Task: write " + n + " web search queries that will find the evidence these frameworks need. Prefer primary and reliable sources: annual reports, results releases, regulator and government publications, industry statistics, reputable press. Include the company name or market in each query and a year where useful. Cover every framework. Mark each query with the framework keys it serves. Use topic \"news\" only for recent events.",
        'JSON shape: {"queries":[{"q":"","frameworks":["key"],"topic":"general|news","why":"short"}]}'
      ].join("\n\n");
    },
    post(out, p) {
      const b = cleanBrief(p.brief);
      return {
        queries: (Array.isArray(out.queries) ? out.queries : []).slice(0, 14).map((x) => ({
          q: str(x.q, 250), why: str(x.why, 200), topic: x.topic === "news" ? "news" : "general",
          frameworks: (Array.isArray(x.frameworks) ? x.frameworks : []).filter((k) => b.frameworks.includes(k))
        })).filter((x) => x.q)
      };
    }
  },

  analyze: {
    prompt(p) { return analysisPrompt(p, false); },
    post: postFindings
  },

  revise: {
    prompt(p) { return analysisPrompt(p, true); },
    post: postFindings
  },

  critique: {
    prompt(p) {
      const b = cleanBrief(p.brief);
      const drafts = p.drafts && typeof p.drafts === "object" ? p.drafts : {};
      const text = Object.keys(drafts).filter((k) => FRAMEWORKS[k]).map((k) => {
        const d = drafts[k] || {};
        return "## " + FRAMEWORKS[k].name + " (" + k + ")\nSummary: " + str(d.summary, 600) + "\n" + (Array.isArray(d.findings) ? d.findings : []).slice(0, 30).map((f) =>
          "- [" + str(f.id, 12) + "] " + str(f.slot, 30) + " | " + str(f.rating, 20) + " | " + str(f.headline, 200) + " | support: " + str(f.support, 15) + " | confidence: " + str(f.confidence, 10)).join("\n") +
          "\nGaps noted: " + (Array.isArray(d.gaps) ? d.gaps.slice(0, 6).map((g) => str(g, 200)).join("; ") : "none");
      }).join("\n\n");
      const src = cleanSources(p.sources, 40).map((s) => s.id + ": " + s.title + (s.date ? " (" + s.date + ")" : "")).join("\n");
      return [
        briefText(b),
        "Draft analysis:\n" + text,
        "Sources used:\n" + src,
        "Task: review this draft as a demanding senior partner. Look for: findings whose support is 'unverified' or 'unsupported'; ratings that the evidence does not justify; empty slots and slots with only one finding (ask for more where the sources allow); claims about the wrong market or wrong period (anything dated after " + b.asOf + " must not be used); contradictions between frameworks; missing obvious facts a reader would expect for this purpose; Porter rivals confused with substitutes. Be specific: name the finding id or slot and say exactly what to fix. The reader of the final report sees each problem, so write it as one plain sentence that names the claim, for example \"The claim that Beko is a star in Europe has no quote behind it\"; never mention field names such as support or unverified.",
        "Then write up to 4 follow-up web search queries that would close the most important evidence gaps.",
        'JSON shape: {"issues":[{"framework":"key","findingId":"id or null","problem":"","fix":""}],"followUpQueries":[{"q":"","frameworks":["key"],"topic":"general|news"}],"verdict":"one or two sentences on overall quality"}'
      ].join("\n\n");
    },
    post(out, p) {
      const b = cleanBrief(p.brief);
      return {
        verdict: str(out.verdict, 400),
        issues: (Array.isArray(out.issues) ? out.issues : []).filter((i) => i && FRAMEWORKS[i.framework]).slice(0, 24).map((i) => ({ framework: i.framework, findingId: i.findingId ? str(i.findingId, 12) : null, problem: str(i.problem, 300), fix: str(i.fix, 300) })),
        followUpQueries: (Array.isArray(out.followUpQueries) ? out.followUpQueries : []).slice(0, 4).map((x) => ({
          q: str(x.q, 250), topic: x.topic === "news" ? "news" : "general", frameworks: (Array.isArray(x.frameworks) ? x.frameworks : []).filter((k) => b.frameworks.includes(k))
        })).filter((x) => x.q)
      };
    }
  },

  synthesize: {
    prompt(p) {
      const b = cleanBrief(p.brief);
      const fws = p.frameworks && typeof p.frameworks === "object" ? p.frameworks : {};
      const results = (fws) => Object.keys(fws).filter((k) => FRAMEWORKS[k]).map((k) => {
        const d = fws[k] || {};
        return "## " + FRAMEWORKS[k].name + "\n" + str(d.summary, 800) + "\n" + (Array.isArray(d.findings) ? d.findings : []).slice(0, 30).map((f) =>
          "- " + str(f.slot, 30) + " | " + str(f.rating, 20) + " | " + str(f.headline, 200) + " (" + (Array.isArray(f.sources) ? f.sources.slice(0, 4).join(", ") : "") + "; " + str(f.support, 12) + ")").join("\n");
      }).join("\n\n");
      const text = results(fws);
      const extracts = (list) => cleanSources(list, 8).map((s) => ({ ...s, text: s.text.slice(0, 1500) }));
      const sources = extracts(p.sources);
      const r = rival(p);
      if (r) {
        return [
          briefText(b),
          "This is a comparison of two companies with the same brief. Company A: " + b.company + ". Company B: " + r.company + (r.companyLine ? " (" + r.companyLine + ")" : "") + ".",
          "Framework results for " + b.company + " (A):\n" + text,
          "Framework results for " + r.company + " (B):\n" + results(r.frameworks),
          "Key source extracts:\n" + sourcesText(sources.concat(extracts(r.sources))),
          "Task: write the front part of a comparison report for the reader's purpose (" + b.purpose + ").",
          "- title: a specific title naming both companies.",
          "- executiveSummary: 2-3 short paragraphs. Lead with which company is better placed for the reader's purpose and why, then where the other one is ahead. Cite source ids in square brackets like [S3] after the facts they support. Only use facts present in the framework results or extracts. If the evidence does not settle it, say so.",
          "- keyTakeaways: 4-6 one-sentence takeaways, each naming the company or companies it is about.",
          "- comparison: 6-9 rows that set the two side by side on what matters for this purpose (for example size, growth, profitability, market position, main strength, main weakness, biggest risk). Each row {dimension, a, b, edge}: a and b are one short sentence each about that company with citations, and edge is \"a\" or \"b\" for the company that is better placed on that row, or \"even\" when the evidence does not separate them. Compare like with like: same measure and period where the sources allow, and say when they differ.",
          "- implications: 3-4 items on what the differences mean (for example where one company's strength meets the other's weakness), each {title, text} with citations.",
          "- risks: 3-5 things to watch, each naming the company. openQuestions: 3-5 things the research could not answer.",
          "- snapshot: leave empty.",
          'JSON shape: {"title":"","executiveSummary":[""],"keyTakeaways":[""],"comparison":[{"dimension":"","a":"","b":"","edge":"a|b|even"}],"implications":[{"title":"","text":""}],"risks":[""],"openQuestions":[""],"snapshot":[]}'
        ].join("\n");
      }
      return [
        briefText(b),
        "Framework results:\n" + text,
        "Key source extracts for the company snapshot:\n" + sourcesText(sources),
        "Task: write the front part of the report for the reader's purpose (" + b.purpose + ").",
        "- title: a specific report title.",
        "- executiveSummary: 2-3 short paragraphs. Lead with the answer the reader needs. Cite source ids in square brackets like [S3] after the facts they support. Only use facts present in the framework results or extracts.",
        "- keyTakeaways: 4-6 one-sentence takeaways.",
        "- implications: 3-4 items connecting findings across frameworks (for example an external threat that hits a stated weakness), each {title, text} with citations.",
        "- risks: 3-5 things to watch. openQuestions: 3-5 things the research could not answer.",
        "- snapshot: 4-8 basic facts (headquarters, size, revenue, employees, main segments, ownership...) taken from the extracts, each {label, value, source, quote} where quote is copied word for word from that source.",
        'JSON shape: {"title":"","executiveSummary":[""],"keyTakeaways":[""],"implications":[{"title":"","text":""}],"risks":[""],"openQuestions":[""],"snapshot":[{"label":"","value":"","source":"S1","quote":""}]}'
      ].join("\n");
    },
    post(out, p) {
      const byId = {};
      cleanSources(p.sources, 40).concat(rival(p) ? rival(p).sources : []).forEach((s) => { byId[s.id] = s; });
      const arr = (v, n, m) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => str(x, m)).filter(Boolean);
      return {
        title: str(out.title, 200),
        executiveSummary: arr(out.executiveSummary, 4, 1500),
        keyTakeaways: arr(out.keyTakeaways, 6, 300),
        implications: (Array.isArray(out.implications) ? out.implications : []).slice(0, 5).map((x) => ({ title: str(x && x.title, 120), text: str(x && x.text, 800) })).filter((x) => x.text),
        comparison: (Array.isArray(out.comparison) ? out.comparison : []).slice(0, 10).map((x) => ({ dimension: str(x && x.dimension, 80), a: str(x && x.a, 400), b: str(x && x.b, 400), edge: ["a", "b"].includes(x && x.edge) ? x.edge : "even" })).filter((x) => x.dimension && (x.a || x.b)),
        risks: arr(out.risks, 6, 300),
        openQuestions: arr(out.openQuestions, 6, 300),
        snapshot: (Array.isArray(out.snapshot) ? out.snapshot : []).slice(0, 8).map((x) => {
          const src = byId[str(x && x.source, 8)];
          return { label: str(x && x.label, 60), value: str(x && x.value, 200), source: src ? src.id : "", quote: str(x && x.quote, 400), check: src ? checkQuote(x.quote, src.text) : "missing" };
        }).filter((x) => x.label && x.value)
      };
    }
  }
};

function analysisPrompt(p, revising) {
  const b = cleanBrief(p.brief);
  const fw = FRAMEWORKS[p.framework];
  if (!fw) throw Object.assign(new Error("Unknown framework"), { status: 400 });
  const sources = cleanSources(p.sources, 16);
  const parts = [
    briefText(b),
    "Framework:\n" + frameworkSpec(fw),
    "Sources:\n" + (sourcesText(sources) || "(no sources found)")
  ];
  if (revising) {
    parts.push("Your previous draft (JSON):\n" + JSON.stringify(p.draft || {}).slice(0, 12000));
    const issues = (Array.isArray(p.issues) ? p.issues : []).slice(0, 12).map((i) => "- " + (i.findingId ? "[" + str(i.findingId, 12) + "] " : "") + str(i.problem, 300) + " Fix: " + str(i.fix, 300)).join("\n");
    if (issues) parts.push("Reviewer's issues to fix:\n" + issues);
    if (p.feedback) parts.push("The reader's own feedback (follow it unless it asks for something the sources cannot support):\n" + str(p.feedback, 2000));
    parts.push("Task: produce an improved version of the analysis. Keep good findings and their ids, fix the issues, use new sources where they help, remove claims you cannot support.");
  } else {
    parts.push("Task: complete the framework for this company and scope.");
  }
  parts.push([
    "Rules:",
    "- Depth: write 2 to 4 findings for every slot, each making a different point backed by its own evidence (for example a fact, a number, a recent change, a comparison with a rival). Go through every source before you stop. A slot with a single finding is thin: allow it only when no other source says anything on that slot, and then name the slot in gaps. Leave a slot empty and add it to gaps if the sources say nothing useful.",
    "- Each finding: a headline (one sentence, the conclusion), an explanation (2-4 sentences: the reasoning from evidence to conclusion, say what is inference), evidence (1-3 items, each a source id and a quote copied word for word from that source, max 40 words, no ellipsis), a confidence (high, medium or low), and an openQuestion (what would change or confirm this).",
    "- Only use sources published on or before " + b.asOf + ". Do not use your own memory for numbers.",
    "- Do not confuse the company with its whole industry: say which one each finding is about.",
    fw.layout === "kpi" ? "- For each KPI also give metric: {value, unit, period, target (or empty), previous (value for the previous period or empty)} copied from the sources." : "",
    fw.layout === "bcg" ? "- Each finding is one business unit (a division, brand or product line the company itself reports): headline names the unit and its quadrant; say in the explanation which numbers (growth, share) placed it there, or that it is a judgement. Also give unit: {name (short, as the company calls it), growth (market growth with its unit, e.g. \"12%\", or empty), share (relative or absolute market share, e.g. \"35%\", or empty), size (the unit's share of company revenue as a number in percent, or empty)}, with numbers copied from the sources only." : "",
    "- summary: 2-3 sentences with the overall conclusion of this framework for the reader's purpose.",
    'JSON shape: {"summary":"","findings":[{"id":"short id like f1","slot":"slot key","headline":"","rating":' + (fw.rating ? '"one of the values"' : "null") + ',"explanation":"","evidence":[{"source":"S1","quote":""}],"confidence":"high|medium|low","openQuestion":""' + (fw.layout === "kpi" ? ',"metric":{"value":"","unit":"","period":"","target":"","previous":""}' : "") + (fw.layout === "bcg" ? ',"unit":{"name":"","growth":"","share":"","size":""}' : "") + '}],"gaps":[""]}'
  ].filter(Boolean).join("\n"));
  return parts.join("\n\n");
}

function postFindings(out, p) {
  const fw = FRAMEWORKS[p.framework];
  const byId = {};
  cleanSources(p.sources, 40).forEach((s) => { byId[s.id] = s; });
  const slots = fw.slots.map((s) => s.key);
  const seen = new Set();
  const findings = (Array.isArray(out.findings) ? out.findings : []).filter((f) => f && slots.includes(f.slot)).slice(0, 40).map((f, i) => {
    let id = str(f.id, 12).replace(/[^\w-]/g, "") || "f" + (i + 1);
    if (seen.has(id)) id += "_" + i;
    seen.add(id);
    const evidence = (Array.isArray(f.evidence) ? f.evidence : []).slice(0, 3).filter((e) => e && byId[e.source]).map((e) => ({
      source: e.source, quote: str(e.quote, 500), check: checkQuote(e.quote, byId[e.source].text)
    }));
    const m = f.metric && typeof f.metric === "object" ? f.metric : null;
    const u = f.unit && typeof f.unit === "object" ? f.unit : null;
    return {
      id: id, slot: f.slot,
      headline: str(f.headline, 300), explanation: str(f.explanation, 1200),
      rating: fw.rating && fw.rating.values.includes(f.rating) ? f.rating : null,
      evidence: evidence,
      confidence: ["high", "medium", "low"].includes(f.confidence) ? f.confidence : "medium",
      openQuestion: str(f.openQuestion, 300),
      metric: fw.layout === "kpi" && m ? { value: str(m.value, 40), unit: str(m.unit, 30), period: str(m.period, 40), target: str(m.target, 60), previous: str(m.previous, 40) } : undefined,
      unit: fw.layout === "bcg" && u ? { name: str(u.name, 40), growth: str(u.growth, 20), share: str(u.share, 20), size: str(u.size, 12) } : undefined
    };
  }).filter((f) => f.headline);
  return { summary: str(out.summary, 1200), findings: findings, gaps: (Array.isArray(out.gaps) ? out.gaps : []).slice(0, 8).map((g) => str(g, 250)).filter(Boolean) };
}

module.exports = { STEPS, SYSTEM, cleanBrief, cleanSources, rival };
