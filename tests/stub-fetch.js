// Test stand-in for the open data hosts, shaped like their real answers. Invented sample content.
// Used by the unit tests and preloaded into the server for the browser test: node -r ./tests/stub-fetch.js scripts/dev-server.js
require("dns").promises.lookup = async (host) => (/example\.com$|shell\.com$/.test(host) ? [{ address: "93.184.216.34" }] : host === "intranet.test.dev" ? [{ address: "10.0.0.5" }] : []);
const q = (id, y, amount, unit) => ({ rank: "normal", mainsnak: { datavalue: { value: { amount: amount, unit: unit ? "http://www.wikidata.org/entity/" + unit : "1" } } }, qualifiers: { P585: [{ datavalue: { value: { time: "+" + y + "-00-00T00:00:00Z" } } }] } });
const item = (id) => ({ rank: "normal", mainsnak: { datavalue: { value: { id: id } } } });
const WIKI = `Shell plc is a British multinational oil and gas company headquartered in London, England. Shell is one of the largest companies in the world by revenue, with operations in more than 70 countries.


== Operations ==
Shell operates a retail network of about 44,000 fuel stations, the largest branded network of any competitor in the sector. The company produces around 2.8 million barrels of oil equivalent per day and reported record profit in 2022. Shell has a strong brand and a loyalty programme with millions of customers in its retail stores. The company depends on a small number of suppliers of drilling rigs, and a shortage of rigs raised input costs for the supply chain in 2022.


=== Electric vehicle charging ===
Shell plans to expand its electric vehicle charging network to 70,000 public charge points by 2025 as an alternative to petrol. Drivers increasingly switch to electric cars instead of petrol, and analysts describe battery vehicles as a substitute for the fuel that Shell sells.


== Controversies ==
In 2021 a Dutch court ordered Shell to cut its carbon emissions by 45 percent by 2030 in a landmark climate lawsuit. The government of the United Kingdom introduced a windfall tax on the profits of oil and gas producers in 2022. Environmental groups staged a protest against the company and called for a consumer boycott over its climate record.


== Competition ==
Shell faces intense competition from rivals such as BP and TotalEnergies, and supermarkets have gained market share in fuel retail with aggressive pricing. New entrants face a high barrier because building a national station network is capital-intensive.


== References ==
Not used.`;
const NEWS = "<html><body><nav><p>Subscribe to our newsletter for the latest updates every single morning of the week.</p></nav><p>Shell said on Tuesday it will invest in a new partnership to launch fast charging hubs across Germany, an expansion into a growing market for electric vehicle drivers.</p><p>The oil price fell during the quarter and weaker demand cut Shell&#39;s refining margin, the company said in its latest results statement to investors.</p><p>Regulators opened an investigation into fuel pricing, and Shell said it would comply with the new regulation when the legislation takes effect next year.</p></body></html>";

