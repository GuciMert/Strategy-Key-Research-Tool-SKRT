// Full flow against the local server in mock mode (no keys): node tests/e2e.js
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const assert = require("node:assert");

const PORT = 3123;
const shots = process.env.SHOTS || "";

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "scripts", "dev-server.js")], { env: { ...process.env, MOCK_AI: "1", PORT: String(PORT), CHROME_PATH: process.env.CHROME_PATH || chromium.executablePath() }, stdio: "pipe" });
  await new Promise((r) => srv.stdout.once("data", r));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const step = (n) => console.log("✓ " + n);
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, n + ".png"), fullPage: n.includes("full") }); };
  try {
    await page.goto("http://localhost:" + PORT);
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem("sw:pace", "0"); });
    await page.reload();
    await shot("1-home");

    await page.fill('[name="company"]', "Shell");
    await page.click('label.chip:has(input[value="porter"]) span');
    await page.click('label.chip:has(input[value="kpi"]) span');
    await page.click('#intake button[type="submit"]');
    await page.waitForSelector("#clarify");
    assert.match(await page.textContent("#clarify"), /Which part of Shell/);
    await shot("2-clarify");
    step("Brief and tailored clarifying questions");

    await page.click('#clarify button[type="submit"]');
    await page.waitForSelector(".reviewview", { timeout: 30000 });
    const log = await page.evaluate(() => JSON.parse(localStorage.getItem("sw:runs"))[0]);
    assert.strictEqual(log.stage, "review");
    const draft = await page.textContent(".doc");
    assert.match(draft, /Porter's Five Forces/);
    assert.match(draft, /KPI Review/);
    assert.match(draft, /Quote found in source/);
    assert.match(draft, /Quote not found in source/);
    assert.match(draft, /What the self-review flagged/);
    assert.ok(await page.locator(".dgm.porter .meter").count() === 5);
    await shot("3-review");
    step("Plan, search, analyse, self-review, follow-up search and revise ran; quotes were checked");

    await page.fill("#feedback", "Focus on UK retail");
    await page.click('[data-act="finalize-feedback"]');
    await page.waitForSelector(".reportview", { timeout: 30000 });
    const rep = await page.textContent(".doc");
    assert.match(rep, /Executive summary/);
    assert.match(rep, /Reader feedback applied: Focus on UK retail/);
    assert.match(rep, /Company snapshot/);
    assert.match(rep, /Sources/);
    assert.ok(await page.locator(".doc .cite").count() > 3);
    await page.click(".dgm.porter .ditem >> nth=0");
    assert.match(page.url(), /#f-porter-f1$/);
    await shot("4-report");
    await shot("5-report-full");
    step("Reader feedback applied, final report with summary, snapshot, diagrams and citations");

    const [pdf] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click('[data-act="print"]')]);
    assert.match(pdf.suggestedFilename(), /^shell-strategy-report\.pdf$/);
    const bytes = require("fs").readFileSync(await pdf.path());
    assert.strictEqual(bytes.subarray(0, 5).toString(), "%PDF-");
    assert.ok(bytes.length > 20000, "a real document, not an empty page");
    if (shots) require("fs").copyFileSync(await pdf.path(), path.join(shots, "download.pdf"));
    step("Download PDF gives a PDF file, with no print dialog");

    const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="download"]')]);
    assert.match(dl.suggestedFilename(), /^shell-strategy-report\.json$/);
    await page.click('[data-act="home"]');
    assert.match(await page.textContent(".runlist"), /Shell/);
    await page.click('[data-act="open-run"]');
    await page.waitForSelector(".reportview");
    step("Report saved in the browser and reopened; JSON download works");

    await page.click('[data-act="home"]');
    await page.fill('[name="company"]', "Shell");
    await page.fill('[name="rival"]', "BP");
    await page.click('label.chip:has(input[value="bcg"]) span');
    await page.click('#intake button[type="submit"]');
    await page.waitForSelector("#clarify");
    assert.match(await page.textContent(".clarify"), /Compared with BP/);
    await page.click('#clarify button[type="submit"]');
    await page.waitForSelector(".reviewview", { timeout: 30000 });
    await page.click('[data-act="finalize"]');
    await page.waitForSelector(".reportview", { timeout: 30000 });
    const cmp = await page.textContent(".doc");
    assert.match(cmp, /Head to head/);
    assert.match(cmp, /Sample point for BP/);
    assert.ok(await page.locator("#fw-porter .versus tbody tr").count() === 5, "one row per force, a column per company");
    assert.ok(await page.locator("#fw-bcg .bcgc circle.s1").count() >= 1, "both companies on one BCG chart");
    assert.ok(await page.locator("#src-S101").count() === 1, "the second company's sources have their own numbers");
    await page.click("#fw-porter .versus td.c1 .ditem >> nth=0");
    assert.match(page.url(), /#f-b-porter-f1$/);
    await shot("6-compare-full");
    step("Two companies researched with one brief and set side by side");

    assert.deepStrictEqual(errors, []);
    console.log("All UI tests passed.");
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    srv.kill();
  }
})();
