"use strict";
const { STEPS, SYSTEM, cleanBrief, cleanSources, rival } = require("../lib/steps.js");
const { generateJSON } = require("../lib/gemini.js");
const { engineStep } = require("../lib/engine.js");
const { mockStep } = require("../lib/mock.js");
const { allow, spend, clientIp } = require("../lib/limit.js");
const { FRAMEWORKS } = require("../public/shared.js");

const OVER = "The rule-based engine does the rest of this report. Add your own free Gemini key in Settings to keep the AI model.";
const { send, body, userKey } = require("../lib/http.js");

// With a Gemini key (the site's or the visitor's) an AI model does the step.
// Without one the rule-based engine does it, so the site works with no key at all.
module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  try {
    const p = await body(req);
    const step = STEPS[p.step];
    if (!step) return send(res, 400, { error: "Unknown step" });
    const own = userKey(req, "x-gemini-key"), ip = clientIp(req);
    if (!allow(ip, "step", Number(process.env.STEP_LIMIT_PER_HOUR || 600))) return send(res, 429, { error: "Too many requests in the last hour. Try again later." });
    const rulesInput = () => Object.assign({}, p, { brief: cleanBrief(p.brief), sources: cleanSources(p.sources, 40), feedback: String(p.feedback || "").slice(0, 2000), rival: rival(p) });
    if ((p.step === "analyze" || p.step === "revise") && !FRAMEWORKS[p.framework]) return send(res, 400, { error: "Unknown framework" });
    let out, engine = "ai", notice = "", key = own;
    if (process.env.MOCK_AI === "1") out = mockStep(p.step, p);
    else {
      // The site's own free key is shared by every visitor, so it has a daily budget per visitor and for the whole site.
      // Past the budget the rule-based engine takes over: the visitor still gets a report and the quota lasts the day.
      if (!own && process.env.GEMINI_API_KEY) {
        const over = spend("ai", ip, Number(process.env.AI_STEPS_PER_VISITOR_PER_DAY || 150), Number(process.env.AI_STEPS_PER_DAY || 800));
        if (over) notice = (over === "visitor" ? "You have used today's free AI allowance. " : "The site's free AI allowance for today is used up. ") + OVER;
        else key = process.env.GEMINI_API_KEY;
      }
      if (key) {
        try { out = await generateJSON({ key: key, model: process.env.GEMINI_MODEL, system: SYSTEM, prompt: step.prompt(p) }); }
        catch (e) { if (own || e.status !== 429) throw e; notice = "The site's free AI quota is used up for now. " + OVER; }
      }
      if (!out) { engine = "rules"; out = engineStep(p.step, rulesInput()); }
    }
    send(res, 200, Object.assign(step.post(out, p), { engine: engine }, notice ? { notice: notice } : {}));
  } catch (e) {
    send(res, e.status || 500, { error: e.message || "Server error" });
  }
};
