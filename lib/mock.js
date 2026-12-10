"use strict";
// Offline stand-in for Gemini and Tavily (MOCK_AI=1). Used by the tests and for working on the UI without keys.
// Its text is clearly labelled as sample text so it can never be mistaken for research.
const { FRAMEWORKS } = require("../public/shared.js");

function mockSearch(query) {
  const base = query.replace(/[^\w\s]/g, "").split(/\s+/).slice(0, 4).join(" ");
  return [1, 2, 3].map((i) => ({
    title: "Sample source " + i + " for " + base,
    url: "https://example.com/" + encodeURIComponent(base.toLowerCase().replace(/\s+/g, "-")) + "/" + i,
    date: "2025-0" + i + "-15",
    text: "This is offline sample text number " + i + " about " + base + ". The company reported steady revenue growth of four percent in the last financial year. " +
      "Competition in its main market comes from three large rivals and many small local firms. Customers can switch suppliers with little cost. " +
      "Regulators announced new reporting rules that take effect next year. ".repeat(3),
    snippet: "Offline sample text about " + base
  }));
}

function mockStep(step, p) {
  const b = p.brief || {};
  if (step === "clarify") {
    return {
      company: { name: b.company, oneLine: b.company + " (offline sample, no AI used)", website: "" },
      questions: [{ question: "Which part of " + b.company + " should the report focus on?", options: ["The whole group", "Its main consumer business", "One country"], why: "Market forces differ by business." }],
      recommended: [{ framework: "swot", reason: "Gives a quick overall picture." }, { framework: "porter", reason: "Shows how competitive the main market is." }]
    };
  }
  if (step === "plan") {
    return { queries: (b.frameworks || []).map((k) => ({ q: b.company + " " + FRAMEWORKS[k].name + " evidence", frameworks: [k], topic: "general", why: "sample" })) };
  }
  if (step === "analyze" || step === "revise") {
    const fw = FRAMEWORKS[p.framework];
    const src = (p.sources || [])[0];
    const findings = fw.slots.slice(0, fw.layout === "bcg" ? 4 : 3).map((s, i) => ({
      id: "f" + (i + 1), slot: s.key,
      headline: "Sample finding for " + s.title + (step === "revise" ? " (revised)" : ""),
      rating: fw.rating ? fw.rating.values[i % fw.rating.values.length] : null,
      explanation: "Offline sample reasoning. " + (p.feedback ? "Reader feedback applied: " + String(p.feedback).slice(0, 80) : ""),
      evidence: src ? [{ source: src.id, quote: i === 2 ? "This sentence does not appear in any source at all." : "Customers can switch suppliers with little cost." }] : [],
      confidence: "medium", openQuestion: "What would confirm this?",
      metric: fw.layout === "kpi" ? { value: String(100 + i * 5), unit: "m$", period: "2024", target: i === 0 ? "110" : "", previous: "95" } : undefined,
      unit: fw.layout === "bcg" ? { name: "Sample unit " + (i + 1), growth: i < 2 ? 12 - i * 3 + "%" : "", share: i % 2 ? "" : "30%", size: String(40 - i * 10) } : undefined
    }));
    return { summary: "Offline sample summary for " + fw.name + ".", findings: findings, gaps: [fw.slots[fw.slots.length - 1].title + " has no evidence yet."] };
  }
  if (step === "critique") {
    const k = Object.keys(p.drafts || {})[0];
    return { verdict: "Sample review.", issues: k ? [{ framework: k, findingId: "f3", problem: "Quote not found in the source.", fix: "Find a real quote or drop it." }] : [], followUpQueries: k ? [{ q: b.company + " follow up", frameworks: [k], topic: "general" }] : [] };
  }
  if (step === "synthesize") {
    const s = (p.sources || [])[0];
    return {
      title: b.company + ": sample strategy report", executiveSummary: ["Offline sample summary paragraph citing a source [" + (s ? s.id : "S1") + "]."],
      keyTakeaways: ["Sample takeaway one.", "Sample takeaway two."], implications: [{ title: "Sample link", text: "A threat meets a weakness." }],
      comparison: p.rival ? [{ dimension: "Sample dimension", a: "Sample point for " + b.company + " [" + (s ? s.id : "S1") + "].", b: "Sample point for " + p.rival.company + ".", edge: "a" }] : [],
      risks: ["Sample risk."], openQuestions: ["Sample open question."],
      snapshot: s ? [{ label: "Revenue growth", value: "4% last year", source: s.id, quote: "The company reported steady revenue growth of four percent in the last financial year." }] : []
    };
  }
  return {};
}

module.exports = { mockStep, mockSearch };
