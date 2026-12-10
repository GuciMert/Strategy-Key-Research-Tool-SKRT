# Strategy Workshop

Type a company name, pick the strategy frameworks you need, and get a cited report you can save as a PDF. The tool looks the company up in public sources, sorts the evidence under each framework heading, reviews its own gaps, asks for your comments, and then writes the final report. Every finding links to the sentence it came from.

**Live demo:** https://strategy-key-research-tool-skrt.vercel.app

It runs **without any API key**. An AI model is an optional layer on top.

![Report cover and executive summary](docs/report.png)

## What it does

1. **Brief.** Company, scope, what the report is for, and an "as of" date.
2. **Clarify.** It looks the company up and asks one or two questions that change the research.
3. **Research.** It plans searches per framework and reads the sources.
4. **Analyse.** One framework at a time: PESTEL, Porter's Five Forces, SWOT, 4P, STP, Ansoff, BCG, Business Model Canvas, KPI review.
5. **Self-review.** It lists empty headings and weak evidence, searches again and revises.
6. **Your review.** You read the draft and add comments. The final report takes them into account.
7. **Report.** Executive summary, company snapshot, a diagram per framework, findings with quotes, method and limits, sources. Download it as a PDF, or the data as JSON.

**Compare two companies.** Fill in "Compare with" and both companies get the same research under one brief. The report sets them side by side: a head-to-head table, one row per framework heading with a column per company, and both portfolios on one BCG chart.

**Diagrams.** Porter's five forces as the classic cross with a strength meter per force, SWOT and Ansoff as 2x2 matrices (Ansoff shaded by how much activity the evidence shows), the BCG growth-share matrix as a bubble chart, the Business Model Canvas in its usual layout, and KPI bars against the year before.

![A framework section](docs/framework.png)

The screenshots come from the test suite and show invented sample content.

## Two engines

| | No key (default) | With a Gemini key |
|---|---|---|
| Sources | Wikipedia, Wikidata, World Bank, SEC EDGAR, GDELT news | The same, plus full web search with a Tavily key |
| Analysis | Rule-based engine in `lib/engine.js` | AI model, prompts in `lib/steps.js` |
| Findings | Sentences taken word for word from sources | Written conclusions with quoted evidence |
| Cost and limits | None | Free tier quotas |

**The rule-based engine** splits every source into sentences, scores each one against a keyword lexicon for every framework heading, boosts sentences that match your brief and feedback, ranks them, merges near-duplicates from different sources into one finding with two quotes, and rates them from cue words. Company figures from Wikidata and SEC filings become KPI rows with year-on-year change.

It is honest about what it cannot do, and the report says so in "Method and limits": it does not interpret or conclude, its ratings are a first sort, it does not attempt the BCG matrix, and news only reaches back about three months.

**Quote checking** is done by code in both modes (`checkQuote` in `public/shared.js`). A finding is marked "Quote found in source" only if its quote appears in the source text. An AI model cannot mark its own work.

## Sources and PDF

**Source mix.** Wikipedia is a starting point, not the report: at most five of its pages per company (two when full web search is on) and at most three pages from any other site. The rest comes from the company's own site, pages its Wikipedia article cites, news, filings and public data, up to 36 sources per company.

**PDF.** "Download PDF" sends the finished report to `api/pdf.js`, which renders it with the same code and stylesheet as the page and prints it in headless Chromium (`puppeteer-core` with `@sparticuz/chromium`). The file matches the screen, with selectable text and working links. The page it prints may load nothing and run nothing. On your own computer the button falls back to the browser's print dialog unless you run `npm install` and set `CHROME_PATH`.

## Quota protection

The site's own Gemini and Tavily keys are shared by every visitor, so each has a daily budget per visitor and for the whole site (`lib/limit.js`, settings in `.env.example`). Past a budget, or when the provider itself reports the quota as used up, nothing breaks: the rule-based engine and the open sources take over and the report says so. A visitor who adds their own key in Settings is not counted. The counters live in memory, which is enough for a portfolio site; a busy site should move them to a key-value store.

## Run it on your computer

This is a small web server, not a file you double-click. You need [Node.js](https://nodejs.org) 22 or later, nothing else.

1. Download the code (green **Code** button, then **Download ZIP**) and unzip it.
2. Open a terminal in that folder. On Windows: open the folder, click the address bar, type `cmd`, press Enter.
3. Run `npm start`.
4. Open http://localhost:3000 in your browser. Stop the server with Ctrl+C.

There is nothing to install and no key to enter.

```bash
npm test             # logic tests
npm run test:ui      # browser tests (needs Playwright)
```

Optional settings go in a file named `.env` (copy `.env.example`): `GEMINI_API_KEY`, `TAVILY_API_KEY`, and `CONTACT`, a site URL or email sent in the User-Agent. SEC figures are fetched only when `CONTACT` is set, because the SEC asks automated clients to identify themselves.

Visitors can also add their own Gemini or Tavily key under Settings. Keys stay in their browser and are sent only with their own requests.

## Deploy

The repo is ready for Vercel's free plan: static files in `public/`, three serverless functions in `api/`. Sign in at vercel.com with GitHub, choose **Add New, Project**, import this repo and press **Deploy**. No settings or environment variables are required. Vercel gives you a public link when it finishes.

## How it is built

```
public/         the app: intake, live research log, review, report (plain HTML, CSS, JS)
public/shared.js  framework definitions and the quote check, used by browser and server
api/search.js   one search: open sources, or Tavily when a key exists
api/step.js     one thinking step: rule engine, or Gemini when a key exists
public/open.js   Wikipedia, Wikidata and World Bank lookups, run in the visitor's browser
lib/read.js     what a browser cannot fetch: SEC EDGAR figures and news article text
lib/engine.js   the rule-based analysis engine
lib/steps.js    AI prompts and output cleaning
scripts/dev-server.js  local server for npm start (Vercel does not use it)
tests/          unit tests and two browser flows
```

The open-data lookups run in the visitor's browser: Wikipedia, Wikidata, the World Bank and GDELT allow browser requests but throttle cloud servers, and this way each visitor uses their own rate limit. The server reads news articles (after checking that each address is public) and SEC figures, which browsers cannot fetch. The browser drives the pipeline and calls one short function per step, so no request runs long and a failed step can be retried from where it stopped. Reports are stored in the visitor's browser. The server keeps nothing.

Known shortcuts: the per-IP rate limit is in memory, so it resets when a serverless instance restarts; article fetching checks hostnames but does not pin DNS, which is fine while URLs come only from GDELT's index.

## Data sources

Wikipedia and Wikidata (CC BY-SA and CC0), World Bank Open Data (CC BY 4.0), SEC EDGAR, and the GDELT Project. Reports are assembled automatically and can contain mistakes. Check the cited sentence before relying on a claim.

## License

MIT
