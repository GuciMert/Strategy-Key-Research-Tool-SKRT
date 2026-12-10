"use strict";
// Turns a finished report into a PDF file. The browser sends the report data, the server renders it with the same
// code and stylesheet the page uses, and a headless Chromium prints it. So the PDF matches the screen and is a real download.
const fs = require("fs");
const path = require("path");
const R = require("../public/report.js");
const { allow, clientIp } = require("../lib/limit.js");
const { send, body } = require("../lib/http.js");

const css = fs.readFileSync(path.join(__dirname, "..", "public", "style.css"), "utf8");

// On Vercel the browser comes from @sparticuz/chromium. Anywhere else, point CHROME_PATH at an installed Chrome or Chromium.
async function launch() {
  const puppeteer = (await import("puppeteer-core")).default;
  if (process.env.CHROME_PATH) return puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ["--no-sandbox"] });
  const chromium = (await import("@sparticuz/chromium")).default;
  return puppeteer.launch({ args: await puppeteer.defaultArgs({ args: chromium.args, headless: "shell" }), executablePath: await chromium.executablePath(), headless: "shell" });
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  let browser;
  try {
    if (!allow(clientIp(req), "pdf", Number(process.env.PDF_LIMIT_PER_HOUR || 30))) return send(res, 429, { error: "Too many PDF downloads in the last hour. Try again later." });
    const run = (await body(req)).run;
    if (!run || typeof run !== "object" || JSON.stringify(run).length > 3e6) return send(res, 400, { error: "No report to print" });
    let doc;
    try { doc = R.render(run); } catch (e) { return send(res, 400, { error: "This report could not be read" }); }
    // The report data comes from the visitor's browser, so the page may load nothing and run nothing: text and inline styles only.
    const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
      "<title>" + R.esc(String((run.synthesis || {}).title || (run.brief || {}).company || "Strategy report")) + "</title><style>" + css + '</style></head><body><main><section class="reportview">' + doc + "</section></main></body></html>";
    try { browser = await launch(); } catch (e) { return send(res, 501, { error: "PDF download is not set up on this server" }); }
    const page = await browser.newPage();
    await page.setOfflineMode(true);
    await page.setContent(html, { waitUntil: "load" });
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="strategy-report.pdf"');
    res.setHeader("Cache-Control", "no-store");
    res.end(Buffer.from(pdf));
  } catch (e) {
    send(res, e.status || 500, { error: e.message || "Server error" });
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
};
