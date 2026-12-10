"use strict";
// Gemini REST call that returns parsed JSON. No SDK: one fetch, retries on rate limits.

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODEL = "gemini-2.5-flash-lite";

function parseJSON(text) {
  const t = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(t); } catch (e) { /* fall through */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("Model did not return JSON");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Retry delay from Gemini's RetryInfo ("17s"), else exponential.
function retryDelay(body, attempt) {
  const m = /"retryDelay":\s*"(\d+(?:\.\d+)?)s"/.exec(body || "");
  return Math.min(m ? Number(m[1]) * 1000 + 500 : 2000 * 2 ** attempt, 20000);
}

async function generateJSON({ key, model, system, prompt, deadline = Date.now() + 50000 }) {
  if (!key) throw Object.assign(new Error("No Gemini API key configured"), { status: 500 });
  let m = model || DEFAULT_MODEL, jsonMode = true;
  for (let attempt = 0; attempt < 5; attempt++) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }]
    };
    if (jsonMode) body.generationConfig = { responseMimeType: "application/json" };
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(m) + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body)
    });
    const text = await res.text();
    if (res.ok) {
      const data = JSON.parse(text);
      const out = ((data.candidates || [])[0] || {}).content;
      const s = out && out.parts ? out.parts.map((p) => p.text || "").join("") : "";
      if (!s) throw Object.assign(new Error("Empty answer from model" + (data.promptFeedback ? " (" + JSON.stringify(data.promptFeedback) + ")" : "")), { status: 502 });
      return parseJSON(s);
    }
    // Newer models may reject the legacy JSON-mode field; the prompt still asks for JSON.
    if (res.status === 400 && jsonMode && /responseMimeType|response_mime_type/i.test(text)) { jsonMode = false; continue; }
    if (res.status === 404 && m !== FALLBACK_MODEL) { m = FALLBACK_MODEL; continue; }
    if ((res.status === 429 || res.status === 503 || res.status === 500) && attempt < 4) {
      const wait = retryDelay(text, attempt);
      if (Date.now() + wait < deadline) { await sleep(wait); continue; }
    }
    const err = new Error(res.status === 429 ? "The free AI quota is used up for now. Try again later or add your own free Gemini key in Settings." : res.status === 400 || res.status === 403 ? "Gemini rejected the request: " + text.slice(0, 300) : "Gemini error " + res.status);
    err.status = res.status === 429 ? 429 : 502;
    throw err;
  }
  throw Object.assign(new Error("Gemini did not answer after several tries"), { status: 502 });
}

module.exports = { generateJSON, parseJSON, DEFAULT_MODEL };
