"use strict";
const { STEPS, SYSTEM, cleanBrief, cleanSources } = require("../lib/steps.js");
const { generateJSON } = require("../lib/gemini.js");
const { engineStep } = require("../lib/engine.js");
const { mockStep } = require("../lib/mock.js");
const { allow, clientIp } = require("../lib/limit.js");
const { send, body, userKey } = require("../lib/http.js");

// With a Gemini key (the site's or the visitor's) an AI model does the step.
// Without one the rule-based engine does it, so the site works with no key at all.
module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  try {
    const p = await body(req);
    const step = STEPS[p.step];
    if (!step) return send(res, 400, { error: "Unknown step" });
    const own = userKey(req, "x-gemini-key");
    const key = own || process.env.GEMINI_API_KEY;
    if (!own && !allow(clientIp(req), "step", Number(process.env.STEP_LIMIT_PER_HOUR || (key ? 60 : 600)))) {
      return send(res, 429, { error: "Hourly limit reached. Try again later, or add your own free Gemini key in Settings." });
    }
    let out, engine = "ai";
    if (process.env.MOCK_AI === "1") out = mockStep(p.step, p);
    else if (key) out = await generateJSON({ key: key, model: process.env.GEMINI_MODEL, system: SYSTEM, prompt: step.prompt(p) });
    else {
      if ((p.step === "analyze" || p.step === "revise") && !require("../public/shared.js").FRAMEWORKS[p.framework]) return send(res, 400, { error: "Unknown framework" });
      engine = "rules";
      out = engineStep(p.step, Object.assign({}, p, { brief: cleanBrief(p.brief), sources: cleanSources(p.sources, 40), feedback: String(p.feedback || "").slice(0, 2000) }));
    }
    send(res, 200, Object.assign(step.post(out, p), { engine: engine }));
  } catch (e) {
    send(res, e.status || 500, { error: e.message || "Server error" });
  }
};
