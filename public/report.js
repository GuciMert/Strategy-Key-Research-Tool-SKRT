/* Report rendering: framework diagrams, findings with their evidence, and the full document. */
(function (root) {
  "use strict";
  // Runs in the browser and on the server, where the same code renders the report for the PDF download.
  const SW = root.SW || require("./shared.js");
  const FW = SW.FRAMEWORKS;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  // Escape, then turn [S3] or [S3, S5] into citation links that open the source.
  function cited(text, run) {
    return esc(text).replace(/\[((?:S\d+(?:,\s*)?)+)\]/g, (m, ids) => ids.split(/,\s*/).map((id) => { const s = sourceById(run, id); return s ? cite(id, s.title) : ""; }).join(""));
  }
  // A citation jumps to its entry in the source list, where the title opens the page itself.
  const cite = (id, title) => '<a class="cite" href="#src-' + id + '" title="' + esc("Source " + id.slice(1) + (title ? ": " + title : "")) + '">' + id.slice(1) + "</a>";
  const allSources = (run) => run.sources.concat(run.rival ? run.rival.sources : []);
  const sourceById = (run, id) => allSources(run).find((s) => s.id === id);
  const fid = (run, fwKey, f) => "f-" + (run.tag ? slug(run.tag) + "-" : "") + fwKey + "-" + esc(f.id);
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/[\s,;:]*\S*$/, "") + " …" : s); // cut between words, never inside one
  const sourcesMap = (run) => Object.fromEntries(run.sources.map((s) => [s.id, s]));
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const SUPPORT = {
    verified: ["Quote found in source", "ok", "check"],
    unverified: ["Quote not found in source", "warn", "ask"],
    unsupported: ["No source, treat as hypothesis", "hyp", "wave"]
  };
  // Pen marks, the way an analyst annotates a printed report. Drawn slightly off true so they do not read as icons.
  const MARKS = {
    bang: "M8.3 2.4c-.3 2.6-.5 5-.4 7.5M7.9 13.1v.2",
    plus: "M8.2 3c-.3 3.3-.2 6.6 0 10M3 8.3c3.3-.4 6.6-.4 10-.1",
    pm: "M8.1 2.4c-.2 2.3-.1 4.6 0 7M4 6.1c2.7-.3 5.3-.3 8 0M4 13.1c2.7-.3 5.3-.3 8-.1",
    up: "M8.1 13.5c-.3-3.6-.2-7.2 0-10.6M4.2 6.7c1.4-1.2 2.7-2.5 3.9-3.9 1.1 1.4 2.4 2.7 3.8 3.8",
    check: "M3 8.7c1.3 1.2 2.4 2.5 3.3 3.9 1.8-3.4 4-6.3 6.8-8.9",
    ask: "M5.2 5.5c.2-3.7 5.9-3.6 5.6-.2-.2 2.3-2.9 2.3-2.9 4.7M7.9 13.1v.2",
    wave: "M2.8 9c1.6-2.7 3.4-2.7 5.1 0s3.5 2.6 5.2-.1"
  };
  // Rating word to mark: the shape says the level, the colour (from ratingClass) says good or bad.
  const RMARK = { Threat: "bang", Opportunity: "plus", Mixed: "pm", High: "up", Strong: "up", Ahead: "up", Medium: "up flat", Some: "up flat", "On track": "up flat", Low: "up down", Little: "up down", Behind: "up down" };
  // The word stays in the page for screen readers, search and copy; only the eye gets the mark.
  const mark = (name, label, cls, show) => '<span class="mk ' + name.replace(/^\S+/, "") + " " + (cls || "") + '" title="' + esc(label) + '"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="' + MARKS[name.split(" ")[0]] + '"/></svg>' +
    (show ? esc(show) : '<span class="sr">' + esc(label) + "</span>") + "</span>";
  const rmark = (fw, r, word) => (RMARK[r] ? mark(RMARK[r], (fw.rating ? fw.rating.label + ": " : "") + r, ratingClass(r), word && r) : '<span class="badge">' + esc(r) + "</span>");
  const conf = (c) => { const n = { high: 3, medium: 2, low: 1 }[c] || 0; return '<span class="conf" title="Confidence: ' + esc(c) + '">' + [1, 2, 3].map((i) => "<i" + (i <= n ? ' class="on"' : "") + "></i>").join("") + '<span class="sr">Confidence: ' + esc(c) + "</span></span>"; };
  const ratingClass = (r) => "r-" + slug(r || "none");

  // ---------- diagrams ----------
  function item(fwKey, f, run) {
    const sup = SW.findingSupport(f, sourcesMap(run));
    const m = f.metric && f.metric.value ? [f.metric.value, f.metric.unit].filter(Boolean).join(" ") + (f.metric.period ? " · " + f.metric.period : "") : "";
    return '<a class="ditem ' + ratingClass(f.rating) + " s-" + sup + '" href="#' + fid(run, fwKey, f) + '">' +
      (f.rating || m ? '<span class="dr">' + esc([m, f.rating].filter(Boolean).join(" · ")) + "</span>" : "") + esc(clip(f.headline, 110)) + "</a>";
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

  const meter = (lvl) => '<div class="meter">' + [0, 1, 2].map((i) => '<i class="' + (i <= lvl ? "on l" + lvl : "") + '"></i>').join("") + "<b>" + (lvl < 0 ? "Not rated" : ["Low", "Medium", "High"][lvl]) + "</b></div>";

  // BCG growth-share matrix as a bubble chart. One bubble per business unit, placed in its quadrant.
  // sets: [{run, a}] so a comparison can draw both companies on one matrix.
  function unitName(f) {
    return clip((f.unit && f.unit.name) || f.headline.split(/\s+(?:is|are|was|were|occup|operat|sit|hold|fall|act|remain|generat|belong|qualif|form|lead)/i)[0], 26);
  }
  function bcgChart(fwKey, sets) {
    const quad = { stars: [0, 0], question_marks: [1, 0], cash_cows: [0, 1], dogs: [1, 1] };
    const two = sets.length > 1;
    const units = sets.flatMap((st, si) => st.a.findings.filter((f) => quad[f.slot]).map((f) => ({ f: f, run: st.run, si: si, size: num(f.unit && f.unit.size) })));
    const grid = (n) => { const cols = Math.min(3, Math.ceil(Math.sqrt(n))) || 1; return [cols, Math.ceil(n / cols) || 1]; };
    // The chart grows with the fullest quadrant so labels never run into the bubbles below them.
    const maxRows = Math.max(...Object.keys(quad).map((k) => grid(units.filter((u) => u.f.slot === k).length)[1]));
    const W = 720, L = 56, T = 16, PW = W - L - 16, PH = 2 * (48 + Math.max(maxRows * 96, 124)), H = T + PH + 56;
    const sized = units.filter((u) => u.size > 0).length >= 2, maxSize = Math.max(1, ...units.map((u) => u.size || 0));
    let g = "";
    for (const k of Object.keys(quad)) {
      const [qx, qy] = quad[k], list = units.filter((u) => u.f.slot === k);
      const x0 = L + qx * PW / 2, y0 = T + qy * PH / 2;
      const title = FW[fwKey].slots.find((s) => s.key === k);
      g += '<text class="bq" x="' + (x0 + 12) + '" y="' + (y0 + 22) + '">' + esc(title.title) + '</text><text class="bqh" x="' + (x0 + 12) + '" y="' + (y0 + 38) + '">' + esc(title.hint) + "</text>";
      const [cols, rows] = grid(list.length);
      list.forEach((u, i) => {
        const cw = PW / 2 / cols, ch = (PH / 2 - 48) / rows;
        const cx = x0 + cw * (i % cols + .5), cy = y0 + 48 + ch * (Math.floor(i / cols) + .5) - 16;
        const r = Math.min(sized && u.size ? 10 + 18 * Math.sqrt(u.size / maxSize) : 18, 28);
        const ok = SW.findingSupport(u.f, sourcesMap(u.run)) === "verified";
        const nums = [u.f.unit && u.f.unit.growth ? "growth " + u.f.unit.growth : "", u.f.unit && u.f.unit.share ? "share " + u.f.unit.share : ""].filter(Boolean).join(" · ");
        g += '<a href="#' + fid(u.run, fwKey, u.f) + '"><title>' + esc((two ? u.run.brief.company + ": " : "") + u.f.headline) + '</title><circle class="bb s' + u.si + (ok ? "" : " weak") + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + Math.max(8, r).toFixed(1) + '"/>' +
          '<text class="bl" x="' + cx.toFixed(1) + '" y="' + (cy + Math.max(8, r) + 14).toFixed(1) + '">' + esc(unitName(u.f)) + "</text>" + (nums ? '<text class="bn" x="' + cx.toFixed(1) + '" y="' + (cy + Math.max(8, r) + 27).toFixed(1) + '">' + esc(clip(nums, 34)) + "</text>" : "") + "</a>";
      });
      if (!list.length) g += '<text class="bqh" x="' + (x0 + PW / 4) + '" y="' + (y0 + PH / 4 + 16) + '" text-anchor="middle">No unit placed here</text>';
    }
    const legend = (two ? sets.map((st, i) => '<span><i class="s' + i + '"></i>' + esc(st.run.brief.company) + "</span>").join("") : "") +
      (units.some((u) => SW.findingSupport(u.f, sourcesMap(u.run)) !== "verified") ? '<span><i class="weak"></i>Quote not confirmed in the source</span>' : "");
    return '<figure class="chart bcgc"><figcaption><b>Growth-share matrix</b><span>One bubble per business unit. ' + (sized ? "Bubble area follows the unit's share of revenue. " : "") + "Position inside a quadrant is not to scale.</span></figcaption>" +
      (legend ? '<div class="legend">' + legend + "</div>" : "") +
      '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="BCG growth-share matrix">' +
      '<rect class="bf" x="' + L + '" y="' + T + '" width="' + PW + '" height="' + PH + '"/><line class="bm" x1="' + (L + PW / 2) + '" y1="' + T + '" x2="' + (L + PW / 2) + '" y2="' + (T + PH) + '"/><line class="bm" x1="' + L + '" y1="' + (T + PH / 2) + '" x2="' + (L + PW) + '" y2="' + (T + PH / 2) + '"/>' + g +
      '<text class="ba" x="' + (L + PW / 2) + '" y="' + (H - 8) + '" text-anchor="middle">Relative market share</text><text class="bt" x="' + L + '" y="' + (H - 30) + '">High</text><text class="bt" x="' + (L + PW) + '" y="' + (H - 30) + '" text-anchor="end">Low</text>' +
      '<text class="ba" transform="translate(16 ' + (T + PH / 2) + ') rotate(-90)" text-anchor="middle">Market growth</text><text class="bt" x="' + (L - 8) + '" y="' + (T + 12) + '" text-anchor="end">High</text><text class="bt" x="' + (L - 8) + '" y="' + (T + PH) + '" text-anchor="end">Low</text>' +
      "</svg></figure>";
  }

  function diagram(fwKey, a, run) {
    const fw = FW[fwKey], fs = a.findings;
    const boxes = () => fw.slots.map((s) => box(fwKey, s, fs, run)).join("");
    if (fw.layout === "porter") {
      return '<div class="dgm porter">' + fw.slots.map((s) => {
        const lvl = forceLevel(fs.filter((f) => f.slot === s.key));
        return box(fwKey, s, fs, run, meter(lvl));
      }).join("") + "</div>";
    }
    if (fw.layout === "bcg") return bcgChart(fwKey, [{ run: run, a: a }]);
    if (fw.layout === "swot" || fw.layout === "ansoff") {
      const axes = {
        ansoff: ['<span class="ax top">Existing products</span><span class="ax top r">New products →</span>', '<span class="ax side">Existing markets</span><span class="ax side b">← New markets</span>'],
        swot: ['<span class="ax top">Helpful</span><span class="ax top r">Harmful</span>', '<span class="ax side">Internal</span><span class="ax side b">External</span>']
      }[fw.layout];
      // Ansoff: each cell is shaded by how much activity the evidence shows there.
      const cells = fw.layout === "ansoff" ? fw.slots.map((s) => {
        const lvl = Math.max(-1, ...fs.filter((f) => f.slot === s.key).map((f) => ["Little", "Some", "Strong"].indexOf(f.rating)));
        return box(fwKey, s, fs, run, '<span class="lvl">' + (lvl < 0 ? "No evidence" : ["Little", "Some", "Strong"][lvl] + " evidence of activity") + "</span>").replace('class="dbox ', 'class="dbox lv' + lvl + " ");
      }).join("") : boxes();
      return '<div class="dgm quad ' + fw.layout + '">' + axes.join("") + '<div class="qgrid">' + cells + "</div>" +
        (fw.layout === "ansoff" ? '<p class="dnote">Risk rises from market penetration (top left) to diversification (bottom right).</p>' : "") + "</div>";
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
      return "<tr><td><a href=\"#" + fid(run, fwKey, f) + '">' + esc(clip(f.headline, 90)) + '</a></td><td class="n">' + esc([m.value, m.unit].filter(Boolean).join(" ") || "–") + "</td><td>" + esc(m.period || "–") +
        '</td><td class="n">' + (ch === null ? "–" : '<span class="' + (ch >= 0 ? "up" : "down") + '">' + (ch >= 0 ? "+" : "") + ch.toFixed(1) + "%</span>") + '</td><td class="n">' + esc(m.target || "–") + "</td><td>" +
        (f.rating ? rmark(FW[fwKey], f.rating, true) : "") + "</td></tr>";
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
      return '<figure class="ev ' + slug(e.check) + '">' + (same ? "" : "<blockquote>" + esc(e.quote) + "</blockquote>") + "<figcaption>" + cite(s.id, s.title) + " " +
        '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(clip(s.title, 90)) + "</a>" + (s.date ? " · " + esc(s.date) : "") +
        (e.check === "missing" ? " " + mark("ask", "Not found in source text", "warn", "Not found in source text") : e.check === "close" ? ' <span class="badge">Close match</span>' : "") + "</figcaption></figure>";
    }).join("");
    return '<article class="finding" id="' + fid(run, fwKey, f) + '">' +
      '<div class="fmeta"><span>' + esc(slot ? slot.title : f.slot) + "</span>" + (f.rating ? rmark(fw, f.rating) : "") +
      mark(SUPPORT[sup][2], SUPPORT[sup][0], SUPPORT[sup][1]) + conf(f.confidence) + "</div>" +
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
  function kindRows(run) {
    const kinds = {};
    run.sources.forEach((s) => { kinds[sourceKind(s)] = (kinds[sourceKind(s)] || 0) + 1; });
    return Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ label: k, v: n, text: String(n) }));
  }
  function evidenceCharts(run, analyses, fws) {
    const src = kindRows(run);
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
      return '<figure class="chart"><figcaption><b>Threats and opportunities by factor</b><span>Number of findings</span></figcaption><div class="bars div"><div class="brow head"><span class="bl"></span><span class="bt l">Threats</span><span class="bt">Opportunities</span><span class="bv">' + (rows.some((r) => r.m) ? "Mixed" : "") + "</span></div>" +
        rows.map((r) => '<div class="brow" title="' + esc(r.s.title + ": " + r.t + " threat, " + r.o + " opportunity, " + r.m + " mixed") + '"><span class="bl">' + esc(r.s.title) + '</span><span class="bt l"><em>' + (r.t || "") + "</em>" + (r.t ? '<i class="neg" style="width:' + (r.t / max * 80) + '%"></i>' : "") + '</span><span class="bt">' + (r.o ? '<i style="width:' + (r.o / max * 80) + '%"></i>' : "") + "<em>"  + (r.o || "") + '</em></span><span class="bv">' + (r.m || "") + "</span></div>").join("") + "</div></figure>";
    }
    const rows = fw.slots.map((s) => { const n = a.findings.filter((f) => f.slot === s.key).length; return { label: s.title, v: n, text: n ? String(n) : "none" }; });
    // A chart of equal bars says nothing, so it is left out.
    return fw.slots.length > 3 && fw.layout !== "porter" && new Set(rows.map((r) => r.v)).size > 1 ? hbars("Evidence by heading", "Number of findings; thin headings need more research", rows) : "";
  }

  // Two companies, one framework: a row per heading, a column per company.
  function versus(fwKey, sets) {
    const fw = FW[fwKey];
    const cell = (st, s) => {
      const list = st.a.findings.filter((f) => f.slot === s.key);
      return '<td class="c' + sets.indexOf(st) + '">' + (fw.layout === "porter" ? meter(forceLevel(list)) : "") + (list.length ? list.map((f) => item(fwKey, f, st.run)).join("") : '<span class="dempty">No evidence found</span>') + "</td>";
    };
    return '<table class="versus"><thead><tr><th></th>' + sets.map((st, i) => '<th class="c' + i + '"><i></i>' + esc(st.run.brief.company) + "</th>").join("") + "</tr></thead><tbody>" +
      fw.slots.map((s) => "<tr><th>" + esc(s.title) + (s.hint ? "<small>" + esc(s.hint) + "</small>" : "") + "</th>" + sets.map((st) => cell(st, s)).join("") + "</tr>").join("") + "</tbody></table>";
  }

  function compareSection(fwKey, sets, notes) {
    const fw = FW[fwKey];
    const order = fw.slots.map((s) => s.key);
    const sorted = (a) => a.findings.slice().sort((x, y) => order.indexOf(x.slot) - order.indexOf(y.slot));
    return '<section class="fw" id="fw-' + fwKey + '"><h2>' + esc(fw.name) + '</h2><p class="about">' + esc(fw.about) + "</p>" +
      sets.map((st) => (st.a.summary ? '<p class="fsum"><b>' + esc(st.run.brief.company) + ".</b> " + cited(st.a.summary, st.run) + "</p>" : "")).join("") +
      (fw.layout === "bcg" ? bcgChart(fwKey, sets) : versus(fwKey, sets)) + (notes || "") +
      sets.map((st, i) => '<h3 class="co c' + i + '"><i></i>' + esc(st.run.brief.company) + '</h3><div class="findings">' + (sorted(st.a).map((f) => findingCard(fwKey, f, st.run)).join("") || '<p class="dempty">No findings.</p>') + "</div>" +
        (st.a.gaps && st.a.gaps.length ? '<div class="gaps"><h4>What the sources did not answer</h4><ul>' + st.a.gaps.map((g) => "<li>" + esc(g) + "</li>").join("") + "</ul></div>" : "")).join("") +
      "</section>";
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
    // A comparison carries the second company as run.rival: its own sources and analyses, the same brief.
    const B = run.rival, analysesB = B ? (draft ? B.drafts : B.final) || {} : null;
    const st = stats(run, analyses);
    if (B) { const sb = stats(B, analysesB); for (const k in st) st[k] += sb[k]; }
    const nSources = allSources(run).length;
    const rules = run.engine === "rules" && !run.mixed;
    const c = run.clarify && run.clarify.company;
    // The table gives every printed page a top and bottom margin (its header and footer rows repeat), since the page margin itself is zero.
    let h = '<table class="page"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td><article class="doc">';
    h += '<header class="cover"><p class="kicker">' + esc(draft ? "Draft for your review" : "Strategy report") + " · " + esc(b.purpose) + "</p><h1>" + esc((syn && syn.title) || (B ? b.company + " and " + B.brief.company + ": strategy comparison" : b.company + ": strategy analysis")) + "</h1>" +
      '<p class="sub">' + esc((c && c.oneLine) || "") + "</p>" +
      '<dl class="meta"><div><dt>' + (B ? "Companies" : "Company") + "</dt><dd>" + esc(b.company) + (B ? " and " + esc(B.brief.company) : "") + "</dd></div><div><dt>Scope</dt><dd>" + esc(b.focus || (b.answers || []).map((x) => x.answer).filter((x) => x && !/^(Balanced|All business segments equally)$/.test(x)).join(" · ") || "Whole company") + "</dd></div><div><dt>As of</dt><dd>" + esc(b.asOf) + "</dd></div><div><dt>Frameworks</dt><dd>" + fws.map((k) => esc(FW[k].name)).join(", ") + "</dd></div></dl>" +
      '<p class="method">' + (rules ? "Assembled by a rule-based engine, without an AI model, from " : run.mixed ? "Written partly by an AI model and partly by the rule-based engine, which took over when the free AI allowance ran out, from " : "Researched and written by an AI agent from ") + nSources + (rules ? " public sources. Findings are sentences taken from the sources, not conclusions. " : " web sources. ") + st.verified + " of " + st.total + " findings have a quote that was found word for word in its source. Check the citations before relying on a claim.</p></header>";

    if (syn) {
      h += '<section class="front"><h2>Executive summary</h2>' + syn.executiveSummary.map((p) => "<p>" + cited(p, run) + "</p>").join("");
      if (syn.keyTakeaways.length) h += "<h3>Key takeaways</h3><ol class=\"takeaways\">" + syn.keyTakeaways.map((t) => "<li>" + cited(t, run) + "</li>").join("") + "</ol>";
      if (B && syn.comparison && syn.comparison.length) {
        h += '<h3>Head to head</h3><table class="h2h"><thead><tr><th></th><th class="c0"><i></i>' + esc(b.company) + '</th><th class="c1"><i></i>' + esc(B.brief.company) + "</th></tr></thead><tbody>" +
          syn.comparison.map((x) => "<tr><th>" + esc(x.dimension) + "</th>" + ["a", "b"].map((k) => '<td' + (x.edge === k ? ' class="edge"' : "") + ">" + cited(x[k], run) + (x.edge === k ? ' <span class="badge ok">Better placed</span>' : "") + "</td>").join("") + "</tr>").join("") + "</tbody></table>";
      }
      if (syn.snapshot.length) {
        h += '<h3>Company snapshot</h3><table class="snapshot"><tbody>' + syn.snapshot.map((x) => "<tr><th>" + esc(x.label) + "</th><td>" + esc(x.value) + " " + (x.source ? cite(x.source, (sourceById(run, x.source) || {}).title) : "") +
          (x.check === "missing" ? " " + mark("ask", "Not found in source text", "warn", "Not found in source text") : "") + "</td></tr>").join("") + "</tbody></table>";
      }
      h += "</section>";
    }
    if (nSources) h += '<section class="front evidence"><h2>Evidence base</h2>' + (B ? '<div class="charts two">' + [[run, analyses], [B, analysesB]].map(([r, an]) => hbars(r.brief.company + ": sources read, by kind", r.sources.length + " sources, " + stats(r, an).total + " findings", kindRows(r))).join("") + "</div>" : evidenceCharts(run, analyses, fws)) + "</section>";
    h += '<nav class="toc"><span>Frameworks</span>' + fws.map((k) => '<a href="#fw-' + k + '">' + esc(FW[k].name) + "</a>").join("") + "</nav>";
    // One line that explains the marks, with only the ones this report can show.
    const vals = fws.flatMap((k) => (FW[k].rating ? FW[k].rating.values : []));
    h += '<p class="key"><span>Marks</span>' + (vals.includes("Threat") ? mark("bang", "Threat", "r-threat", "threat") + mark("plus", "Opportunity", "r-opportunity", "opportunity") + mark("pm", "Mixed", "r-mixed", "mixed") : "") +
      (vals.some((v) => /^(High|Strong|Ahead)$/.test(v)) ? mark("up", "High", "", "high") + mark("up flat", "Medium", "", "medium") + mark("up down", "Low", "", "low") : "") +
      mark("check", SUPPORT.verified[0], "ok", "quote found in its source") + mark("ask", SUPPORT.unverified[0], "warn", "quote not found") + mark("wave", SUPPORT.unsupported[0], "hyp", "no source, a hypothesis") +
      '<span class="mk">' + conf("high").replace(/<span class="sr">.*?<\/span>/, "") + "confidence</span></p>";
    h += fws.map((k) => B && analysesB[k] ? compareSection(k, [{ run: run, a: analyses[k] }, { run: B, a: analysesB[k] }], opts && opts.notes ? opts.notes(k) : "") : frameworkSection(k, analyses[k], run, opts && opts.notes ? opts.notes(k) : "")).join("");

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
      (run.feedback ? ", then applied the reader's feedback" : "") + (B ? ". It did this for each company separately, with the same brief, and then compared the two" : "") + (run.mixed ? ". The free AI allowance ran out part way, so the rule-based engine finished the remaining steps" : "") + ". Every quote was checked against the text of its source by the software, not by the AI.</p><ul>" + counts + "</ul>") + "</section>";
    const srcList = (r) => "<ol>" + r.sources.map((s) => '<li id="src-' + s.id + '"><span class="sid">' + s.id.slice(1) + '</span><a class="stitle" href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.title) + "</a>" + (s.date ? " (" + esc(s.date) + ")" : "") + '<br><a class="surl" href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.url) + "</a></li>").join("") + "</ol>";
    h += '<section class="front sources"><h2>Sources</h2>' + (B ? "<h3>" + esc(b.company) + "</h3>" + srcList(run) + "<h3>" + esc(B.brief.company) + "</h3>" + srcList(B) : srcList(run)) + "</section>";
    return h + "</article></td></tr></tbody></table>";
  }

  const api = { render, diagram, esc, stats, sourceKind };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SWReport = api;
})(this);
