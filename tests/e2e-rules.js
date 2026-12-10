// Keyless flow in the browser: no AI key, open data hosts replaced by tests/stub-fetch.js. node tests/e2e-rules.js
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const assert = require("node:assert");

const PORT = 3124;
const shots = process.env.SHOTS || "";

(async () => {
  const env = { ...process.env, PORT: String(PORT), MOCK_AI: "", GEMINI_API_KEY: "", TAVILY_API_KEY: "" };
  const srv = spawn(process.execPath, ["-r", path.join(__dirname, "stub-fetch.js"), path.join(__dirname, "..", "scripts", "dev-server.js")], { env: env, stdio: "pipe" });
  await new Promise((r) => srv.stdout.once("data", r));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, n + ".png"), fullPage: n.includes("full") }); };
  try {
    // The browser does the open-data lookups itself; answer them from the same stand-in the unit tests use.
    require("./stub-fetch.js");
    await page.route(/^https:\/\/(www\.wikidata\.org|en\.wikipedia\.org|api\.worldbank\.org)\//, async (r) => r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: await (await fetch(r.request().url())).text() }));
    await page.route("https://api.gdeltproject.org/**", (r) => r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ articles: [{ url: "https://news.example.com/shell-charging", title: "Shell to build charging hubs", seendate: "20261201T101500Z", domain: "news.example.com" }] }) }));
    await page.goto("http://localhost:" + PORT);
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem("sw:newsgap", "0"); });
    await page.reload();
    await page.fill('[name="company"]', "Shell");
    for (const k of ["pestel", "porter", "kpi"]) await page.click('label.chip:has(input[value="' + k + '"]) span');
    await page.click('#intake button[type="submit"]');
    await page.waitForSelector("#clarify");
    const cl = await page.textContent("#clarify");
    assert.match(cl, /Which part of Shell/);
    assert.match(cl, /Petroleum industry/);
    await shot("r1-clarify");
    await page.click('#clarify button[type="submit"]');
    await page.waitForSelector(".reviewview", { timeout: 30000 });
    const draft = await page.textContent(".doc");
    assert.match(draft, /rule-based engine, without an AI model/);
    assert.match(draft, /Dutch court ordered Shell/);
    assert.doesNotMatch(draft, /Quote not found in source/);
    await shot("r2-review-full");
    await page.fill("#feedback", "more on electric vehicle charging");
    await page.click('[data-act="finalize-feedback"]');
    await page.waitForSelector(".reportview", { timeout: 30000 });
    const rep = await page.textContent(".doc");
    assert.match(rep, /What this mode does not do/);
    assert.match(rep, /Company snapshot/);
    assert.match(rep, /World Bank: United Kingdom/);
    assert.match(rep, /news\.example\.com/, "news article found by the browser and read by the server");
    assert.match(rep, /re-ranked the evidence toward the reader's feedback/);
    assert.ok(await page.locator(".kpitable .up, .kpitable .down").count() >= 1, "KPI change computed");
    const wiki = await page.locator('.sources li a.stitle[href*="wikipedia.org"]').count();
    assert.ok(wiki >= 1 && wiki <= 5, "Wikipedia is capped at five sources, got " + wiki);
    await shot("r3-report-full");
    if (shots) { await page.screenshot({ path: path.join(shots, "r3-top.png") }); await page.pdf({ path: path.join(shots, "report.pdf"), format: "A4", printBackground: true }); }
    // Comparison without any key: both companies go through the open sources and the rule engine.
    await page.click('[data-act="home"]');
    await page.fill('[name="company"]', "Shell");
    await page.fill('[name="rival"]', "Shell plc");
    await page.click('#intake button[type="submit"]');
    await page.waitForSelector("#clarify");
    await page.click('#clarify button[type="submit"]');
    await page.waitForSelector(".reviewview", { timeout: 60000 });
    await page.click('[data-act="finalize"]');
    await page.waitForSelector(".reportview", { timeout: 30000 });
    const cmp = await page.textContent(".doc");
    assert.match(cmp, /Shell and Shell plc: side by side/);
    assert.match(cmp, /does not judge which one is better placed/);
    assert.ok(await page.locator(".h2h tbody tr").count() >= 2, "facts both companies have on record are set side by side");
    await shot("r4-compare-full");

    assert.deepStrictEqual(errors, []);
    console.log("Keyless UI test passed.");
  } catch (e) {
    console.error(e);
    console.error(await page.evaluate(() => { const r = JSON.parse(localStorage.getItem("sw:runs") || "[]")[0]; return r ? JSON.stringify(JSON.parse(localStorage.getItem("sw:run:" + r.id)).log.slice(-6)) : ""; }).catch(() => ""));
    process.exitCode = 1;
  } finally {
    await browser.close();
    srv.kill();
  }
})();