const json = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
global.fetch = async function (url) {
  url = String(url);
  const u = new URL(url), a = u.searchParams;
  if (u.hostname === "www.wikidata.org") {
    if (a.get("action") === "wbsearchentities") return json({ search: /shell/i.test(a.get("search")) ? [{ id: "Q1", label: "shell", description: "hard outer layer of an animal" }, { id: "Q154950", label: "Shell plc", description: "British multinational oil and gas company" }] : [] });
    if (a.get("props") === "labels") return json({ entities: { Q862571: { labels: { en: { value: "petroleum industry" } } }, Q145: { labels: { en: { value: "United Kingdom" } } }, Q84: { labels: { en: { value: "London" } } }, Q4917: { labels: { en: { value: "United States dollar" } } }, Q42962: { labels: { en: { value: "petrol" } } } } });
    return json({ entities: { Q154950: { labels: { en: { value: "Shell plc" } }, sitelinks: { enwiki: { title: "Shell plc" } }, claims: {
      P452: [item("Q862571")], P1056: [item("Q42962")], P159: [item("Q84")], P17: [item("Q145")],
      P571: [{ rank: "normal", mainsnak: { datavalue: { value: { time: "+1907-04-00T00:00:00Z" } } } }],
      P2139: [q("r1", 2021, "+261504000000", "Q4917"), q("r2", 2022, "+381314000000", "Q4917")],
      P1128: [q("e1", 2022, "+93000")], P856: [{ rank: "normal", mainsnak: { datavalue: { value: "https://www.shell.com" } } }]
    } } } });
  }
  if (u.hostname === "en.wikipedia.org") {
    if (a.get("prop") === "extlinks") return json({ query: { pages: [{ title: "Shell plc", extlinks: [{ url: "https://news.example.com/shell-lawsuit-ruling" }, { url: "https://web.archive.org/web/2020/x" }, { url: "https://news.example.com/report.pdf" }] }] } });
    if (a.get("list") === "search") return json({ query: { search: [{ title: "Shell plc" }] } });
    return json({ query: { pages: [{ title: "Shell plc", extract: WIKI }] } });
  }
  if (u.hostname === "api.worldbank.org") {
    if (u.pathname.endsWith("/country")) return json([{}, [{ id: "GBR", iso2Code: "GB", name: "United Kingdom", region: { value: "Europe & Central Asia" } }, { id: "WLD", iso2Code: "1W", name: "World", region: { value: "Aggregates" } }]]);
    return json([{}, [{ indicator: { id: "NY.GDP.MKTP.KD.ZG" }, date: "2025", value: null }, { indicator: { id: "NY.GDP.MKTP.KD.ZG" }, date: "2024", value: 1.1 }, { indicator: { id: "NY.GDP.MKTP.KD.ZG" }, date: "2023", value: 0.4 }, { indicator: { id: "FP.CPI.TOTL.ZG" }, date: "2024", value: 3.27 }, { indicator: { id: "SP.POP.TOTL" }, date: "2024", value: 69226000 }]]);
  }
  if (u.hostname === "www.sec.gov") return json({ 0: { cik_str: 1306965, ticker: "SHEL", title: "SHELL PLC" } });
  if (u.hostname === "data.sec.gov") {
    if (!/ifrs-full\/Revenue\.json$/.test(u.pathname)) return { ok: false, status: 404 };
    return json({ units: { USD: [{ start: "2022-01-01", end: "2022-12-31", val: 381314000000, fy: 2022, fp: "FY", form: "20-F" }, { start: "2023-01-01", end: "2023-12-31", val: 316620000000, fy: 2023, fp: "FY", form: "20-F" }, { start: "2023-10-01", end: "2023-12-31", val: 78000000000, fy: 2023, fp: "FY", form: "20-F" }] } });
  }
  const html = (body) => ({ ok: true, status: 200, headers: { get: (h) => (h === "content-type" ? "text/html" : null) }, text: async () => body });
  if (u.hostname === "www.shell.com") return html(u.pathname === "/" ? '<html><head><title>Shell Global</title></head><body><a href="/about-us/who-we-are.html">About</a><a href="/careers">Jobs</a><p>short</p></body></html>'
    : "<html><head><title>Who we are | Shell Global</title></head><body><p>Shell is a global group of energy and petrochemical companies with about 90,000 employees in more than 70 countries, and it sells fuel through a network of branded stations.</p><p>Our strategy is to deliver more value with less emissions, growing the gas business and the electric vehicle charging network while cutting costs across the group.</p><p>Shell serves millions of customers every day at its retail stations and supplies business customers in aviation, shipping and industry.</p></body></html>");
  if (u.hostname === "news.example.com") return u.pathname === "/go" ? { ok: false, status: 302, headers: { get: () => "http://intranet.test.dev/secret" } }
    : { ok: true, status: 200, headers: { get: (h) => (h === "content-type" ? "text/html" : null) }, text: async () => NEWS };
  return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
};
