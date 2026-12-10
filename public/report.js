/* Report rendering: framework diagrams, findings with their evidence, and the full document. */
(function () {
  "use strict";
  const SW = window.SW;
  const FW = SW.FRAMEWORKS;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  // Escape, then turn [S3] or [S3, S5] into citation links that open the source.
  function cited(text, run) {
    return esc(text).replace(/\[((?:S\d+(?:,\s*)?)+)\]/g, (m, ids) => ids.split(/,\s*/).map((id) => sourceById(run, id) ? cite(id) : "").join(""));
  }
  const cite = (id) => '<a class="cite" href="#src-' + id + '" title="Source ' + id + '">' + id.slice(1) + "</a>";
  const sourceById = (run, id) => run.sources.find((s) => s.id === id);
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/[\s,;:]*\S*$/, "") + " …" : s); // cut between words, never inside one
  const sourcesMap = (run) => Object.fromEntries(run.sources.map((s) => [s.id, s]));
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const SUPPORT = {
    verified: ["Quote found in source", "ok"],
    unverified: ["Quote not found in source", "warn"],
    unsupported: ["No source, treat as hypothesis", "hyp"]
  };
  const ratingClass = (r) => "r-" + slug(r || "none");

  // ---------- diagrams ----------
  function item(fwKey, f, run) {
    const sup = SW.findingSupport(f, sourcesMap(run));
    return '<a class="ditem ' + ratingClass(f.rating) + " s-" + sup + '" href="#f-' + fwKey + "-" + esc(f.id) + '">' +
      (f.rating ? '<span class="dr">' + esc(f.rating) + "</span>" : "") + esc(clip(f.headline, 110)) + "</a>";
  }

  function box(fwKey, slot, findings, run, after) {
    const list = findings.filter((f) => f.slot === slot.key);
    return '<div class="dbox d-' + slot.key + '"><div class="dtitle">' + esc(slot.title) + "</div>" + (after || "") +
      (list.length ? list.map((f) => item(fwKey, f, run)).join("") : '<span class="dempty">No evidence found</span>') + "</div>";
  }

  // Porter's overall force strength: the strongest rating among the slot's findings.
  function forceLevel(list) {
    const order = ["Low", "Medium", "High"];
    return list.reduce((m, f) => Math.max(m, order.indexOf(f.rating)), -1);
  }

  function diagram(fwKey, a, run) {
    const fw = FW[fwKey], fs = a.findings;
    const boxes = () => fw.slots.map((s) => box(fwKey, s, fs, run)).join("");
    if (fw.layout === "porter") {
      return '<div class="dgm porter">' + fw.slots.map((s) => {
        const lvl = forceLevel(fs.filter((f) => f.slot === s.key));
        const meter = '<div class="meter" title="' + (lvl < 0 ? "Not rated" : ["Low", "Medium", "High"][lvl] + " force") + '">' + [0, 1, 2].map((i) => '<i class="' + (i <= lvl ? "on l" + lvl : "") + '"></i>').join("") + "</div>";
        return box(fwKey, s, fs, run, meter);
      }).join("") + "</div>";
    }
    if (fw.layout === "swot" || fw.layout === "ansoff" || fw.layout === "bcg") {
      const axes = {
        ansoff: ['<span class="ax top">Existing products</span><span class="ax top r">New products</span>', '<span class="ax side">Existing markets</span><span class="ax side b">New markets</span>'],
        bcg: ['<span class="ax top">High relative share</span><span class="ax top r">Low relative share</span>', '<span class="ax side">High growth</span><span class="ax side b">Low growth</span>'],
        swot: ['<span class="ax top">Helpful</span><span class="ax top r">Harmful</span>', '<span class="ax side">Internal</span><span class="ax side b">External</span>']
      }[fw.layout];
      // BCG reads top-left Stars, top-right Question marks; slots are ordered to match.
      return '<div class="dgm quad ' + fw.layout + '">' + axes.join("") + '<div class="qgrid">' + boxes() + "</div></div>";
    }
    if (fw.layout === "bmc") return '<div class="dgm bmc">' + boxes() + "</div>";
    if (fw.layout === "kpi") return kpiTable(fwKey, a, run);
    return '<div class="dgm ' + fw.layout + '">' + boxes() + "</div>";
  }

  const num = (v) => { const n = Number(String(v || "").replace(/[^\d.-]/g, "")); return String(v || "").match(/\d/) && Number.isFinite(n) ? n : null; };

  function kpiTable(fwKey, a, run) {
    const rows = a.findings.map((f) => {
      const m = f.metric || {};
      const v = num(m.value), p = num(m.previous);
      const ch = v !== null && p !== null && p !== 0 ? ((v - p) / Math.abs(p)) * 100 : null;
      return "<tr><td><a href=\"#f-" + fwKey + "-" + esc(f.id) + '">' + esc(clip(f.headline, 90)) + '</a></td><td class="n">' + esc([m.value, m.unit].filter(Boolean).join(" ") || "–") + "</td><td>" + esc(m.period || "–") +
        '</td><td class="n">' + (ch === null ? "–" : '<span class="' + (ch >= 0 ? "up" : "down") + '">' + (ch >= 0 ? "+" : "") + ch.toFixed(1) + "%</span>") + '</td><td class="n">' + esc(m.target || "–") + "</td><td>" +
        (f.rating ? '<span class="badge ' + ratingClass(f.rating) + '">' + esc(f.rating) + "</span>" : "") + "</td></tr>";
    }).join("");
    return '<table class="kpitable"><thead><tr><th>Indicator</th><th class="n">Latest</th><th>Period</th><th class="n">vs previous</th><th class="n">Target</th><th>Status</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6" class="dempty">No reported KPIs found</td></tr>') + "</tbody></table>";
  }

  // ---------- findings ----------
  function findingCard(fwKey, f, run) {
    const fw = FW[fwKey];
    const sup = SW.findingSupport(f, sourcesMap(run));
    const slot = fw.slots.find((s) => s.key === f.slot);
    const ev = (f.evidence || []).map((e) => {
      const s = sourceById(run, e.source);
      if (!s) return "";
      // When the headline already is the quote (rule-based mode), printing it twice only adds noise.
      const same = SW.norm(e.quote) === SW.norm(f.headline);
      return '<figure class="ev ' + e.check + '">' + (same ? "" : "<blockquote>" + esc(e.quote) + "</blockquote>") + "<figcaption>" + cite(s.id) + " " +
        '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(clip(s.title, 90)) + "</a>" + (s.date ? " · " + esc(s.date) : "") +
        (e.check === "missing" ? ' <span class="badge warn">Not found in source text</span>' : e.check === "close" ? ' <span class="badge">Close match</span>' : "") + "</figcaption></figure>";
    }).join("");
    return '<article class="finding" id="f-' + fwKey + "-" + esc(f.id) + '">' +
      '<div class="fmeta"><span>' + esc(slot ? slot.title : f.slot) + "</span>" + (f.rating ? '<span class="badge ' + ratingClass(f.rating) + '">' + esc(f.rating) + "</span>" : "") +
      '<span class="badge ' + SUPPORT[sup][1] + '">' + SUPPORT[sup][0] + '</span><span class="conf">Confidence: ' + esc(f.confidence) + "</span></div>" +
      "<h4>" + esc(f.headline) + "</h4>" +
      (f.metric && f.metric.value ? '<p class="metric">' + esc([f.metric.value, f.metric.unit].join(" ")) + (f.metric.period ? " · " + esc(f.metric.period) : "") + (f.metric.target ? " · target " + esc(f.metric.target) : "") + "</p>" : "") +
      "<p>" + cited(f.explanation, run) + "</p>" + ev +
      (f.openQuestion ? '<p class="oq"><span>Open question</span> ' + esc(f.openQuestion) + "</p>" : "") + "</article>";
  }

  // ---------- charts ----------
  // Horizontal bars, one measure, one colour. rows: {label, v, text, tip}
  function hbars(title, note, rows) {
    const max = Math.max(1, ...rows.map((r) => r.v));
    return '<figure class="chart"><figcaption><b>' + esc(title) + "</b>" + (note ? "<span>" + esc(note) + "</span>" : "") + '</figcaption><div class="bars">' +
      rows.map((r) => '<div class="brow" title="' + esc(r.tip || r.label + ": " + r.text) + '"><span class="bl">' + esc(r.label) + '</span><span class="bt"><i style="width:' + (r.v / max * 100).toFixed(1) + '%"></i></span><span class="bv">' + esc(r.text) + "</span></div>").join("") +
      "</div></figure>";
  }
  const sourceKind = (s) => /^Wikipedia:/.test(s.title) ? "Wikipedia" : /^(Wikidata|World Bank|SEC EDGAR):/.test(s.title) ? "Public data" : / official site: /.test(s.title) ? "Company website" : "News and other web pages";
  function evidenceCharts(run, analyses, fws) {
    const kinds = {};
    run.sources.forEach((s) => { kinds[sourceKind(s)] = (kinds[sourceKind(s)] || 0) + 1; });
    const src = Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ label: k, v: n, text: String(n) }));
    const per = fws.map((k) => ({ label: FW[k].name, v: analyses[k].findings.length, text: String(analyses[k].findings.length) }));
    return '<div class="charts two">' + hbars("Sources read, by kind", run.sources.length + " in total", src) + (per.length > 1 ? hbars("Findings per framework", "", per) : "") + "</div>";
  }
  // Framework-specific chart: what the numbers in this section look like at a glance.
  function frameworkChart(fwKey, a) {
    const fw = FW[fwKey];
    if (!a.findings.length) return "";
    if (fw.layout === "kpi") {
      const rows = a.findings.map((f) => ({ f: f, v: num((f.metric || {}).value), p: num((f.metric || {}).previous) })).filter((r) => r.v !== null && r.p !== null && r.v >= 0 && r.p >= 0);
      if (!rows.length) return "";
      return '<figure class="chart"><figcaption><b>Latest year against the year before</b><span>Each indicator is drawn on its own scale</span></figcaption><div class="bars pair">' + rows.map((r) => {
        const m = r.f.metric, max = Math.max(r.v, r.p) || 1, ch = r.p ? (r.v - r.p) / r.p * 100 : 0;
        const bar = (val, cls, yr) => '<span class="bt"><i class="' + cls + '" style="width:' + (val / max * 100).toFixed(1) + '%"></i></span><span class="bv">' + esc(String(val) + " " + (m.unit || "")).trim() + (yr ? " · " + esc(yr) : "") + "</span>";
        return '<div class="brow" title="' + esc(r.f.headline) + '"><span class="bl">' + esc(r.f.headline.split(":")[0]) + "<small>" + (ch >= 0 ? "+" : "") + ch.toFixed(1) + '%</small></span><span class="bpair">' + bar(r.v, "", m.period) + bar(r.p, "prev", String(Number(m.period) - 1 || "before")) + "</span></div>";
      }).join("") + "</div></figure>";
    }
    if (fwKey === "pestel") {
      const rows = fw.slots.map((s) => { const fs = a.findings.filter((f) => f.slot === s.key); return { s: s, t: fs.filter((f) => f.rating === "Threat").length, o: fs.filter((f) => f.rating === "Opportunity").length, m: fs.filter((f) => f.rating === "Mixed").length }; });
      const max = Math.max(1, ...rows.map((r) => Math.max(r.t, r.o)));
      return '<figure class="chart"><figcaption><b>Threats and opportunities by factor</b><span>Number of findings' + (rows.some((r) => r.m) ? "; mixed ones are counted at the right" : "") + '</span></figcaption><div class="bars div"><div class="brow head"><span class="bl"></span><span class="bt l">Threats</span><span class="bt">Opportunities</span><span class="bv"></span></div>' +
        rows.map((r) => '<div class="brow" title="' + esc(r.s.title + ": " + r.t + " threat, " + r.o + " opportunity, " + r.m + " mixed") + '"><span class="bl">' + esc(r.s.title) + '</span><span class="bt l"><em>' + (r.t || "") + "</em>" + (r.t ? '<i class="neg" style="width:' + (r.t / max * 80) + '%"></i>' : "") + '</span><span class="bt">' + (r.o ? '<i style="width:' + (r.o / max * 80) + '%"></i>' : "") + "<em>"  + (r.o || "") + '</em></span><span class="bv">' + (r.m ? r.m + " mixed" : "") + "</span></div>").join("") + "</div></figure>";
    }
    const rows = fw.slots.map((s) => { const n = a.findings.filter((f) => f.slot === s.key).length; return { label: s.title, v: n, text: n ? String(n) : "none" }; });
    // A chart of equal bars says nothing, so it is left out.
    return fw.slots.length > 3 && fw.layout !== "porter" && new Set(rows.map((r) => r.v)).size > 1 ? hbars("Evidence by heading", "Number of findings; thin headings need more research", rows) : "";
  }

  function frameworkSection(fwKey, a, run, notes) {
    const fw = FW[fwKey];
    if (!a) return "";
    const order = fw.slots.map((s) => s.key);
    const fs = a.findings.slice().sort((x, y) => order.indexOf(x.slot) - order.indexOf(y.slot));
    return '<section class="fw" id="fw-' + fwKey + '"><h2>' + esc(fw.name) + '</h2><p class="about">' + esc(fw.about) + "</p>" +
      (a.summary ? '<p class="fsum">' + cited(a.summary, run) + "</p>" : "") +
      diagram(fwKey, a, run) + frameworkChart(fwKey, a) + (notes || "") +
      '<div class="findings">' + fs.map((f) => findingCard(fwKey, f, run)).join("") + "</div>" +
      (a.gaps && a.gaps.length ? '<div class="gaps"><h4>What the sources did not answer</h4><ul>' + a.gaps.map((g) => "<li>" + esc(g) + "</li>").join("") + "</ul></div>" : "") +
      "</section>";
  }

  function stats(run, analyses) {
    let total = 0, verified = 0, unsupported = 0;
    const map = sourcesMap(run);
    Object.values(analyses).forEach((a) => a && a.findings.forEach((f) => {
      total++;
      const s = SW.findingSupport(f, map);
      if (s === "verified") verified++;
      if (s === "unsupported") unsupported++;
    }));
    return { total, verified, unsupported, unverified: total - verified - unsupported };
  }

  // The whole document. draft: before the reader's review (no front matter yet).
  function render(run, opts) {
    const draft = opts && opts.draft;
    const analyses = draft ? run.drafts : run.final;
    const syn = !draft && run.synthesis;
    const b = run.brief, fws = b.frameworks.filter((k) => analyses[k]);
    const st = stats(run, analyses);
    const rules = run.engine === "rules";
    const c = run.clarify && run.clarify.company;
    // The table gives every printed page a top and bottom margin (its header and footer rows repeat), since the page margin itself is zero.
    let h = '<table class="page"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td><article class="doc">';
    h += '<header class="cover"><p class="kicker">' + esc(draft ? "Draft for your review" : "Strategy report") + " · " + esc(b.purpose) + "</p><h1>" + esc((syn && syn.title) || b.company + ": strategy analysis") + "</h1>" +
      '<p class="sub">' + esc((c && c.oneLine) || "") + "</p>" +
      '<dl class="meta"><div><dt>Company</dt><dd>' + esc(b.company) + "</dd></div><div><dt>Scope</dt><dd>" + esc(b.focus || (b.answers || []).map((x) => x.answer).filter((x) => x && !/^(Balanced|All business segments equally)$/.test(x)).join(" · ") || "Whole company") + "</dd></div><div><dt>As of</dt><dd>" + esc(b.asOf) + "</dd></div><div><dt>Frameworks</dt><dd>" + fws.map((k) => esc(FW[k].name)).join(", ") + "</dd></div></dl>" +
      '<p class="method">' + (rules ? "Assembled by a rule-based engine, without an AI model, from " : "Researched and written by an AI agent from ") + run.sources.length + (rules ? " public sources. Findings are sentences taken from the sources, not conclusions. " : " web sources. ") + st.verified + " of " + st.total + " findings have a quote that was found word for word in its source. Check the citations before relying on a claim.</p></header>";

    if (syn) {
      h += '<section class="front"><h2>Executive summary</h2>' + syn.executiveSummary.map((p) => "<p>" + cited(p, run) + "</p>").join("");
      if (syn.keyTakeaways.length) h += "<h3>Key takeaways</h3><ol class=\"takeaways\">" + syn.keyTakeaways.map((t) => "<li>" + cited(t, run) + "</li>").join("") + "</ol>";
      if (syn.snapshot.length) {
        h += '<h3>Company snapshot</h3><table class="snapshot"><tbody>' + syn.snapshot.map((x) => "<tr><th>" + esc(x.label) + "</th><td>" + esc(x.value) + " " + (x.source ? cite(x.source) : "") +
          (x.check === "missing" ? ' <span class="badge warn">Not found in source text</span>' : "") + "</td></tr>").join("") + "</tbody></table>";
      }
      h += "</section>";
    }
    if (run.sources.length) h += '<section class="front evidence"><h2>Evidence base</h2>' + evidenceCharts(run, analyses, fws) + "</section>";
    h += '<nav class="toc"><span>Frameworks</span>' + fws.map((k) => '<a href="#fw-' + k + '">' + esc(FW[k].name) + "</a>").join("") + "</nav>";
    h += fws.map((k) => frameworkSection(k, analyses[k], run, opts && opts.notes ? opts.notes(k) : "")).join("");

    if (syn) {
      if (syn.implications.length) h += '<section class="front"><h2>How the findings connect</h2>' + syn.implications.map((x) => "<h3>" + esc(x.title) + "</h3><p>" + cited(x.text, run) + "</p>").join("") + "</section>";
      const block = (title, items) => (items.length ? "<div><h2>" + title + "</h2><ul>" + items.map((x) => "<li>" + cited(x, run) + "</li>").join("") + "</ul></div>" : "");
      if (syn.risks.length || syn.openQuestions.length) h += '<section class="front two">' + block("Risks to watch", syn.risks) + block("Open questions", syn.openQuestions) + "</section>";
    }
    const counts = "<li>" + st.verified + " findings with a quote found in the source</li><li>" + st.unverified + " findings whose quote could not be found in the source text</li><li>" + st.unsupported + " findings with no source, treated as hypotheses</li>" +
      "<li>Sources published after " + esc(b.asOf) + " were not meant to be used. Web pages can change after they were read.</li>";
    h += '<section class="front method-sec"><h2>Method and limits</h2>' + (rules ?
      "<p>This report was produced without an AI model. A rule-based engine looked the company up in open sources (Wikipedia, Wikidata, the World Bank, SEC filings data and recent news indexed by GDELT), split the text into sentences, scored each sentence against a keyword list for every framework heading, ranked them, removed near-duplicates, reviewed its own gaps, searched again" +
      (run.feedback ? ", then re-ranked the evidence toward the reader's feedback" : "") + ".</p><p><b>What this mode does not do</b></p><ul>" +
      "<li>It does not interpret or conclude. Each finding is a sentence from a source, filed under the heading its words match. A sentence can be filed under the wrong heading.</li>" +
      "<li>Ratings (opportunity or threat, force strength, impact) come from cue words in the sentence. Treat them as a first sort, not a judgement.</li>" +
      "<li>It does not connect findings across frameworks or say what they mean for your purpose. That takes reasoning.</li>" +
      "<li>The BCG matrix is not attempted. STP and the marketing mix are thin when little has been written about a company's customers.</li>" +
      "<li>News covers roughly the last three months. Wikipedia and Wikidata are edited by volunteers and can be out of date. Small or private companies often return little.</li>" +
      "</ul><p>With a Gemini key in Settings, an AI model writes the analysis from the same sources.</p><ul>" + counts + "</ul>" :
      "<p>The agent planned web searches for each framework, read the pages it found, wrote a first analysis, reviewed its own draft for unsupported claims and gaps, ran follow-up searches and revised" +
      (run.feedback ? ", then applied the reader's feedback" : "") + ". Every quote was checked against the text of its source by the software, not by the AI.</p><ul>" + counts + "</ul>") + "</section>";
    h += '<section class="front sources"><h2>Sources</h2><ol>' + run.sources.map((s) => '<li id="src-' + s.id + '"><span class="sid">' + s.id + "</span> " + esc(s.title) + (s.date ? " (" + esc(s.date) + ")" : "") + '<br><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.url) + "</a></li>").join("") + "</ol></section>";
    return h + "</article></td></tr></tbody></table>";
  }

  window.SWReport = { render, diagram, esc, stats, sourceKind };
})();
