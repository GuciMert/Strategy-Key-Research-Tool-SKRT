/* Strategy Workshop: intake, the research agent loop, review and the final report. */
(function () {
  "use strict";
  const SW = window.SW, R = window.SWReport, FW = SW.FRAMEWORKS, esc = R.esc;
  const $app = document.getElementById("app");

  const MAX_SOURCES = 36;
  // Source mix: Wikipedia is a starting point, not the report. At most 5 of its pages per company (2 when full web search is on),
  // and no more than 3 pages from any other site, so the rest comes from news, company pages, filings and data.
  const MAX_WIKI = 5, PER_SITE = 3;
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  const isWiki = (u) => /(^|\.)wikipedia\.org$/.test(host(u));
  const wikiFull = (run) => run.sources.filter((s) => isWiki(s.url)).length >= (run.provider === "tavily" ? 2 : MAX_WIKI);
  const PER_FRAMEWORK_SOURCES = 16;
  const DEPTH = { quick: "Quick, about 2 minutes", standard: "Standard, about 4 minutes", deep: "Deep, about 7 minutes" };

  // ---------- storage ----------
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };
  const keys = () => store.get("sw:keys", { gemini: "", tavily: "" });
  function saveRun(run) {
    run.updatedAt = new Date().toISOString();
    run.engine = lastEngine || run.engine; // "rules" (no AI key) or "ai"
    if (!store.set("sw:run:" + run.id, run)) {
      // Storage full: drop page text of the oldest runs first, the report itself stays.
      both(run).forEach((r) => r.sources.forEach((s) => { s.text = s.text.slice(0, 1500); }));
      store.set("sw:run:" + run.id, run);
    }
    const list = store.get("sw:runs", []).filter((x) => x.id !== run.id);
    list.unshift({ id: run.id, company: names(run), stage: run.stage, updatedAt: run.updatedAt, frameworks: run.brief.frameworks });
    store.set("sw:runs", list.slice(0, 30));
  }
  const loadRun = (id) => { const r = store.get("sw:run:" + id, null); if (r && r.rival) r.rival.log = r.log; return r; };
  // A comparison is one run with the second company nested in run.rival (its own sources and analyses, the same brief and log).
  const both = (run) => (run.rival ? [run, run.rival] : [run]);
  const names = (run) => both(run).map((r) => r.brief.company).join(" vs ");
  const who = (root, run) => (root.rival ? run.brief.company + ": " : "");

  // ---------- API ----------
  let lastLLM = 0, lastEngine = "";
  async function api(path, payload) {
    const k = keys(), headers = { "Content-Type": "application/json" };
    if (k.gemini) headers["x-gemini-key"] = k.gemini;
    if (k.tavily) headers["x-tavily-key"] = k.tavily;
    // The free Gemini tier allows about 15 requests a minute; space model calls out.
    if (path === "/api/step" && lastEngine !== "rules") {
      const wait = lastLLM + store.get("sw:pace", 4200) - Date.now();
      if (wait > 0) await sleep(wait);
      lastLLM = Date.now();
    }
    const res = await fetch(path, { method: "POST", headers: headers, body: JSON.stringify(payload) });
    let data = {};
    try { data = await res.json(); } catch (e) { /* non-JSON error page */ }
    if (!res.ok) throw new Error(data.error || "Request failed (" + res.status + ")");
    const run = ui.run;
    if (run && data.engine && run.engine && data.engine !== run.engine) run.mixed = true; // the engine changed part way through
    if (data.engine) lastEngine = data.engine;
    // The server says so when a free allowance ran out and it carried on another way.
    if (run && data.notice && !(run.notices || []).includes(data.notice)) { run.notices = (run.notices || []).concat(data.notice); log(run, data.notice, "note"); }
    return data;
  }
  const step = (name, payload) => api("/api/step", Object.assign({ step: name }, payload));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- state ----------
  const ui = { view: "home", run: null, intake: store.get("sw:intake", { company: "", focus: "", purpose: SW.PURPOSES[0], purposeNote: "", frameworks: [], depth: "standard", asOf: today() }) };
  function today() { return new Date().toISOString().slice(0, 10); }

  function go(view, run) {
    ui.view = view;
    if (run !== undefined) ui.run = run;
    render();
    window.scrollTo(0, 0);
  }

  // ---------- home + intake ----------
  function renderHome() {
    const i = ui.intake;
    const chips = Object.values(FW).map((f) => '<label class="chip" title="' + esc(f.about) + '"><input type="checkbox" name="fw" value="' + f.key + '"' + (i.frameworks.includes(f.key) ? " checked" : "") + "><span>" + esc(f.name) + "</span></label>").join("");
    const purposes = SW.PURPOSES.map((p) => '<option' + (p === i.purpose ? " selected" : "") + ">" + esc(p) + "</option>").join("");
    return '<section class="home">' +
      '<div class="intro"><h1>Research any company and get a cited strategy report</h1>' +
      '<p class="lead">Name a company and pick the frameworks you need. A research agent reads public sources, sorts the evidence under each framework, checks its own work and asks for your comments before it finishes. Every claim links to the sentence it came from.</p>' +
      '<p class="modehint">Works without an account or API key, using open data and a rule-based engine. Add a free Gemini key in Settings and an AI model writes the analysis instead.</p>' +
      '<ol class="how"><li><b>Brief</b> Company, scope and what the report is for</li><li><b>Research</b> Wikipedia, Wikidata, filings, statistics and news</li><li><b>Self-review</b> The agent critiques its draft and fills gaps</li><li><b>Your review</b> Add comments, then get the final report and PDF</li></ol></div>' +
      '<form class="intake card" id="intake">' +
      field("Company", '<input name="company" required maxlength="120" placeholder="e.g. Shell, Spotify, Arçelik" value="' + esc(i.company) + '" autocomplete="off">') +
      field("Compare with", '<input name="rival" maxlength="120" placeholder="A second company, e.g. Whirlpool (optional)" value="' + esc(i.rival) + '" autocomplete="off">', "Both companies get the same research and the report puts them side by side. It takes about twice as long.") +
      field("Market or business focus", '<input name="focus" maxlength="300" placeholder="e.g. UK retail fuel stations (optional)" value="' + esc(i.focus) + '">', "Leave empty for the whole company. The agent will ask if it needs a narrower scope.") +
      '<div class="row">' + field("What is the report for?", '<select name="purpose">' + purposes + "</select>") + field("As of", '<input type="date" name="asOf" value="' + esc(i.asOf) + '" max="' + today() + '">') + "</div>" +
      field("Anything specific to answer?", '<textarea name="purposeNote" rows="2" maxlength="500" placeholder="e.g. Is the company well placed for the shift to electric vehicles?">' + esc(i.purposeNote) + "</textarea>") +
      '<div class="field"><span class="label">Frameworks</span><div class="chips">' + chips + '</div><span class="hint">Pick any, or none and the agent will recommend some for your purpose.</span></div>' +
      '<div class="field"><span class="label">Depth</span><div class="seg">' + Object.keys(DEPTH).map((d) => '<label><input type="radio" name="depth" value="' + d + '"' + (i.depth === d ? " checked" : "") + "><span>" + esc(DEPTH[d]) + "</span></label>").join("") + "</div></div>" +
      '<div class="actions"><button class="primary" type="submit">Continue</button></div></form></section>' +
      samplesAndHistory();
  }

  function samplesAndHistory() {
    const runs = store.get("sw:runs", []);
    const samples = ui.samples || [];
    if (!runs.length && !samples.length) return "";
    const row = (r, sample) => '<li><button class="link" data-act="' + (sample ? "open-sample" : "open-run") + '" data-id="' + esc(r.id) + '">' + esc(r.company) + "</button>" +
      '<span class="muted">' + esc(r.frameworks.map((k) => FW[k] ? FW[k].name : k).join(", ")) + "</span>" +
      (sample ? "" : '<span class="muted">' + esc(r.stage === "final" ? "Finished" : r.stage === "review" ? "Waiting for your review" : "Unfinished") + "</span>") + "</li>";
    return '<section class="lists">' +
      (samples.length ? '<div><h2>Example reports</h2><ul class="runlist">' + samples.map((r) => row(r, true)).join("") + "</ul></div>" : "") +
      (runs.length ? '<div><h2>Your reports</h2><ul class="runlist">' + runs.map((r) => row(r, false)).join("") + "</ul><p class=\"hint\">Saved in this browser only.</p></div>" : "") +
      "</section>";
  }

  function field(label, input, hint) {
    return '<label class="field"><span class="label">' + label + "</span>" + input + (hint ? '<span class="hint">' + hint + "</span>" : "") + "</label>";
  }

  function readIntake(form) {
    const d = new FormData(form);
    ui.intake = {
      company: String(d.get("company") || "").trim(), rival: String(d.get("rival") || "").trim(), focus: String(d.get("focus") || "").trim(), purpose: String(d.get("purpose")),
      purposeNote: String(d.get("purposeNote") || "").trim(), asOf: String(d.get("asOf") || today()), depth: String(d.get("depth") || "standard"),
      frameworks: d.getAll("fw").map(String)
    };
    store.set("sw:intake", ui.intake);
    return ui.intake;
  }

  // ---------- clarify ----------
  async function startClarify(intake) {
    const fresh = (company) => ({
      id: "r" + Date.now().toString(36), createdAt: new Date().toISOString(), stage: "clarify",
      brief: Object.assign({}, intake, { company: company, rival: undefined, answers: [], companyLine: "" }),
      sources: [], log: [], queriesDone: [], drafts: {}, final: {}, revised: {}
    });
    const run = fresh(intake.company);
    const second = intake.rival && intake.rival.toLowerCase() !== intake.company.toLowerCase();
    // The second company's sources are numbered from S101 so a citation always points at one source.
    if (second) run.rival = Object.assign(fresh(intake.rival), { tag: "b", idBase: 100, log: run.log });
    go("clarify", run);
    try {
      for (const r of both(run)) {
        const snippets = await addSearch(r, { q: r.brief.company + " company overview business segments", frameworks: [] }, true);
        r.clarify = await step("clarify", { brief: r.brief, snippets: snippets });
      }
      saveRun(run);
    } catch (e) {
      run.error = e.message;
    }
    render();
  }

  function renderClarify() {
    const run = ui.run, c = run.clarify;
    if (run.error && !c) return '<section class="narrow"><p class="error">' + esc(run.error) + '</p><button data-act="home">Back</button></section>';
    if (!c || (run.rival && !run.rival.clarify)) return '<section class="narrow"><p class="eyebrow">Preparing</p><h1>Looking up ' + esc(names(run).replace(" vs ", " and ")) + '</h1><p class="working">Reading a few pages to understand what the ' + (run.rival ? "companies do" : "company does") + "</p></section>";
    const chosen = run.brief.frameworks.length ? run.brief.frameworks : c.recommended.map((r) => r.framework);
    const qs = c.questions.map((q, i) => '<fieldset class="q"><legend>' + esc(q.question) + '</legend><p class="hint">' + esc(q.why) + '</p><div class="chips">' +
      q.options.map((o, j) => '<label class="chip"><input type="radio" name="q' + i + '" value="' + esc(o) + '"' + (j === 0 ? " checked" : "") + "><span>" + esc(o) + "</span></label>").join("") +
      '<label class="chip other"><input type="radio" name="q' + i + '" value="__other"><span>Other</span></label><input class="othertext" name="q' + i + 'o" placeholder="Your answer" maxlength="200"></div></fieldset>').join("");
    const rec = c.recommended.map((r) => '<li><b>' + esc(FW[r.framework].name) + "</b> " + esc(r.reason) + "</li>").join("");
    const rc = run.rival && run.rival.clarify.company;
    const notes = both(run).flatMap((r) => r.lookupNotes || []).concat(run.notices || []);
    const found = both(run).flatMap((r) => r.sources).map((s) => "<li><b>" + esc(R.sourceKind(s)) + "</b> " + esc(s.title.replace(/^[^:]+: /, "")) + "</li>").join("");
    return '<section class="clarify"><div><p class="eyebrow">A few questions before the research</p><h1>' + esc(c.company.name || run.brief.company) + "</h1>" +
      '<p class="lead">' + esc(c.company.oneLine) + "</p>" +
      (rc ? '<p class="lead vs"><b>Compared with ' + esc(rc.name || run.rival.brief.company) + ".</b> " + esc(rc.oneLine) + "</p>" : "") +
      (notes.length ? '<p class="error">' + esc(notes.join(" ")) + "</p>" : "") +
      '<form id="clarify">' + qs +
      '<fieldset class="q"><legend>Frameworks for this report</legend>' + (rec ? '<p class="hint">For “' + esc(run.brief.purpose) + '” the agent suggests:</p><ul class="rec">' + rec + "</ul>" : "") +
      '<div class="chips">' + Object.values(FW).map((f) => '<label class="chip"><input type="checkbox" name="fw" value="' + f.key + '"' + (chosen.includes(f.key) ? " checked" : "") + "><span>" + esc(f.name) + "</span></label>").join("") + "</div></fieldset>" +
      '<div class="actions"><button class="primary" type="submit">Start research</button><button type="button" class="link" data-act="home">Change the brief</button></div></form></div>' +
      '<aside class="card found"><h2>Found so far</h2>' + (found ? '<ul class="foundlist">' + found + "</ul>" : '<p class="muted">Nothing yet. The research will search more widely.</p>') +
      '<p class="hint">The research goes on to the company\'s own website, the pages its Wikipedia article cites, and recent news.</p></aside></section>';
  }

  // ---------- research loop ----------
  function log(run, text, kind) {
    run.log.push({ t: Date.now(), text: text, kind: kind || "" });
    const el = document.getElementById("log");
    if (el) { el.insertAdjacentHTML("beforeend", logLine(run.log[run.log.length - 1])); el.scrollTop = el.scrollHeight; }
    const sc = document.getElementById("srccount");
    const fs = document.getElementById("finalstatus");
    if (fs && kind !== "err") fs.textContent = text;
    if (sc && ui.run) sc.textContent = both(ui.run).reduce((n, r) => n + r.sources.length, 0);
  }
  const logLine = (l) => '<li class="' + l.kind + '">' + esc(l.text) + "</li>";

  // In keyless mode the browser asks GDELT for recent news links (GDELT allows browsers but not cloud servers); the server then reads the articles.
  let lastNews = 0;
  async function newsLinks(run, q) {
    if (Date.now() - Date.parse(run.brief.asOf) > 80 * 864e5) return []; // GDELT search only covers the last three months
    const company = run.brief.company, first = (company.toLowerCase().match(/[a-z]{3,}/) || [company.toLowerCase()])[0];
    const skip = new Set(company.toLowerCase().match(/[a-z]+/g) || []);
    const terms = Array.from(new Set(q.toLowerCase().match(/[a-z]{4,}/g) || [])).filter((w) => !skip.has(w)).slice(0, 4);
    const wait = lastNews + store.get("sw:newsgap", 5200) - Date.now(); // GDELT asks for at most one request every 5 seconds
    if (wait > 0) await sleep(wait);
    lastNews = Date.now();
    try {
      const query = '"' + company.replace(/"/g, "") + '"' + (terms.length > 1 ? " (" + terms.join(" OR ") + ")" : terms.length ? " " + terms[0] : "") + " sourcelang:english";
      const res = await fetch("https://api.gdeltproject.org/api/v2/doc/doc?mode=artlist&format=json&maxrecords=20&sort=HybridRel&query=" + encodeURIComponent(query), { signal: AbortSignal.timeout(12000) });
      const list = (JSON.parse(await res.text()).articles || []).filter((a) => a && a.url && a.title);
      const seen = new Set();
      // Headlines that name the company first, one article per site.
      return list.sort((a, b) => b.title.toLowerCase().includes(first) - a.title.toLowerCase().includes(first)).filter((a) => !seen.has(a.domain) && seen.add(a.domain)).slice(0, 5)
        .map((a) => ({ url: a.url, title: a.title, domain: a.domain, date: /^\d{8}/.test(a.seendate || "") ? a.seendate.slice(0, 4) + "-" + a.seendate.slice(4, 6) + "-" + a.seendate.slice(6, 8) : "" }));
    } catch (e) {
      if (!run.newsDown) log(run, "Recent news could not be searched this time. The report uses the other sources.", "err");
      run.newsDown = true;
      return [];
    }
  }

  // left: how many searches are still to come, so each one gets a fair share of the room that is left.
  async function addSearch(run, query, quiet, left) {
    if (run.sources.length >= MAX_SOURCES) return [];
    const room = Math.max(2, Math.ceil((MAX_SOURCES - run.sources.length) / (left || 1)));
    if (!quiet) log(run, "Searching: " + query.q, "search");
    const profile = !!quiet, company = run.brief.company;
    let articles = !profile && run.provider === "open" ? await newsLinks(run, query.q) : [];
    if (!profile && run.provider === "open" && run.entity) {
      // Add pages the company's Wikipedia article cites, picked by what this search is about.
      const cited = SWOpen.pickLinks(run.entity.links, query.q, company, run.sources.map((s) => s.url).concat(run.linksTried || []), wikiFull(run) ? 4 : 3);
      run.linksTried = (run.linksTried || []).concat(cited);
      articles = cited.map((u) => ({ url: u, title: "", domain: "", date: "" })).concat(articles).slice(0, 6);
    }
    // The server is only needed for what the browser cannot fetch: SEC figures, article text, Tavily.
    const data = profile || articles.length || run.provider !== "open"
      ? await api("/api/search", { query: query.q, topic: query.topic, company: company, profile: profile, articles: articles, noWiki: wikiFull(run) })
      : { results: [] };
    if (data.provider) run.provider = data.provider;
    if (run.provider !== "mock" && (profile || !wikiFull(run))) {
      const open = await SWOpen.openSearch({ query: query.q, company: company, entity: run.entity, profile: profile });
      run.entity = open.entity;
      data.results = open.results.concat(data.results);
      if (profile && open.entity.website) {
        const site = await api("/api/search", { query: query.q, company: company, site: open.entity.website }).catch(() => ({ results: [] }));
        data.results = data.results.concat(site.results);
      }
      data.notes = open.notes;
    }
    const site = run.entity && run.entity.website ? host(run.entity.website) : "";
    (data.notes || []).forEach((n) => log(run, n, "note"));
    if (profile) run.lookupNotes = data.notes || [];
    const fresh = [];
    for (const r of data.results) {
      if (run.sources.length >= MAX_SOURCES || (!profile && fresh.length >= room)) break;
      const h = host(r.url);
      if (isWiki(r.url) ? wikiFull(run) : run.sources.filter((s) => host(s.url) === h).length >= (h === site ? 5 : PER_SITE)) continue;
      // Pages dated after the as-of date are left out, so the report reflects what was known then.
      if (r.date && r.date > run.brief.asOf) continue;
      const existing = run.sources.find((s) => s.url === r.url);
      if (existing) { query.frameworks.forEach((k) => existing.frameworks.includes(k) || existing.frameworks.push(k)); continue; }
      const s = { id: "S" + ((run.idBase || 0) + run.sources.length + 1), title: r.title, url: r.url, date: r.date, text: r.text, frameworks: query.frameworks.slice() };
      run.sources.push(s);
      fresh.push(s);
      renderSourceCard(s);
    }
    if (!quiet) log(run, fresh.length + " new source" + (fresh.length === 1 ? "" : "s"));
    run.queriesDone.push(query.q);
    return data.results;
  }

  function sourcesFor(run, fwKey) {
    const tagged = run.sources.filter((s) => s.frameworks.includes(fwKey));
    const general = run.sources.filter((s) => !s.frameworks.length);
    const rest = run.sources.filter((s) => s.frameworks.length && !s.frameworks.includes(fwKey));
    return tagged.concat(general, rest).slice(0, run.engine === "rules" ? MAX_SOURCES : PER_FRAMEWORK_SOURCES).map((s) => ({ id: s.id, title: s.title, url: s.url, date: s.date, text: s.text }));
  }

  const draftSummary = (run, analyses) => Object.fromEntries(Object.entries(analyses).map(([k, a]) => [k, {
    summary: a.summary, gaps: a.gaps,
    findings: a.findings.map((f) => ({ id: f.id, slot: f.slot, rating: f.rating, headline: f.headline, confidence: f.confidence, support: SW.findingSupport(f, Object.fromEntries(run.sources.map((s) => [s.id, s]))), sources: (f.evidence || []).map((e) => e.source) }))
  }]));

  // Each stage checks what is already done, so "Try again" resumes where it stopped.
  async function research(root) {
    root.error = null;
    try {
      for (const run of both(root)) await researchOne(run, root);
      root.stage = "review";
      log(root, "Draft ready for your review", "done");
      saveRun(root);
      go("review");
    } catch (e) {
      root.error = e.message;
      log(root, e.message, "err");
      saveRun(root);
      render();
    }
  }

  async function researchOne(run, root) {
    const b = run.brief, w = who(root, run);
    if (run !== root) run.engine = root.engine;
    {
      if (!run.plan) {
        setStage(run, "plan");
        log(run, w + "Planning searches for " + b.frameworks.map((k) => FW[k].name).join(", "), "think");
        run.plan = await step("plan", { brief: b });
        saveRun(root);
      }
      setStage(run, "search");
      // Planned searches share the room, with a few places kept for the follow-up searches after the self-review.
      const todo = run.plan.queries.filter((q) => !run.queriesDone.includes(q.q));
      for (let i = 0; i < todo.length; i++) { await addSearch(run, todo[i], false, todo.length - i + 1); saveRun(root); }

      setStage(run, "analyze");
      for (const k of b.frameworks) if (!run.drafts[k]) {
        log(run, w + "Analysing " + FW[k].name + " from " + sourcesFor(run, k).length + " sources", "think");
        run.drafts[k] = await step("analyze", { brief: b, framework: k, sources: sourcesFor(run, k) });
        const st = R.stats(run, { x: run.drafts[k] });
        log(run, w + FW[k].name + ": " + st.total + " findings, " + st.verified + " with a quote found in the source");
        saveRun(root);
      }

      setStage(run, "critique");
      if (!run.critique) {
        log(run, w + "Reviewing the draft for weak evidence and gaps", "think");
        run.critique = await step("critique", { brief: b, drafts: draftSummary(run, run.drafts), sources: run.sources.map((s) => ({ id: s.id, title: s.title, url: s.url, date: s.date, text: "" })) });
        log(run, w + "Review: " + run.critique.verdict + " (" + run.critique.issues.length + " issues)");
        saveRun(root);
      }
      for (const q of run.critique.followUpQueries) if (!run.queriesDone.includes(q.q)) { await addSearch(run, q); saveRun(root); }

      setStage(run, "revise");
      for (const k of b.frameworks) if (!run.revised[k]) {
        const issues = run.critique.issues.filter((i) => i.framework === k);
        if (issues.length) {
          log(run, w + "Revising " + FW[k].name + " (" + issues.length + " issues)", "think");
          run.drafts[k] = await step("revise", { brief: b, framework: k, draft: run.drafts[k], issues: issues, sources: sourcesFor(run, k) });
        }
        run.revised[k] = true;
        saveRun(root);
      }
    }
  }

  async function finalize(run, feedback) {
    run.error = null;
    run.stage = "finalizing";
    run.feedback = feedback || run.feedback || "";
    go("review"); // the draft stays on screen with a progress line until the final report replaces it
    const b = run.brief;
    try {
      for (const r of both(run)) {
        r.final = r.final || {};
        for (const k of b.frameworks) if (!r.final[k]) {
          if (run.feedback) {
            log(run, who(run, r) + "Applying your feedback to " + FW[k].name, "think");
            r.final[k] = await step("revise", { brief: r.brief, framework: k, draft: r.drafts[k], issues: [], feedback: run.feedback, sources: sourcesFor(r, k) });
          } else r.final[k] = r.drafts[k];
          saveRun(run);
        }
      }
      if (!run.synthesis) {
        const B = run.rival;
        log(run, B ? "Comparing the two companies and writing the summary" : "Writing the executive summary and connecting the frameworks", "think");
        const top = (r) => r.sources.slice(0, run.engine === "rules" ? MAX_SOURCES : B ? 6 : 8).map((s) => ({ id: s.id, title: s.title, url: s.url, date: s.date, text: s.text }));
        run.synthesis = await step("synthesize", { brief: b, frameworks: draftSummary(run, run.final), sources: top(run),
          rival: B ? { company: B.brief.company, companyLine: B.brief.companyLine, frameworks: draftSummary(B, B.final), sources: top(B) } : undefined });
      }
      run.stage = "final";
      saveRun(run);
      go("report");
    } catch (e) {
      run.error = e.message;
      log(run, e.message, "err");
      saveRun(run);
      render();
    }
  }

  const STAGES = [["plan", "Plan"], ["search", "Search and read"], ["analyze", "Analyse"], ["critique", "Self-review"], ["revise", "Revise"], ["review", "Your review"], ["finalizing", "Final report"]];
  function setStage(run, s) {
    run.stage = s;
    document.querySelectorAll(".stages li").forEach((li) => {
      const i = STAGES.findIndex((x) => x[0] === li.dataset.s), cur = STAGES.findIndex((x) => x[0] === s);
      li.className = i < cur ? "done" : i === cur ? "now" : "";
    });
  }

  function renderSourceCard(s) {
    const el = document.getElementById("srcs");
    if (el) el.insertAdjacentHTML("afterbegin", srcCard(s));
  }
  const srcCard = (s) => {
    let host = "";
    try { host = new URL(s.url).hostname.replace(/^www\./, ""); } catch (e) { /* keep empty */ }
    return '<li><span class="sid">' + s.id + '</span><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.title) + '</a><span class="muted">' + esc(host) + (s.date ? " · " + esc(s.date) : "") + "</span></li>";
  };

  function renderRun() {
    const run = ui.run, cur = STAGES.findIndex((x) => x[0] === run.stage);
    return '<section class="runview"><div class="runhead"><p class="eyebrow">' + (run.rival ? "Researching and comparing" : "Researching") + "</p><h1>" + esc(names(run).replace(" vs ", " and ")) + "</h1>" +
      '<ol class="stages">' + STAGES.map((s, i) => '<li data-s="' + s[0] + '" class="' + (i < cur ? "done" : i === cur ? "now" : "") + '">' + s[1] + "</li>").join("") + "</ol></div>" +
      '<div class="rungrid"><div class="card"><h2>What the agent is doing</h2><ol id="log" class="log">' + run.log.map(logLine).join("") + "</ol>" +
      (run.error ? '<div class="actions"><button class="primary" data-act="retry">Try again</button><span class="muted">It continues from where it stopped</span></div>' : "") + "</div>" +
      '<div class="card"><h2>Sources read <span id="srccount" class="count">' + both(run).reduce((n, r) => n + r.sources.length, 0) + '</span></h2><ol id="srcs" class="srcs">' + both(run).flatMap((r) => r.sources).reverse().map(srcCard).join("") + "</ol></div></div></section>";
  }

  // ---------- review ----------
  function renderReview() {
    const run = ui.run, c = run.critique || { issues: [], verdict: "" };
    const notes = (k) => {
      const list = both(run).flatMap((r) => ((r.critique || {}).issues || []).filter((i) => i.framework === k).map((i) => ({ problem: who(run, r) + i.problem })));
      return list.length ? '<aside class="critic"><h4>What the self-review flagged and the agent then fixed</h4><ul>' + list.map((i) => "<li>" + esc(i.problem) + "</li>").join("") + "</ul></aside>" : "";
    };
    if (run.stage === "finalizing") {
      const last = run.log.length ? run.log[run.log.length - 1].text : "";
      return '<section class="reviewview"><div class="reviewbar card finalbar"><div><p class="eyebrow">Final report</p><h2>Writing the final report</h2>' +
        (run.error ? '<p class="error">' + esc(run.error) + '</p><div class="actions"><button class="primary" data-act="retry">Try again</button><span class="muted">It continues from where it stopped</span></div>' :
          '<p class="working" id="finalstatus">' + esc(last) + '</p><p class="hint">This takes ' + (run.feedback ? "a minute or two while your comments are applied" : "a few seconds") + ". The draft below is replaced when it is ready.</p>") + "</div></div>" +
        '<div class="dim">' + R.render(run, { draft: true }) + "</div></section>";
    }
    return '<section class="reviewview"><div class="reviewbar card"><div><p class="eyebrow">Your review</p><h2>Read the draft and tell the agent what to change</h2>' +
      '<p class="hint">' + esc(c.verdict) + "</p>" + ((run.notices || []).length ? '<p class="error">' + esc(run.notices.join(" ")) + "</p>" : "") + "</div>" +
      '<textarea id="feedback" rows="4" maxlength="2000" placeholder="e.g. Focus more on the UK market. Buyer power looks too high to me, check fleet customers. Add the 2024 results.">' + esc(run.feedback || "") + "</textarea>" +
      '<div class="actions"><button class="primary" data-act="finalize-feedback">Revise with my feedback</button><button data-act="finalize">Looks good, write the final report</button></div></div>' +
      R.render(run, { draft: true, notes: notes }) + "</section>";
  }

  // ---------- final report ----------
  function renderReport() {
    return '<section class="reportview"><div class="reportbar noprint"><button class="primary" data-act="print">Download PDF</button><button data-act="download">Download data (JSON)</button><button data-act="home">New report</button></div>' +
      R.render(ui.run) + "</section>";
  }

  const fileName = (run) => names(run).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-strategy-report";
  function saveFile(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  // The server prints the report to a PDF file. It only needs what the report shows, not the full text of every source.
  async function downloadPdf(run, btn) {
    const slim = (r) => ({ tag: r.tag, engine: r.engine, mixed: r.mixed, feedback: r.feedback, brief: r.brief, clarify: r.clarify && { company: r.clarify.company }, drafts: {}, final: r.final, synthesis: r.synthesis,
      sources: r.sources.map((s) => ({ id: s.id, title: s.title, url: s.url, date: s.date })), rival: r.rival ? slim(r.rival) : undefined });
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Preparing the PDF";
    try {
      const res = await fetch("/api/pdf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run: slim(run) }) });
      if (!res.ok) throw new Error("no pdf");
      saveFile(await res.blob(), fileName(run) + ".pdf");
    } catch (e) {
      window.print(); // no PDF service here (a local run without Chrome set up): the browser's print dialog can still save one
    }
    btn.disabled = false;
    btn.textContent = label;
  }

  // ---------- settings ----------
  function renderSettings() {
    const k = keys();
    return '<dialog id="settings"><form method="dialog" class="settings"><h2>Optional keys</h2>' +
      "<p>The site works without any key. A free Gemini key lets an AI model write and reason over the evidence. A free Tavily key adds full web search to the open sources. Keys stay in this browser and are sent only with your own requests.</p>" +
      field('Gemini API key <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">get one</a>', '<input name="gemini" value="' + esc(k.gemini) + '" autocomplete="off" spellcheck="false">') +
      field('Tavily API key <a href="https://app.tavily.com" target="_blank" rel="noopener">get one</a>', '<input name="tavily" value="' + esc(k.tavily) + '" autocomplete="off" spellcheck="false">') +
      '<div class="actions"><button class="primary" value="save">Save</button><button value="cancel">Cancel</button></div></form></dialog>';
  }

  // ---------- render + events ----------
  function render() {
    const v = ui.view;
    $app.innerHTML = v === "home" ? renderHome() : v === "clarify" ? renderClarify() : v === "run" ? renderRun() : v === "review" ? renderReview() : renderReport();
    document.title = (ui.run && v !== "home" ? names(ui.run) + " · " : "") + "Strategy Workshop";
  }

  document.addEventListener("submit", (e) => {
    if (e.target.id === "intake") {
      e.preventDefault();
      const i = readIntake(e.target);
      if (i.company.length < 2) return;
      startClarify(i);
    }
    if (e.target.id === "clarify") {
      e.preventDefault();
      const run = ui.run, d = new FormData(e.target);
      run.brief.answers = run.clarify.questions.map((q, i) => {
        const v = String(d.get("q" + i) || "");
        return { question: q.question, answer: v === "__other" ? String(d.get("q" + i + "o") || "").trim() : v };
      });
      const fws = d.getAll("fw").map(String).filter((k) => FW[k]);
      run.brief.frameworks = fws.length ? fws : run.clarify.recommended.map((r) => r.framework);
      run.brief.companyLine = run.clarify.company.oneLine;
      if (!run.brief.frameworks.length) run.brief.frameworks = ["swot"];
      if (run.rival) Object.assign(run.rival.brief, { answers: run.brief.answers, frameworks: run.brief.frameworks, companyLine: run.rival.clarify.company.oneLine });
      run.stage = "plan";
      saveRun(run);
      go("run");
      research(run);
    }
  });

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const run = ui.run;
    switch (b.dataset.act) {
      case "home": go("home", null); break;
      case "settings": {
        document.getElementById("settings-slot").innerHTML = renderSettings();
        const dlg = document.getElementById("settings");
        dlg.addEventListener("close", () => {
          if (dlg.returnValue === "save") {
            const d = new FormData(dlg.querySelector("form"));
            store.set("sw:keys", { gemini: String(d.get("gemini") || "").trim(), tavily: String(d.get("tavily") || "").trim() });
          }
        });
        dlg.showModal();
        break;
      }
      case "retry":
        if (run.stage === "finalizing") finalize(run, run.feedback); else { go("run"); research(run); }
        break;
      case "finalize-feedback": finalize(run, document.getElementById("feedback").value.trim()); break;
      case "finalize": finalize(run, ""); break;
      case "print": downloadPdf(run, b); break;
      case "download": saveFile(new Blob([JSON.stringify(run, null, 2)], { type: "application/json" }), fileName(run) + ".json"); break;
      case "open-run": {
        const r = loadRun(b.dataset.id);
        if (!r) break;
        go(r.stage === "final" ? "report" : r.stage === "review" || r.stage === "finalizing" ? "review" : r.stage === "clarify" ? "clarify" : "run", r);
        if (!["final", "review", "clarify"].includes(r.stage)) r.error = r.error || "This research stopped before it finished.";
        render();
        break;
      }
      case "open-sample":
        fetch("samples/" + encodeURIComponent(b.dataset.id) + ".json").then((r) => r.json()).then((r) => go("report", r));
        break;
    }
  });

  // Uncheck "Other" text when a preset option is picked, and select "Other" when typing.
  document.addEventListener("input", (e) => {
    if (e.target.classList.contains("othertext")) {
      const r = e.target.parentElement.querySelector('input[value="__other"]');
      if (r) r.checked = true;
    }
  });

  fetch("samples/index.json").then((r) => (r.ok ? r.json() : [])).then((list) => { ui.samples = Array.isArray(list) ? list : []; if (ui.view === "home") render(); }).catch(() => {});
  render();
})();
