/* Shared by the browser (window.SW) and the server (require). Framework definitions and quote checking. */
(function (root) {
  "use strict";

  // layout tells the report how to draw the framework; slots are the boxes findings go into.
  const FRAMEWORKS = {
    pestel: {
      name: "PESTEL", layout: "grid3",
      about: "External forces the company cannot control: political, economic, social, technological, environmental and legal.",
      useWhen: "you need the big-picture external environment, e.g. market entry, long-term investment view, risk scan",
      rating: { label: "Effect", values: ["Opportunity", "Threat", "Mixed"] },
      slots: [
        ["political", "Political", "Government policy, trade, taxation, stability"],
        ["economic", "Economic", "Demand, prices, interest and exchange rates, growth"],
        ["social", "Social", "Demographics, habits, attitudes, skills"],
        ["technological", "Technological", "New technology that changes how the industry works"],
        ["environmental", "Environmental", "Climate policy, emissions, resources, physical risk"],
        ["legal", "Legal", "Regulation, competition law, consumer and labour law"]
      ]
    },
    porter: {
      name: "Porter's Five Forces", layout: "porter",
      about: "Competitive structure of one specific market the company operates in, and where profit goes in it.",
      useWhen: "you need to judge how attractive or competitive one market is",
      rating: { label: "Strength", values: ["Low", "Medium", "High"] },
      slots: [
        ["rivalry", "Competitive rivalry", "Number and size of rivals, price competition, growth, exit barriers"],
        ["buyers", "Buyer power", "Who buys, switching costs, price sensitivity, buyer concentration"],
        ["suppliers", "Supplier power", "Key inputs, supplier concentration, switching costs, integration"],
        ["entrants", "Threat of new entrants", "Capital needs, scale, regulation, access to channels"],
        ["substitutes", "Threat of substitutes", "Other ways to meet the same need (not rivals)"]
      ]
    },
    swot: {
      name: "SWOT", layout: "swot",
      about: "Internal strengths and weaknesses set against external opportunities and threats.",
      useWhen: "you need a compact overall picture of the company's position, e.g. interview prep or a first look",
      rating: { label: "Impact", values: ["High", "Medium", "Low"] },
      slots: [
        ["strengths", "Strengths", "Internal advantages the company has today"],
        ["weaknesses", "Weaknesses", "Internal gaps or disadvantages"],
        ["opportunities", "Opportunities", "External conditions the company could use"],
        ["threats", "Threats", "External conditions that could hurt the company"]
      ]
    },
    marketing_mix: {
      name: "4P Marketing Mix", layout: "grid2",
      about: "How the company markets its offer: product, price, place and promotion.",
      useWhen: "you study a consumer-facing brand or product line and how it competes for customers",
      rating: null,
      slots: [
        ["product", "Product", "What is sold, range, quality, differentiation"],
        ["price", "Price", "Price level and strategy versus rivals"],
        ["place", "Place", "Channels, distribution, geographic reach"],
        ["promotion", "Promotion", "Advertising, loyalty, partnerships, messaging"]
      ]
    },
    stp: {
      name: "STP", layout: "columns",
      about: "Segmentation, targeting and positioning: who the company serves and how it wants to be seen.",
      useWhen: "you need to understand the company's customers and brand positioning",
      rating: null,
      slots: [
        ["segmentation", "Segmentation", "Meaningful customer groups in the market"],
        ["targeting", "Targeting", "Which segments the company focuses on and why"],
        ["positioning", "Positioning", "How the company wants those customers to see it"]
      ]
    },
    ansoff: {
      name: "Ansoff Matrix", layout: "ansoff",
      about: "Growth paths: more of the same, new products, new markets, or diversification.",
      useWhen: "you need to understand where the company's growth is coming from or could come from",
      rating: { label: "Evidence of activity", values: ["Strong", "Some", "Little"] },
      slots: [
        ["penetration", "Market penetration", "Existing products, existing markets"],
        ["product_development", "Product development", "New products, existing markets"],
        ["market_development", "Market development", "Existing products, new markets"],
        ["diversification", "Diversification", "New products, new markets"]
      ]
    },
    bcg: {
      name: "BCG Matrix", layout: "bcg",
      about: "Business units placed by market growth and relative market share.",
      useWhen: "the company has several distinct business units and you want to see which ones fund the others",
      rating: null,
      slots: [
        ["stars", "Stars", "High growth, high share"],
        ["question_marks", "Question marks", "High growth, low share"],
        ["cash_cows", "Cash cows", "Low growth, high share"],
        ["dogs", "Dogs", "Low growth, low share"]
      ]
    },
    bmc: {
      name: "Business Model Canvas", layout: "bmc",
      about: "How the company creates, delivers and captures value, in nine building blocks.",
      useWhen: "you want to understand how the business actually makes money",
      rating: null,
      slots: [
        ["key_partners", "Key partners", ""], ["key_activities", "Key activities", ""], ["key_resources", "Key resources", ""],
        ["value_propositions", "Value propositions", ""], ["customer_relationships", "Customer relationships", ""], ["channels", "Channels", ""],
        ["customer_segments", "Customer segments", ""], ["cost_structure", "Cost structure", ""], ["revenue_streams", "Revenue streams", ""]
      ]
    },
    kpi: {
      name: "KPI Review", layout: "kpi",
      about: "Key performance indicators the company reports, with targets where they exist and change over time.",
      useWhen: "you need hard numbers: performance against targets, trends, financial health",
      rating: { label: "Against target", values: ["Ahead", "On track", "Behind", "No target"] },
      slots: [
        ["financial", "Financial", "Revenue, profit, cash flow, returns"],
        ["customer", "Customer and market", "Sales volume, market share, customers"],
        ["operational", "Operational", "Costs, efficiency, production, safety"],
        ["sustainability", "Sustainability", "Emissions and other stated ESG targets"]
      ]
    }
  };
  for (const k in FRAMEWORKS) {
    FRAMEWORKS[k].key = k;
    FRAMEWORKS[k].slots = FRAMEWORKS[k].slots.map(([key, title, hint]) => ({ key, title, hint }));
  }

  const PURPOSES = [
    "Investment view", "Job interview preparation", "Competitor analysis", "Market entry decision", "Course or case study", "General understanding"
  ];

  // Quote check: does the quote really appear in the source text?
  function norm(s) {
    return String(s || "").toLowerCase().replace(/[‘’“”]/g, "'").replace(/[^\p{L}\p{N}%$€£.]+/gu, " ").replace(/\s+/g, " ").trim();
  }

  // exact: appears as is. close: most 6-word runs appear (small edits, ellipsis). missing: not found.
  function checkQuote(quote, text) {
    const q = norm(quote), t = norm(text);
    if (q.split(" ").length < 4) return "missing";
    if (t.includes(q)) return "exact";
    const w = q.split(" "), n = 6;
    if (w.length < n) return "missing";
    let hit = 0, total = 0;
    for (let i = 0; i + n <= w.length; i++) { total++; if (t.includes(w.slice(i, i + n).join(" "))) hit++; }
    return hit / total >= 0.6 ? "close" : "missing";
  }

  // Finding support: verified if any quote is found in its source, unverified if quotes exist but none match, unsupported if none.
  function findingSupport(f, sourcesById) {
    const ev = f.evidence || [];
    if (!ev.length) return "unsupported";
    return ev.some((e) => sourcesById[e.source] && (e.check === "exact" || e.check === "close")) ? "verified" : "unverified";
  }

  const api = { FRAMEWORKS, PURPOSES, norm, checkQuote, findingSupport };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SW = api;
})(this);
