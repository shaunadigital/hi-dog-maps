#!/usr/bin/env node
/* Static page generator for Hawaiʻi Dog Map.
 *
 * WHY THIS EXISTS
 * ---------------
 * The interactive map is a single URL, and every place name, description and
 * dog rule on it is written into the DOM by JavaScript at runtime. Measured
 * against the live site, that means a crawler fetching hawaiidogmap.com sees
 * ~614 words and ZERO place names, while the sitemap offers exactly one URL.
 * Google does render JS, but on a deferred second pass, and most other
 * crawlers (Bing, AI crawlers, social unfurlers) don't render at all — so 289
 * researched places and every word of the county-ordinance work were
 * effectively invisible.
 *
 * This emits real HTML files, ahead of time, from the same `PARKS` array the
 * map uses. One source of truth: the map and the pages cannot drift.
 *
 * OUTPUT (all committed to the repo root, served by GitHub Pages as-is)
 *   place/<slug>/index.html   one per place (289)
 *   <island>/index.html       four island hubs
 *   <category>/index.html     five category hubs
 *   rules/index.html          the county-by-county rules guide
 *   browse/index.html         the crawl hub linking everything
 *   sitemap.xml               regenerated with every URL
 *
 * RUN
 *   node tools/build-pages.mjs
 *
 * Generated files are overwritten wholesale on every run — never hand-edit a
 * page under place/ or a hub; change the template here, or the data in
 * js/parks-data.js, and re-run.
 */

import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://hawaiidogmap.com";
const SITE = "Hawaiʻi Dog Map";

/* ---------- Load the dataset ---------- */
// js/parks-data.js is a plain `const PARKS = [...]` browser script, not a
// module. Evaluating it is what keeps this generator reading the exact same
// file the map does, rather than a second exported copy that could drift.
const dataSrc = readFileSync(join(ROOT, "js/parks-data.js"), "utf8");
const PARKS = new Function(dataSrc + "; return PARKS;")();
// Month each listing's facts last changed (tools/stamp-updated.mjs, run before this).
const PARKS_UPDATED = new Function(readFileSync(join(ROOT, "js/parks-updated.js"), "utf8") + "; return PARKS_UPDATED;")();
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const updatedLabel = (p) => {
  const ym = PARKS_UPDATED[p.name];
  return ym ? `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : "";
};
// The same icon set the map uses (js/icons.js, built by tools/build-icons.mjs),
// evaluated the same way as the data, so pages and map can't drift.
const { hdmIcon: icon, hdmAmenityIcon: amenityIcon } = new Function(
  readFileSync(join(ROOT, "js/icons.js"), "utf8") + "; return { hdmIcon, hdmAmenityIcon };")();

/* ---------- Vocabulary ---------- */
const ISLANDS = [
  { key: "Oahu", slug: "oahu", name: "Oʻahu" },
  { key: "Maui", slug: "maui", name: "Maui" },
  { key: "Kauai", slug: "kauai", name: "Kauaʻi" },
  { key: "Hawaii Island", slug: "hawaii-island", name: "Hawaiʻi Island" }
];

/* `title` is the noun used in the <title> tag, and it is NOT just `one` with a
   prefix: "Dog-Friendly Dog park in Honolulu" reads as a stutter, and an
   off-leash park's real search term is "off-leash dog park" anyway. */
const CATEGORIES = [
  { key: "dog-park", slug: "dog-parks", one: "Dog park", many: "Dog parks", title: "Off-Leash Dog Park", schema: "Park" },
  { key: "park", slug: "parks", one: "Park", many: "Parks", title: "Dog-Friendly Park", schema: "Park" },
  { key: "beach", slug: "beaches", one: "Beach", many: "Beaches", title: "Dog-Friendly Beach", schema: "Beach" },
  { key: "trail", slug: "trails", one: "Trail", many: "Trails", title: "Dog-Friendly Trail", schema: "Place" },
  { key: "patio", slug: "patios", one: "Patio", many: "Restaurant patios", title: "Dog-Friendly Restaurant Patio", schema: "Restaurant" }
];

const islandBy = Object.fromEntries(ISLANDS.map((i) => [i.key, i]));
const catBy = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

/* Per-island leash regime. This is the single most valuable thing on the site
   that competitors don't have — each county genuinely contradicts the others,
   and these are drawn from the actual ordinances (see CLAUDE.md), not from a
   generic "check local rules" paragraph. */
const ISLAND_RULES = {
  Oahu: {
    summary: "Leashed dogs are allowed only at parks and beaches the City &amp; County of Honolulu has specifically designated; there is no blanket permission.",
    detail: [
      "Honolulu runs a designation list rather than a default rule: a park or beach allows dogs only if it appears on the City &amp; County's list, which expanded to 72 parks in February 2026. Anywhere not on it, dogs are prohibited even on a leash.",
      "Several Oʻahu beaches allow dogs only <strong>below the high-tide line</strong>, makai of the debris line, not on the dry upland sand. Those are flagged on this site rather than presented as straightforwardly open.",
      "Oʻahu also has the state's largest set of fenced off-leash dog parks, which are free and city-run."
    ]
  },
  Maui: {
    summary: "The most permissive regime in the state: leashed dogs are welcome by default in Maui County parks <em>and</em> on county beaches, on a lead of 10 feet or less.",
    detail: [
      "Maui County does not maintain a designation list. Leashed dogs are allowed in county parks and on county beaches generally, with a maximum lead of 10 feet.",
      "Maui also has the state's most developed dog-friendly restaurant-patio scene, and a handful of free county-run off-leash dog parks.",
      "The statewide state-park beach ban still applies here: county beaches are open, state-park beaches are not."
    ]
  },
  Kauai: {
    summary: "The opposite of Maui: Kauaʻi County parks and beaches prohibit dogs entirely except by permit. The places that work are narrow, specific carve-outs.",
    detail: [
      "Because county land is closed to dogs by default, almost everything on this island comes from somewhere else: the Ke Ala Hele Makalae shared-use path is explicitly permitted by county code, and state Forest Reserve and Nā Ala Hele trails run their own policies.",
      "Dog policy on Kauaʻi is <strong>per-trail, not per-landowner</strong>. Two trails in the same Forest Reserve can have opposite rules: Kuilau Ridge allows dogs while Keahua Arboretum a mile away does not, and Waimea Canyon Trail allows them while Awaʻawapuhi Trail in the same state park does not.",
      "Kauaʻi has three off-leash dog parks. Wailua Homesteads Dog Park is the county's only designated dog park (Kauaʻi County Code § 22-18.3), and the North Shore Dog Park in Kīlauea is community-built and free to use. Freddie's Dog Park at the Kauai Humane Society needs a day pass or annual membership."
    ]
  },
  "Hawaii Island": {
    summary: "A hybrid, and the reason you can't generalise from another island: leashed dogs are fine in county parks on a 6-foot lead, but are banned outright from every county <em>beach</em> park, even leashed.",
    detail: [
      "Hawaiʻi County Code <strong>§ 4-4-29</strong> permits leashed dogs in county parks on a maximum 6-foot lead, which is shorter than Maui's 10 feet. The same code bans dogs from county beach parks entirely, which the County reconfirmed in 2016 regarding Reed's Bay.",
      "Hawaiʻi State Parks separately prohibit pets on beaches, which rules out Hāpuna, Kekaha Kai, MacKenzie and Old Kona Airport. Every beach on this island therefore comes from non-county, non-state-park land.",
      "National Park Service units are the exception and the richest source here: they generally permit leashed dogs on a 6-foot lead on trails and beaches. Puʻukoholā Heiau sits directly beside the excluded Spencer Beach Park, making it the legal alternative next door. (Hawaiʻi Volcanoes NP is the exception to the exception: pets are barred from all trails.)",
      "<strong>There are deliberately no restaurant patios listed on Hawaiʻi Island.</strong> HCC <strong>§ 4-3-5</strong> makes it unlawful to bring a dog to any establishment where food is sold or displayed, restaurants included. The state Department of Health food-code change of 24 August 2025 that legalised dogs in outdoor dining areas is a food-safety rule and does not repeal a county animal-control ordinance. Plenty of businesses do welcome dogs; the county code still says otherwise."
    ]
  }
};

/* ---------- Helpers ---------- */
const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/* Back out of HTML into plain text, for meta descriptions and JSON-LD.
   Decoding entities is NOT optional here: the ISLAND_RULES copy and the FAQ
   answers are authored as HTML (they carry <strong>, <em> and "&amp;"), and
   feeding that straight into esc() would double-escape — "City &amp; County"
   became "City &amp;amp; County" and rendered the entity literally in the
   <meta description>. Same for JSON-LD, where entities are not decoded at all
   and would surface verbatim in a rich result. */
const decodeEntities = (s) =>
  String(s)
    .replace(/&(?:nbsp);/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&"); // last: otherwise "&amp;lt;" would unwrap twice

const stripTags = (s) => decodeEntities(String(s).replace(/<[^>]+>/g, ""));

/* URL slug. The ʻokina (U+02BB) and macrons carry meaning in the name but
   can't go in a URL, so names are folded to ASCII: NFD splits the macron off
   its base letter, the combining-mark range removes it, and the ʻokina and
   quote family are dropped outright rather than becoming hyphens (otherwise
   "Puʻuhonua" would slug as "pu-uhonua"). */
function slugify(s) {
  return String(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[ʻʼ‘’']/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/* Truncate to a word boundary for meta descriptions. */
function clamp(s, n = 155) {
  const t = stripTags(String(s)).replace(/\s+/g, " ").trim();
  if (t.length <= n) return t;
  return t.slice(0, t.lastIndexOf(" ", n - 1)).replace(/[,;:.]$/, "") + "…";
}

/* Search-result copy (titles + meta descriptions).
   Titles lead with the place name, because that is what people type
   ("moanalua dog park", "ewa beach community park"), then answer the question
   behind the search: can I bring my dog, and what are the rules. The island is
   included only when it still fits in the ~60 characters Google shows.
   No em dashes anywhere in this copy: colons and commas only. */
const TITLE_MAX = 62;
function fitTitle(...candidates) {
  for (const t of candidates) if (t && t.length <= TITLE_MAX) return t;
  return candidates[candidates.length - 1];
}
/* Dec 2026 rewrite. Search Console showed the most-seen park and beach pages
   getting impressions for plain place names ("hoaloha park", "waihee beach
   park", "polo beach maui") and almost no clicks: those searchers want the
   place itself (where, hours, parking) and the old titles led with "Dogs
   Allowed?". Parks, beaches and trails now lead with the place and its town;
   the dog rule stays in every title. Off-leash dog parks and patios keep their
   dog-first titles, because those searches are dog searches and already click. */
function placeTown(p) {
  const m = String(p.address || "").match(/,\s*([^,]+?),\s*HI\b/);
  return m ? m[1].trim() : "";
}
function placeTitle(p, isle) {
  const n = p.name;
  if (p.type === "off-leash" || p.category === "patio") {
    const suffix = p.type === "off-leash" ? "Off-Leash Hours, Rules & Map" : "Dog-Friendly Patio, Hours & Map";
    const short = p.type === "off-leash" ? "Off-Leash Hours & Rules" : "Dog-Friendly Patio";
    return fitTitle(`${n}, ${isle.name}: ${suffix}`, `${n}: ${suffix}`, `${n}: ${short}`, `${n}: Dog Rules`, n);
  }
  const town = placeTown(p);
  const where = town && !n.toLowerCase().includes(town.toLowerCase()) ? town : isle.name;
  const parking = (p.amenities || []).some((a) => /parking/i.test(a) && !/no /i.test(a));
  const suffix = p.category === "trail"
    ? (parking ? "Trail Guide, Parking & Dog Rules" : "Trail Guide & Dog Rules")
    : (parking ? "Hours, Parking & Dog Rules" : "Hours & Dog Rules");
  const sn = n.replace(/\s*\([^)]*\)\s*$/, ""); // "ʻAiea Loop Trail (Keaiwa Heiau ...)" -> "ʻAiea Loop Trail"
  return fitTitle(
    `${n}, ${where}: ${suffix}`,
    `${n}: ${suffix}`,
    `${n}, ${where}: Dog Rules & Map`,
    `${sn}, ${where}: ${suffix}`,
    `${sn}: ${suffix}`,
    `${n}: Hours & Dog Rules`,
    `${sn}, ${where}: Dog Rules & Map`,
    `${n}: Dog Rules`,
    n
  );
}
function placeDescription(p, isle) {
  // "Central Oahu, Oʻahu" reads as a stutter: drop the island when the region already names it.
  const fold = (x) => String(x).normalize("NFD").replace(/[\u0300-\u036f\u02BB'‘’]/g, "").toLowerCase();
  const town = placeTown(p);
  const where = town || (p.region && fold(p.region).includes(fold(isle.key)) ? p.region : `${p.region ? p.region + ", " : ""}${isle.name}`);
  if (p.type === "off-leash" || p.category === "patio") {
    const lead = p.type === "off-leash"
      ? `${p.name} in ${where} is an off-leash dog park.`
      : `${p.name} in ${where} welcomes dogs on its outdoor patio.`;
    const hours = p.hours ? ` Hours: ${p.hours.replace(/\.$/, "")}.` : "";
    return clamp(`${lead}${hours} Dog rules, amenities, directions and a map.`);
  }
  const ams = (p.amenities || []).filter((a) => !/^no /i.test(a)).slice(0, 4)
    .map((a) => a.charAt(0).toLowerCase() + a.slice(1));
  const amText = ams.length > 1 ? `${ams.slice(0, -1).join(", ")} and ${ams[ams.length - 1]}` : ams[0] || "";
  const kind = p.category === "beach" ? "Beach" : p.category === "trail" ? "Trail" : "Park";
  const lead = amText ? `${kind} in ${where} with ${amText}.` : `${kind} in ${where}.`;
  const dogs = p.uncertain ? "Leashed dogs allowed, with conditions." : "Leashed dogs are allowed.";
  const hours = p.hours && p.hours.length < 60 ? ` Hours: ${p.hours.replace(/\.$/, "")}.` : "";
  return clamp(`${p.name}: ${lead.charAt(0).toLowerCase() + lead.slice(1)} ${dogs}${hours} Directions and a map.`);
}
/* Belt and braces for any data text that reaches a meta tag. */
function noDash(s) {
  return String(s).replace(/\s*—\s*/g, ", ");
}

/* Great-circle distance in km, for the "nearby places" internal links. */
function distanceKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ---------- Assign stable slugs ---------- */
/* Assigned in dataset order so a given place keeps its URL as the dataset
   grows. Collisions (there are genuinely repeated park names across islands)
   fall back to name-island, then a numeric suffix. */
const usedSlugs = new Set();
for (const p of PARKS) {
  let s = slugify(p.name);
  if (usedSlugs.has(s)) s = `${s}-${islandBy[p.island]?.slug || slugify(p.island)}`;
  let n = 2;
  const base = s;
  while (usedSlugs.has(s)) s = `${base}-${n++}`;
  usedSlugs.add(s);
  p._slug = s;
  p._url = `/place/${s}/`;
}

/* ---------- Page shell ---------- */
function page({ title, description, canonical, body, jsonld = [], breadcrumb, scripts = "" }) {
  const ld = jsonld.filter(Boolean).map(
    (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`
  ).join("\n  ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${ORIGIN}${canonical}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Hawaii Dog Map" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${ORIGIN}${canonical}" />
<meta property="og:image" content="${ORIGIN}/icons/og-image.png" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${ORIGIN}/icons/og-image.png" />
<meta name="theme-color" content="#0e7490" />
<link rel="icon" type="image/svg+xml" href="/icons/favicon.svg?v=2" />
<link rel="icon" href="/favicon.ico?v=2" sizes="any" />
<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png?v=2" />
<!-- The hero photo is cross-origin to Wikimedia and is the LCP element on the
     pages that have one, so the connection is worth opening early. Readex Pro is
     self-hosted, so fonts.googleapis.com and fonts.gstatic.com are gone from
     the critical path entirely; see the @font-face block in css/pages.css. -->
<link rel="preconnect" href="https://upload.wikimedia.org" />
<link rel="preload" href="/fonts/readex-pro-latin.woff2?v=1" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="/fonts/readex-pro-latin-ext.woff2?v=1" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="/css/pages.css?v=18" />
${ld}
</head>
<body>
<header class="site-head">
  <a class="site-brand" href="/">
    <svg viewBox="1 4.5 62 62" aria-hidden="true" width="26" height="26">
      <path d="M32 6C44.5 6 54 15.2 54 27.5C54 41 40 52.5 32 65C24 52.5 10 41 10 27.5C10 15.2 19.5 6 32 6Z" fill="#0e7490"/>
      <g transform="translate(32 27.5) scale(1.16) translate(-32 -27.5)" fill="#fff">
        <ellipse cx="21.5" cy="28" rx="3.3" ry="4.5"/><ellipse cx="28.5" cy="20.5" rx="3.6" ry="5"/>
        <ellipse cx="35.5" cy="20.5" rx="3.6" ry="5"/><ellipse cx="42.5" cy="28" rx="3.3" ry="4.5"/>
        <path d="M32 29.5C37.5 29.5 42 33 42 37.2C42 41 38.5 42.7 35.2 41.6C33.4 41 30.6 41 28.8 41.6C25.5 42.7 22 41 22 37.2C22 33 26.5 29.5 32 29.5Z"/>
      </g>
    </svg>
    <span>${SITE}</span>
  </a>
  <nav class="site-nav">
    <a href="/browse/">Browse</a>
    <a href="/rules/">Rules &amp; safety</a>
    <a class="site-nav-cta" href="/map/">Open the map</a>
  </nav>
</header>
${breadcrumb ? `<nav class="crumbs" aria-label="Breadcrumb">${breadcrumb}</nav>` : ""}
<main class="wrap">
${body}
</main>
<footer class="site-foot">
  <nav aria-label="Islands">
    <strong>By island</strong>
    ${ISLANDS.map((i) => `<a href="/${i.slug}/">${i.name}</a>`).join("")}
  </nav>
  <nav aria-label="Types">
    <strong>By type</strong>
    ${CATEGORIES.map((c) => `<a href="/${c.slug}/">${c.many}</a>`).join("")}
  </nav>
  <p class="foot-note">
    Rules, hours and access change without notice. Posted signs on site always win over
    anything on this map. <a href="/rules/">Read the rules &amp; safety guide</a> ·
    <a href="/rules/bringing-your-dog-to-hawaii/">Bringing your dog to Hawaiʻi</a>.
  </p>
  <p class="foot-credit"><span class="thread-credit">Built with <svg class="thread-credit__heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg> by <a href="https://shauna.digital" target="_blank" rel="noopener" aria-label="shauna.digital, opens in a new tab">shauna.digital</a></span></p>
</footer>
<script src="/js/track.js?v=3" defer></script>
${scripts}
</body>
</html>
`;
}

function crumbs(trail) {
  return trail
    .map((c, i) =>
      i === trail.length - 1
        ? `<span aria-current="page">${esc(c.name)}</span>`
        : `<a href="${c.url}">${esc(c.name)}</a><span class="crumb-sep" aria-hidden="true">›</span>`
    )
    .join("");
}

function breadcrumbLd(trail) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: stripTags(c.name),
      item: ORIGIN + c.url
    }))
  };
}

function faqLd(qas) {
  if (!qas.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: qas.map((q) => ({
      "@type": "Question",
      name: q.q,
      acceptedAnswer: { "@type": "Answer", text: stripTags(q.a) }
    }))
  };
}

function faqBlock(qas) {
  if (!qas.length) return "";
  return `<section class="faq">
  <h2>Common questions</h2>
  ${qas.map((q) => `<details><summary>${esc(q.q)}</summary><p>${q.a}</p></details>`).join("\n  ")}
</section>`;
}

/* A place's card, used on every hub page. */
function placeCard(p) {
  const c = catBy[p.category];
  return `<li class="card" data-lat="${p.lat}" data-lng="${p.lng}">
  <a href="${p._url}">
    <span class="card-tags">
      <span class="tag tag-${p.type === "off-leash" ? "off" : "on"}">${p.type === "off-leash" ? "Off-leash" : "Leash required"}</span>
      <span class="tag">${esc(c.one)}</span>
      ${p.uncertain ? '<span class="tag tag-warn">Verify first</span>' : ""}
    </span>
    <strong>${esc(p.name)}</strong>
    <span class="card-meta">${esc(p.region || "")}${p.region ? " · " : ""}${esc(islandBy[p.island].name)}</span>
    <span class="card-desc">${esc(clamp(p.description, 120))}</span>
  </a>
</li>`;
}

function cardGrid(list) {
  return `<ul class="grid">\n${list.map(placeCard).join("\n")}\n</ul>`;
}

/* A small map of just this hub's places, plus "sort by distance from me".
   Search sends people to these hubs (/maui/ gets the most Google clicks), and
   until now they had to leave the page to see anything on a map. MapLibre is
   only fetched once the map nears the viewport (js/hub-map.js), so the text,
   which is what ranks and what paints first, is not held up by it. The point
   data is inline: [lng, lat, url, name, offLeash]. */
function hubMap(list, label, fullMapHref) {
  const pts = list.map((p) => [p.lng, p.lat, p._url, p.name, p.type === "off-leash" ? 1 : 0]);
  return `<section class="hub-map-wrap" aria-label="Map of ${esc(label)}">
  <div class="hub-map" id="hub-map" data-points="${esc(JSON.stringify(pts))}">
    <p class="hub-map-fallback">Loading the map…</p>
  </div>
  <div class="hub-tools">
    <button class="btn" type="button" id="near-me">${icon("crosshair", 18)}Sort by distance from me</button>
    <a class="btn btn-primary" href="${fullMapHref}">${icon("map-trifold", 18)}Open the full map</a>
  </div>
  <p class="near-status" id="near-status" role="status" hidden></p>
</section>`;
}
const HUB_SCRIPTS = `<script src="/js/hub-map.js?v=2" defer></script>`;

/* ---------- Place pages ---------- */
function placePage(p) {
  const isle = islandBy[p.island];
  const cat = catBy[p.category];
  const offleash = p.type === "off-leash";
  const trail = [
    { name: "Home", url: "/" },
    { name: isle.name, url: `/${isle.slug}/` },
    { name: p.name, url: p._url }
  ];

  const nearby = PARKS
    .filter((o) => o !== p && o.island === p.island)
    .map((o) => ({ o, d: distanceKm(p, o) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 6);

  const qas = [
    {
      q: `Are dogs allowed at ${p.name}?`,
      a: `Yes. ${esc(p.name)} is ${offleash
        ? "an off-leash area"
        : "open to leashed dogs"}. ${esc(p.dogRules || "")}`
    },
    p.hours ? { q: `What are the hours at ${p.name}?`, a: esc(p.hours) } : null,
    {
      q: `Where is ${p.name}?`,
      a: `${esc(p.address || p.region)}, ${esc(p.region ? p.region + ", " : "")}${esc(isle.name)}. Coordinates ${p.lat}, ${p.lng}.`
    },
    p.uncertain
      ? {
          q: `Is the dog policy at ${p.name} confirmed?`,
          a: "Not fully. This entry is flagged for verification: the rule is either narrow (for example dogs permitted only below the high-tide line) or the location was placed by geocoder rather than an official GIS layer. Check posted signs when you arrive."
        }
      : null
  ].filter(Boolean);

  const placeLd = {
    "@context": "https://schema.org",
    "@type": cat.schema,
    name: p.name,
    description: stripTags(p.description),
    url: `${ORIGIN}${p._url}`,
    geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lng },
    address: {
      "@type": "PostalAddress",
      streetAddress: p.address || undefined,
      addressLocality: p.region || undefined,
      addressRegion: "HI",
      addressCountry: "US"
    },
    isAccessibleForFree: true,
    ...(p.hours ? { openingHours: p.hours } : {}),
    ...(p.amenities?.length
      ? {
          amenityFeature: p.amenities.map((a) => ({
            "@type": "LocationFeatureSpecification",
            name: a,
            value: true
          }))
        }
      : {}),
    ...(p.photo ? { image: p.photo } : {})
  };

  const body = `
<article class="place">
  <div class="tags">
    <span class="tag tag-${offleash ? "off" : "on"}">${icon(offleash ? "off-leash" : "leashed", 14, "fill")}${offleash ? "Off-leash" : "Leash required"}</span>
    <span class="tag">${esc(cat.one)}</span>
    <span class="tag">${esc(isle.name)}</span>
    ${p.uncertain ? `<span class="tag tag-warn">${icon("warning", 14, "fill")}Verify before visiting</span>` : ""}
  </div>

  <h1>${esc(p.name)}</h1>
  <p class="lede">${esc(p.description)}</p>
  ${p.address ? `<p class="addr">${icon("map-pin-simple", 17)}${esc(p.address)}</p>` : ""}

  ${p.photo
      ? `<figure class="hero">
    <img src="${esc(p.photo)}" alt="${esc(p.name)}" fetchpriority="high" decoding="async" width="800" height="450" />
    <figcaption>${esc(p.photoCredit || "")}${p.photoLicense ? ` · ${esc(p.photoLicense)}` : ""}${p.photoSource ? ` · <a href="${esc(p.photoSource)}" target="_blank" rel="noopener">Wikimedia Commons</a>` : ""}</figcaption>
  </figure>`
      : ""}

  <section class="panel panel-dogs">
    <h2>${icon("shield-check", 18)}Dog rules</h2>
    <p>${esc(p.dogRules || "")}</p>
  </section>

  <div class="two-up">
    <section class="panel">
      <h2>${icon("clock", 18)}Hours</h2>
      <p>${esc(p.hours || "Not posted")}</p>
    </section>
    <section class="panel">
      <h2>${icon("list-checks", 18)}Amenities</h2>
      ${p.amenities?.length
        ? `<ul class="chips">${p.amenities.map((a) => `<li>${amenityIcon(a) ? icon(amenityIcon(a), 14) : ""}${esc(a)}</li>`).join("")}</ul>`
        : "<p>None listed</p>"}
    </section>
  </div>

  <div class="actions">
    <a class="btn btn-primary" href="/map/?place=${p._slug}">${icon("map-pin", 18)}Show on the map</a>
    <a class="btn" href="https://www.google.com/maps/dir/?api=1&amp;destination=${p.lat},${p.lng}" target="_blank" rel="noopener">${icon("navigation-arrow", 18)}Get directions</a>
  </div>

  ${updatedLabel(p) ? `<p class="updated-note">${icon("clock", 15)}Info last updated ${updatedLabel(p)}. Rules and hours change, so check posted signs when you arrive.</p>` : ""}

  ${shareBlock(p)}

  ${reportBlock(p)}

  <section class="rules-note">
    <h2>Dog rules on ${esc(isle.name)}</h2>
    <p>${ISLAND_RULES[p.island].summary}</p>
    <p><a href="/${isle.slug}/">See all ${PARKS.filter((x) => x.island === p.island).length} dog-friendly places on ${esc(isle.name)}</a> · <a href="/rules/">Full rules &amp; safety guide</a></p>
  </section>

  ${faqBlock(qas)}

  <section class="nearby">
    <h2>Nearby on ${esc(isle.name)}</h2>
    ${cardGrid(nearby.map((n) => n.o))}
  </section>
</article>`;

  return page({
    title: placeTitle(p, isle),
    description: noDash(placeDescription(p, isle)),
    canonical: p._url,
    breadcrumb: crumbs(trail),
    jsonld: [placeLd, breadcrumbLd(trail), faqLd(qas)],
    scripts: `<script src="/js/photo-share.js?v=1" defer></script>\n<script src="/js/report-change.js?v=1" defer></script>`,
    body
  });
}

/* "Share your photo" (Dec 2026). Only 60 of 308 places have a free-licensed
   photo, and Wikimedia has almost nothing for neighborhood and dog parks, so
   visitors fill the gap. Submissions go to a Google Apps Script inbox
   (tools/photo-inbox.gs), not straight onto the site; each one carries the
   sender's permission and is approved before it's added. */
function shareBlock(p) {
  const lead = p.photo
    ? `Been to ${esc(p.name)} with your dog? Send us your photo and we'll credit you and your pup.`
    : `No one has shared a photo of ${esc(p.name)} yet. Been here with your dog? Yours could be the first, with credit to you and your pup.`;
  return `<section class="panel share" id="share">
    <h2>${icon("camera", 18)}Share your photo</h2>
    <p>${lead}</p>
    <details>
      <summary class="btn">Add a photo</summary>
      <form id="share-form" class="share-form" data-slug="${p._slug}" data-place="${esc(p.name)}" novalidate>
        <label class="share-file">
          <span>Your photo</span>
          <input type="file" name="photo" accept="image/*" required />
        </label>
        <img id="share-preview" class="share-preview" alt="" hidden />
        <div class="share-row">
          <label><span>Your first name</span><input type="text" name="name" autocomplete="given-name" maxlength="60" required /></label>
          <label><span>Your dog's name <em>(optional)</em></span><input type="text" name="dog" maxlength="60" /></label>
        </div>
        <label><span>Email</span><input type="email" name="email" autocomplete="email" maxlength="120" required />
          <small>Only used if we have a question about your photo. Never shared.</small></label>
        <label class="hp" aria-hidden="true"><span>Website</span><input type="text" name="website" tabindex="-1" autocomplete="off" /></label>
        <label class="share-consent"><input type="checkbox" name="consent" required />
          <span>I took this photo, and Hawaiʻi Dog Map can post it with my name.</span></label>
        <button class="btn btn-primary" type="submit">Send photo</button>
        <p id="share-status" class="share-status" role="status" hidden></p>
      </form>
    </details>
  </section>`;
}

/* "Report a change" (Dec 2026). Hours and rules drift; visitors on site are
   the first to see it. Reports go to the same Apps Script inbox as photos
   (a "Reports" tab plus an email), and nothing changes until it's checked. */
function reportBlock(p) {
  return `<section class="panel share report" id="report">
    <h2>${icon("warning", 18)}Report a change</h2>
    <p>Different hours, new rules or closed when you got there? Tell us and we'll check and update this page.</p>
    <details>
      <summary class="btn">Report a change</summary>
      <form id="report-form" class="share-form" data-slug="${p._slug}" data-place="${esc(p.name)}" novalidate>
        <label><span>What changed?</span>
          <select name="topic" required>
            <option value="">Choose one</option>
            <option>Hours</option>
            <option>Dog rules</option>
            <option>Closed or gone</option>
            <option>Location or address</option>
            <option>Something else</option>
          </select></label>
        <label><span>What did you see?</span>
          <textarea name="details" rows="4" maxlength="1500" required placeholder="For example: a new sign says dogs aren't allowed on the sand anymore."></textarea></label>
        <label><span>Email <em>(optional)</em></span><input type="email" name="email" autocomplete="email" maxlength="120" />
          <small>Only if you'd like to hear back. Never shared.</small></label>
        <label class="hp" aria-hidden="true"><span>Website</span><input type="text" name="website" tabindex="-1" autocomplete="off" /></label>
        <button class="btn btn-primary" type="submit">Send report</button>
        <p id="report-status" class="share-status" role="status" hidden></p>
      </form>
    </details>
  </section>`;
}

/* ---------- Hub helpers (Dec 2026) ----------
   Search Console showed the hubs ranking 10 to 57 for the searches that matter
   ("dog parks in hawaii", "dog friendly beaches oahu", "dog friendly things to
   do oahu"). These add what those searchers want and the hubs lacked: jump
   links, an area-by-area view (people search "ewa beach dog park", not
   "Leeward"), and a dog-park comparison table. Everything is derived from the
   dataset; nothing here is editorial opinion. */
const has = (p, re) => (p.amenities || []).some((a) => re.test(a));
function dogParkFacts(p) {
  return {
    small: has(p, /small/i) ? "Yes" : "Not listed",
    water: has(p, /^no water/i) ? "No" : has(p, /water|splash|swim/i) ? "Yes" : "Not listed",
    shade: has(p, /shade|gazebo/i) ? "Yes" : "Not listed",
    entry: has(p, /day pass/i) ? "Day pass" : has(p, /membership/i) ? "Free sign-up" : "Free",
    closed: ((p.hours || "").match(/closed[^;.]*/i) || [])[0] || ""
  };
}
function jumpLinks(items) {
  return `<nav class="jump" aria-label="Jump to a section"><ul class="chips">
  ${items.map((i) => `<li><a href="${i.href}">${esc(i.label)}${i.n != null ? ` <span class="dim">${i.n}</span>` : ""}</a></li>`).join("\n  ")}
</ul></nav>`;
}
function areaSection(list, isleName) {
  const regions = {};
  for (const p of list) (regions[p.region || "Other"] ||= []).push(p);
  const groups = Object.entries(regions).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  if (groups.length < 2) return "";
  return `<section class="hub-group" id="by-area">
  <h2>${esc(isleName)} by area</h2>
  ${groups.map(([r, items]) => `<div class="area-group" id="area-${slugify(r)}">
    <h3>${esc(r)} <span class="count">${items.length}</span></h3>
    <ul class="link-list">
      ${items.slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<li><a href="${p._url}">${esc(p.name)}</a> <span class="dim">${esc(catBy[p.category].one)}${p.type === "off-leash" ? ", off-leash" : ""}</span></li>`).join("\n      ")}
    </ul>
  </div>`).join("\n  ")}
</section>`;
}
const linkName = (p) => `<a href="${p._url}">${esc(p.name)}</a>`;
const andList = (arr) => arr.length <= 1 ? arr.join("") : `${arr.slice(0, -1).join(", ")} and ${arr[arr.length - 1]}`;

/* ---------- Island hubs ---------- */
function islandPage(isle) {
  const list = PARKS.filter((p) => p.island === isle.key);
  const rules = ISLAND_RULES[isle.key];
  const trail = [
    { name: "Home", url: "/" },
    { name: isle.name, url: `/${isle.slug}/` }
  ];
  const byCat = CATEGORIES.map((c) => ({ c, items: list.filter((p) => p.category === c.key) })).filter(
    (g) => g.items.length
  );
  const offleash = list.filter((p) => p.type === "off-leash").length;
  const dogParks = list.filter((p) => p.category === "dog-park").sort((a, b) => a.name.localeCompare(b.name));

  const qas = [
    {
      q: `Are dogs allowed on ${isle.name} beaches?`,
      a: rules.summary
    },
    {
      q: `What can I do with my dog on ${isle.name}?`,
      a: `This map lists ${list.length} dog-friendly places on ${isle.name}: ${byCat
        .map((g) => `<a href="#${g.c.slug}">${g.items.length} ${g.c.key === "dog-park" ? "off-leash dog parks" : g.c.key === "trail" ? "hiking trails" : g.c.key === "patio" ? "restaurants with dog-friendly patios" : g.c.many.toLowerCase()}</a>`)
        .join(", ")}. Every one lists its leash rule, hours and directions.`
    },
    dogParks.length
      ? {
          q: `Where can I take my dog off leash on ${isle.name}?`,
          a: `Only inside a fenced off-leash dog park. ${isle.name} has ${dogParks.length}: ${andList(dogParks.map(linkName))}. Everywhere else, dogs must stay on a leash.`
        }
      : {
          q: `Where can I take my dog off leash on ${isle.name}?`,
          a: `There are no public off-leash dog parks listed on ${isle.name}. Dogs must stay leashed everywhere they are allowed.`
        },
    {
      q: `Are Hawaiʻi state park beaches open to dogs?`,
      a: "No. State-park beaches are closed to dogs on every island, leashed or not, with service animals excepted. That applies regardless of what the county rule says."
    }
  ];

  const body = `
<h1>Dog-Friendly Places on ${esc(isle.name)}</h1>
<p class="lede">Every place on ${esc(isle.name)} where you can bring your dog: ${byCat.map((g) => `${g.items.length} ${g.c.key === "dog-park" ? "off-leash dog parks" : g.c.many.toLowerCase()}`).join(", ")}. Each one lists its leash rule, hours and directions, and anything not officially confirmed is flagged.</p>
${jumpLinks([
  ...byCat.map((g) => ({ href: `#${g.c.slug}`, label: g.c.many, n: g.items.length })),
  ...(BEACH_ISLANDS.includes(isle.key) ? [{ href: `/${isle.slug}/beaches/`, label: "Beaches by area" }] : []),
  { href: "#by-area", label: "By area" },
  { href: "#rule", label: "Leash rule" }
])}

${hubMap(list, `dog-friendly places on ${isle.name}`, `/map/?island=${encodeURIComponent(isle.key)}`)}

<section class="panel panel-dogs" id="rule">
  <h2>The rule on ${esc(isle.name)}</h2>
  <p>${rules.summary}</p>
  ${rules.detail.map((d) => `<p>${d}</p>`).join("\n  ")}
  <p><a href="/rules/${isle.slug}/">${esc(isle.name)} dog rules at a glance →</a></p>
</section>

${byCat
      .map(
        (g) => `<section class="hub-group" id="${g.c.slug}">
  <h2>${esc(g.c.many)} on ${esc(isle.name)} <span class="count">${g.items.length}</span></h2>
  ${g.c.key === "beach" && BEACH_ISLANDS.includes(isle.key) ? `<p class="group-note"><a href="/${isle.slug}/beaches/">All ${g.items.length} ${esc(isle.name)} beaches by area →</a></p>` : ""}
  ${cardGrid(g.items)}
</section>`
      )
      .join("\n")}

${areaSection(list, isle.name)}

${faqBlock(qas)}

<section class="rules-note">
  <h2>Other islands</h2>
  <p>${ISLANDS.filter((i) => i.key !== isle.key)
    .map((i) => `<a href="/${i.slug}/">${i.name}</a>`)
    .join(" · ")}</p>
</section>`;

  return page({
    title: fitTitle(
      `${isle.name} Dog Parks, Dog-Friendly Beaches & Trails (${list.length})`,
      `${isle.name} Dog Parks, Beaches & Trails (${list.length} Spots)`
    ),
    description: noDash(clamp(
      `All ${list.length} places on ${isle.name} where you can bring your dog: ${byCat
        .map((g) => `${g.items.length} ${g.c.key === "dog-park" ? "off-leash dog parks" : g.c.many.toLowerCase()}`)
        .join(", ")}. Plus the ${isle.name} leash rules and a live map.`
    )),
    canonical: `/${isle.slug}/`,
    breadcrumb: crumbs(trail),
    scripts: HUB_SCRIPTS,
    jsonld: [
      breadcrumbLd(trail),
      faqLd(qas),
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: `Dog-friendly places on ${isle.name}`,
        numberOfItems: list.length,
        itemListElement: list.map((p, i) => ({
          "@type": "ListItem",
          position: i + 1,
          url: ORIGIN + p._url,
          name: p.name
        }))
      }
    ],
    body
  });
}

/* ---------- Category hubs ---------- */
const catH1 = {
  "dog-park": "Off-Leash Dog Parks in Hawaiʻi",
  patio: "Dog-Friendly Restaurants in Hawaiʻi",
  trail: "Dog-Friendly Hikes & Trails in Hawaiʻi"
};
function catLede(cat, list, byIsle) {
  const where = byIsle.map((g) => `${g.items.length} on ${g.i.name}`).join(", ");
  if (cat.key === "dog-park")
    return `There are ${list.length} fenced off-leash dog parks on this map: ${where}. The county parks on Oʻahu and Maui are free and open daily, and several close one morning a week for maintenance. Compare hours, small-dog areas, water and shade below.`;
  if (cat.key === "beach")
    return `${list.length} beaches where you can bring your dog: ${where}. Beach rules differ more than anything else between islands, so each listing says exactly where on the sand dogs are allowed.`;
  if (cat.key === "patio")
    return `${list.length} restaurants, bars and cafes with patios that welcome dogs: ${where}. Each listing has hours and the house rules for dogs.`;
  if (cat.key === "trail")
    return `${list.length} hiking trails where dogs are allowed: ${where}. Each listing has the leash rule and what to expect on the trail.`;
  return `${list.length} parks where you can walk your dog on a leash: ${where}. Each listing has hours, amenities and the leash rule.`;
}
function dogParkTable(list) {
  const rows = list.slice().sort((a, b) =>
    ISLANDS.findIndex((i) => i.key === a.island) - ISLANDS.findIndex((i) => i.key === b.island) || a.name.localeCompare(b.name));
  return `<section class="hub-group" id="compare">
  <h2>Compare every dog park <span class="count">${list.length}</span></h2>
  <p class="group-note">Pulled from each park's listing. "Not listed" means we haven't confirmed it, not that it's missing.</p>
  <div class="table-wrap">
    <table class="compare">
      <thead><tr><th scope="col">Dog park</th><th scope="col">Hours</th><th scope="col">Small-dog area</th><th scope="col">Water</th><th scope="col">Shade</th><th scope="col">Entry</th></tr></thead>
      <tbody>
      ${rows.map((p) => {
        const f = dogParkFacts(p);
        const yn = (label, v) => `<td data-label="${label}" class="${v === "Yes" ? "yes" : "dim"}">${v}</td>`;
        return `<tr><th scope="row">${linkName(p)}<span class="dim">${esc(p.region)}, ${esc(islandBy[p.island].name)}</span></th><td data-label="Hours" class="hours">${esc(p.hours)}</td>${yn("Small dogs", f.small)}${yn("Water", f.water)}${yn("Shade", f.shade)}<td data-label="Entry">${f.entry}</td></tr>`;
      }).join("\n      ")}
      </tbody>
    </table>
  </div>
</section>`;
}
function dogParkQas(list) {
  const small = list.filter((p) => dogParkFacts(p).small === "Yes");
  const closures = list.filter((p) => dogParkFacts(p).closed);
  const paid = list.filter((p) => dogParkFacts(p).entry !== "Free");
  return [
    {
      q: "Are Hawaiʻi dog parks fenced?",
      a: `Yes. All ${list.length} dog parks on this map are fenced, and dogs must be leashed walking to and from the gate.`
    },
    {
      q: "Which dog parks have a separate area for small dogs?",
      a: `${small.length} of them: ${andList(small.map(linkName))}.`
    },
    {
      q: "Are dog parks closed for maintenance?",
      a: `Some are, usually one morning a week. ${closures.length} list a regular closure: ${andList(closures.map((p) => `${linkName(p)} (${esc(dogParkFacts(p).closed.replace(/^closed\s*/i, "").replace(/\s*for maintenance$/i, ""))})`))}. Check the listing before you go.`
    },
    {
      q: "Do Hawaiʻi dog parks cost money?",
      a: `Almost all are free. The exceptions: ${andList(paid.map((p) => `${linkName(p)} (${dogParkFacts(p).entry === "Day pass" ? "day pass from the front office" : "free member sign-up required"})`))}.`
    }
  ];
}
function categoryPage(cat) {
  const list = PARKS.filter((p) => p.category === cat.key);
  const trail = [
    { name: "Home", url: "/" },
    { name: cat.many, url: `/${cat.slug}/` }
  ];
  const byIsle = ISLANDS.map((i) => ({ i, items: list.filter((p) => p.island === i.key) })).filter(
    (g) => g.items.length
  );
  const missing = ISLANDS.filter((i) => !list.some((p) => p.island === i.key));

  const qas = [
    {
      q: cat.key === "dog-park" ? "How many off-leash dog parks are there in Hawaiʻi?"
        : cat.key === "patio" ? "How many dog-friendly restaurants are there in Hawaiʻi?"
        : `How many dog-friendly ${cat.many.toLowerCase()} are there in Hawaiʻi?`,
      a: `This map lists ${list.length} across ${byIsle.length} island${byIsle.length === 1 ? "" : "s"}: ${byIsle
        .map((g) => `${g.items.length} on ${g.i.name}`)
        .join(", ")}.`
    },
    cat.key === "patio"
      ? {
          q: "Why are there no dog-friendly patios on Hawaiʻi Island?",
          a: "Hawaiʻi County Code § 4-3-5 makes it unlawful to bring a dog to any establishment where food is sold or displayed, restaurants included, with only service and law-enforcement dogs exempt. The state Department of Health food-code change of 24 August 2025 that legalised dogs in outdoor dining areas is a food-safety rule and does not repeal a county animal-control ordinance. Individual businesses may welcome dogs anyway, but the county code still says otherwise."
        }
      : null,
    ...(cat.key === "dog-park" ? dogParkQas(list) : []),
    cat.key === "beach"
      ? {
          q: "Can dogs go on Hawaiʻi state park beaches?",
          a: "No. State-park beaches are closed to dogs on every island, leashed or not, service animals excepted. County beach rules vary enormously: Maui allows leashed dogs, Hawaiʻi Island bans them from county beach parks outright, Kauaʻi requires a permit, and Oʻahu allows them only at designated beaches."
        }
      : null
  ].filter(Boolean);

  const body = `
<h1>${esc(catH1[cat.key] || `Dog-Friendly ${cat.many} in Hawaiʻi`)}</h1>
<p class="lede">${catLede(cat, list, byIsle)}</p>
${jumpLinks([
  ...byIsle.map((g) => ({ href: `#${g.i.slug}`, label: g.i.name, n: g.items.length })),
  ...(cat.key === "dog-park" ? [{ href: "#compare", label: "Compare all" }] : [])
])}
${missing.length
      ? `<p class="note">Not currently listed on ${missing.map((m) => m.name).join(" or ")}${
          cat.key === "patio" ? "; see the question below for why." : "."
        }</p>`
      : ""}

${hubMap(list, `dog-friendly ${cat.many.toLowerCase()} in Hawaiʻi`, `/map/?cat=${cat.key}`)}

${cat.key === "dog-park" ? dogParkTable(list) : ""}

${byIsle
      .map(
        (g) => `<section class="hub-group" id="${g.i.slug}">
  <h2>${esc(cat.many)} on ${esc(g.i.name)} <span class="count">${g.items.length}</span></h2>
  <p class="group-note">${ISLAND_RULES[g.i.key].summary}</p>
  ${cat.key === "beach" && BEACH_ISLANDS.includes(g.i.key) ? `<p class="group-note"><a href="/${g.i.slug}/beaches/">${esc(g.i.name)} beaches by area: map, rules and FAQ →</a></p>` : ""}
  ${cardGrid(g.items)}
</section>`
      )
      .join("\n")}

${faqBlock(qas)}`;

  return page({
    title: cat.key === "dog-park"
      ? `Off-Leash Dog Parks in Hawaiʻi: All ${list.length}, by Island`
      : cat.key === "patio"
        ? `Dog-Friendly Restaurants in Hawaiʻi: ${list.length} Patios by Island`
        : cat.key === "trail"
          ? `Dog-Friendly Hikes & Trails in Hawaiʻi: ${list.length} by Island`
          : `Dog-Friendly ${cat.many} in Hawaiʻi: ${list.length} Spots by Island`,
    /* Dog parks and parks get "near me" searches ("dog park near me",
       "dog-friendly walks near me"), and their hub has a sort-by-distance
       button, so their descriptions lead with finding one near you. */
    description: noDash(clamp(
      cat.key === "dog-park"
        ? `Find an off-leash dog park near you. All ${list.length} in Hawaiʻi: ${byIsle
            .map((g) => `${g.i.name} (${g.items.length})`)
            .join(", ")}. Sort by distance, with hours and rules.`
        : cat.key === "park"
          ? `Find a dog-friendly park near you for a walk. ${list.length} in Hawaiʻi: ${byIsle
              .map((g) => `${g.i.name} (${g.items.length})`)
              .join(", ")}. Sort by distance, with leash rules.`
          : cat.key === "patio"
            ? `${list.length} restaurants, bars and cafes in Hawaiʻi with dog-friendly patios: ${byIsle
              .map((g) => `${g.i.name} (${g.items.length})`)
              .join(", ")}. Hours, rules and a map for each.`
          : cat.key === "trail"
            ? `${list.length} hiking trails in Hawaiʻi where dogs are allowed: ${byIsle
              .map((g) => `${g.i.name} (${g.items.length})`)
              .join(", ")}. Leash rules, conditions and a map for each.`
          : `${list.length} dog-friendly ${cat.many.toLowerCase()} in Hawaiʻi: ${byIsle
              .map((g) => `${g.i.name} (${g.items.length})`)
              .join(", ")}. Leash rules, hours and amenities for each, plus a map.`
    )),
    canonical: `/${cat.slug}/`,
    breadcrumb: crumbs(trail),
    scripts: HUB_SCRIPTS,
    jsonld: [
      breadcrumbLd(trail),
      faqLd(qas),
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: `Dog-friendly ${cat.many.toLowerCase()} in Hawaiʻi`,
        numberOfItems: list.length,
        itemListElement: list.map((p, i) => ({
          "@type": "ListItem",
          position: i + 1,
          url: ORIGIN + p._url,
          name: p.name
        }))
      }
    ],
    body
  });
}

/* ---------- Island beach pages (Oct 2026) ----------
   /beaches/ got 723 impressions and 3 clicks in 90 days: people search
   "north shore dog friendly beaches", not "Hawaiʻi". Only islands with enough
   beaches to make a real page get one; Kauaʻi (2) and Hawaiʻi Island (3) stay
   as sections of /beaches/. Regions get anchor ids (#north-shore). */
const BEACH_ISLANDS = ["Oahu", "Maui"];
function islandBeachPage(isle) {
  const list = PARKS.filter((p) => p.island === isle.key && p.category === "beach");
  const url = `/${isle.slug}/beaches/`;
  const trail = [
    { name: "Home", url: "/" },
    { name: isle.name, url: `/${isle.slug}/` },
    { name: "Beaches", url }
  ];
  const regions = {};
  for (const p of list) (regions[p.region || "Other"] ||= []).push(p);
  const groups = Object.entries(regions).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const flagged = list.filter((p) => p.uncertain).length;
  const top = groups.slice(0, 3).map(([r, items]) => `${r} (${items.length})`).join(", ");
  const qas = [
    { q: `Are dogs allowed on ${isle.name} beaches?`, a: ISLAND_RULES[isle.key].summary },
    { q: `Which ${isle.name} beaches allow dogs?`,
      a: `This map lists ${list.length} on ${isle.name}, grouped by area: ${groups.map(([r, items]) => `${r} (${items.length})`).join(", ")}. Each has its own page with the leash rule, hours and directions.` },
    flagged ? { q: `Why are some ${isle.name} beaches marked "verify before visiting"?`,
      a: `${flagged} of these allow dogs only on the wet sand below the high-tide line, or their rule couldn't be fully confirmed from an official list. Check posted signs when you arrive.` } : null,
    { q: "Can dogs go on Hawaiʻi state park beaches?",
      a: "No. State-park beaches are closed to dogs on every island, leashed or not, service animals excepted." }
  ].filter(Boolean);
  const body = `
<h1>Dog-Friendly Beaches on ${esc(isle.name)}</h1>
<p class="lede">${list.length} beaches on ${esc(isle.name)} where you can bring your dog, by area: ${groups.map(([r, items]) => `<a href="#${slugify(r)}">${esc(r)}</a> (${items.length})`).join(", ")}.</p>

${hubMap(list, `dog-friendly beaches on ${isle.name}`, `/map/?island=${encodeURIComponent(isle.key)}&cat=beach`)}

<section class="panel panel-dogs">
  <h2>The beach rule on ${esc(isle.name)}</h2>
  <p>${ISLAND_RULES[isle.key].summary}</p>
  <p><a href="/rules/">Full rules &amp; safety guide, island by island →</a></p>
</section>

${groups.map(([r, items]) => `<section class="hub-group" id="${slugify(r)}">
  <h2>${esc(r)} beaches <span class="count">${items.length}</span></h2>
  ${cardGrid(items)}
</section>`).join("\n")}

${faqBlock(qas)}

<section class="rules-note">
  <h2>More on ${esc(isle.name)}</h2>
  <p><a href="/${isle.slug}/">Every dog-friendly place on ${esc(isle.name)}</a> · <a href="/beaches/">Dog-friendly beaches on every island</a></p>
</section>`;
  return page({
    title: fitTitle(`Dog-Friendly Beaches on ${isle.name}: All ${list.length}, by Area`, `${isle.name} Dog-Friendly Beaches (${list.length})`),
    description: noDash(clamp(`${list.length} dog-friendly beaches on ${isle.name}, by area: ${top}. Leash rules, hours and a map for each.`)),
    canonical: url,
    breadcrumb: crumbs(trail),
    scripts: HUB_SCRIPTS,
    jsonld: [
      breadcrumbLd(trail),
      faqLd(qas),
      { "@context": "https://schema.org", "@type": "ItemList", name: `Dog-friendly beaches on ${isle.name}`,
        numberOfItems: list.length,
        itemListElement: list.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: ORIGIN + p._url, name: p.name })) }
    ],
    body
  });
}

/* ---------- Rules page ---------- */
function rulesPage() {
  const trail = [
    { name: "Home", url: "/" },
    { name: "Rules & safety", url: "/rules/" }
  ];
  const qas = [
    {
      q: "Can dogs go on beaches in Hawaiʻi?",
      a: "It depends entirely on which island and who owns the beach. State-park beaches are closed to dogs statewide. Among county beaches: Maui allows leashed dogs on a 10-foot lead, Oʻahu allows them only at specifically designated beaches, Kauaʻi requires a permit, and Hawaiʻi Island bans them from county beach parks outright even on a leash."
    },
    {
      q: "What is the leash law in Hawaiʻi?",
      a: "There is no single statewide leash length; each county sets its own: 8 feet on Oʻahu and Kauaʻi, 10 feet in Maui County, and 6 feet on Hawaiʻi Island (Hawaiʻi County Code § 4-4-29). National Park Service land also uses 6 feet. Where dogs are permitted at all, they must be leashed unless you are inside a fenced off-leash dog park. <a href=\"/rules/leash-laws/\">Compare every county</a>."
    },
    {
      q: "Are dogs allowed at Hawaiʻi restaurants?",
      a: "On outdoor patios, often yes. The state Department of Health changed the food code on 24 August 2025 to allow dogs in outdoor dining areas. But that is a food-safety rule and does not override county animal-control ordinances. Hawaiʻi County Code § 4-3-5 still makes it unlawful to bring a dog to any establishment where food is sold, which is why no Hawaiʻi Island patios are listed here."
    },
    {
      q: "Are there off-leash dog parks in Hawaiʻi?",
      a: `Yes, ${PARKS.filter((p) => p.type === "off-leash").length} on this map. Oʻahu and Maui run free county dog parks. Kauaʻi has a free county dog park in Wailua Homesteads and a free community park in Kīlauea, while the Humane Society park in Līhuʻe needs a day pass or membership.`
    },
    {
      q: "Do I need to worry about monk seals?",
      a: "Yes. Give Hawaiian monk seals, honu (green sea turtles) and nēnē a wide berth. A dog can seriously injure a seal pup, and a protective mother seal can badly injure your dog. All three are protected species."
    }
  ];

  const body = `
<h1>Dogs in Hawaiʻi: Rules &amp; Safety</h1>
<p class="lede">Every county sets its own rules, and they genuinely contradict each other: what's
fine on Maui can be an offence on Kauaʻi. Here's what carries across the whole state, and what
changes island by island.</p>
<nav class="jump" aria-label="Rules guides"><ul class="chips">
  ${ISLANDS.map((i) => `<li><a href="/rules/${i.slug}/">${i.name} rules</a></li>`).join("\n  ")}
  <li><a href="/rules/leash-laws/">Leash laws by county</a></li>
  <li><a href="/rules/bringing-your-dog-to-hawaii/">Bringing your dog to Hawaiʻi</a></li>
</ul></nav>

<section class="panel panel-warn">
  <h2>${icon("warning", 20, "fill")}Before you go</h2>
  <p><strong>Check on arrival.</strong> Rules, hours and access change without notice. Posted signs
  win over anything on this map.</p>
</section>

<section>
  <h2>Two rules apply everywhere in Hawaiʻi</h2>
  <ul class="prose-list">
    <li><strong>State-park beaches are closed to dogs</strong>, leashed or not, on every island.
      Service animals excepted. This quietly rules out many of the best-known beaches, whichever
      island you're on.</li>
    <li><strong>Give monk seals, honu and nēnē a wide berth.</strong> A dog can seriously injure a
      seal pup, and a protective mother seal can badly injure your dog.</li>
  </ul>
</section>

<section>
  <h2>Where dogs stand, island by island</h2>
  <div class="table-wrap">
    <table>
      <thead><tr><th scope="col">Island</th><th scope="col">County parks</th><th scope="col">County beaches</th></tr></thead>
      <tbody>
        <tr><th scope="row"><a href="/oahu/">Oʻahu</a></th><td>Designated parks only</td><td>Designated beaches only</td></tr>
        <tr><th scope="row"><a href="/maui/">Maui</a> · Molokaʻi · Lānaʻi</th><td>Leashed, 10 ft max</td><td>Leashed, 10 ft max</td></tr>
        <tr><th scope="row"><a href="/kauai/">Kauaʻi</a></th><td>Permit only</td><td>Permit only</td></tr>
        <tr><th scope="row"><a href="/hawaii-island/">Hawaiʻi Island</a></th><td>Leashed, 6 ft max</td><td><strong>Not permitted</strong></td></tr>
      </tbody>
    </table>
  </div>
  <p class="note">State parks and National Park Service land run their own rules: state parks are
  stricter (no dogs on beaches), NPS is often more permissive (leashed, six feet). Each entry says
  which applies.</p>
</section>

${ISLANDS.map(
    (i) => `<section class="hub-group" id="${i.slug}">
  <h2>${esc(i.name)}</h2>
  <p><strong>${ISLAND_RULES[i.key].summary}</strong></p>
  ${ISLAND_RULES[i.key].detail.map((d) => `<p>${d}</p>`).join("\n  ")}
  <p><a href="/${i.slug}/">Browse ${PARKS.filter((p) => p.island === i.key).length} dog-friendly places on ${esc(i.name)} →</a></p>
</section>`
  ).join("\n")}

<section>
  <h2>Stay aware</h2>
  <ul class="prose-list">
    <li>Sand, lava rock and pavement get hot enough to burn paws; test it with your hand first.</li>
    <li>Shorebreak and rip currents turn dangerous fast, even on calm-looking days.</li>
    <li>Some trails cross active hunting areas, so wear bright colours.</li>
    <li>Carry water for both of you. Shade is scarce, and so is cell signal.</li>
  </ul>
</section>

<section>
  <h2>Why Molokaʻi and Lānaʻi aren't listed</h2>
  <p>Both are Maui County, so the leash rules are the same permissive ones that apply on Maui;
  dogs are not banned there. They're left off for a practical reason: the Molokaʻi passenger ferry
  stopped running in 2016, so the only route is a small aircraft with 48 hours' notice, a required
  kennel, a combined pet-and-owner weight limit, and one pet per flight. There is effectively no
  way for a visitor to bring a dog. Lānaʻi separately has almost nothing to map: 98% of the island
  is privately owned, and its one beach park has been the subject of community efforts to reduce
  visitor numbers.</p>
</section>

${faqBlock(qas)}

<section id="sources">
  <h2>Data &amp; map sources</h2>
  <p>Every place on this map comes from an official designation or a verified published list,
  not a scrape or a guess. Entries with unclear or narrow rules are flagged
  <span class="tag tag-warn">Verify first</span> rather than presented as certain.</p>
  <ul class="prose-list">
    <li><a href="https://www.honolulu.gov/dpr/dog-parks/" target="_blank" rel="noopener">City &amp; County of Honolulu, Dept. of Parks &amp; Recreation</a>: Oʻahu on-leash park designations &amp; GIS park data</li>
    <li><a href="https://www.hawaiianhumane.org/dog-friendly-parks/" target="_blank" rel="noopener">Hawaiian Humane Society</a>: Oʻahu dog-friendly beach &amp; park lists</li>
    <li><a href="https://www.mauicounty.gov/119/Parks-Recreation" target="_blank" rel="noopener">Maui County Parks &amp; Recreation</a>: Maui's official off-leash dog parks</li>
    <li><a href="https://www.mauihumanesociety.org/beach-buddies-resource-page/" target="_blank" rel="noopener">Maui Humane Society</a>: Maui dog-friendly beach, park &amp; patio recommendations</li>
    <li><a href="https://dlnr.hawaii.gov/recreation/nah/" target="_blank" rel="noopener">Hawaiʻi Division of Forestry &amp; Wildlife (Nā Ala Hele)</a> &amp; <a href="https://dlnr.hawaii.gov/dsp/" target="_blank" rel="noopener">Division of State Parks</a>: trail &amp; state park dog policies</li>
    <li><a href="https://www.hawaiicounty.gov/departments/parks-and-recreation" target="_blank" rel="noopener">Hawaiʻi County Parks &amp; Recreation</a> &amp; <a href="https://geoportal.hawaii.gov/" target="_blank" rel="noopener">Hawaiʻi Statewide GIS</a>: Hawaiʻi Island park data &amp; the county leash ordinance</li>
    <li><a href="https://hihs.org/" target="_blank" rel="noopener">Hawaiʻi Island Humane Society</a>: the island's two public off-leash Bark Parks</li>
    <li><a href="https://www.nps.gov/puhe/" target="_blank" rel="noopener">National Park Service</a>: Puʻukoholā Heiau pet rules</li>
    <li><a href="https://www.kauai.gov/Government/Departments-Agencies/Parks-Recreation" target="_blank" rel="noopener">Kauaʻi County</a> &amp; <a href="https://kauaihumane.org/" target="_blank" rel="noopener">Kauaʻi Humane Society</a>: Kauaʻi park ordinances &amp; dog park info</li>
    <li><a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> &amp; <a href="https://maplibre.org/" target="_blank" rel="noopener">MapLibre GL JS</a>: map tiles &amp; rendering</li>
    <li><a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>: satellite imagery, hillshade &amp; bathymetry</li>
    <li><a href="https://commons.wikimedia.org/" target="_blank" rel="noopener">Wikimedia Commons</a>: place photos (public domain &amp; Creative Commons licensed)</li>
  </ul>
</section>`;

  return page({
    title: "Dogs in Hawaiʻi: Leash Laws, Beach Rules & Safety by Island",
    description:
      "Hawaiʻi's dog rules differ by county and genuinely contradict each other. Leash lengths, which beaches allow dogs, the statewide state-park ban, and the ordinances behind them.",
    canonical: "/rules/",
    breadcrumb: crumbs(trail),
    jsonld: [breadcrumbLd(trail), faqLd(qas)],
    body
  });
}

/* ---------- Rules guides (Dec 2026) ----------
   /rules/ was the site's best page in Search Console (15 of 96 November
   clicks) and people search the rule itself: "hawaii leash law", "can dogs go
   on beaches maui". These pages answer that directly, one per island plus a
   county comparison and an arrival guide. Every fact cites its source in
   RULE_SOURCES; nothing here is inferred. Checked Dec 2026. */
const RULE_SOURCES = {
  honLeash: { label: "Revised Ordinances of Honolulu, Ch. 7 Art. 4 (8 ft leash)", url: "https://www.honolulu.gov/dpr/wp-content/uploads/sites/34/2024/04/DOGS-IN-PUBLIC-PARKS.pdf" },
  honParks: { label: "City & County of Honolulu, Dept. of Parks & Recreation: dog parks", url: "https://www.honolulu.gov/dpr/dog-parks/" },
  honChip: { label: "Hawaiian Humane: Oʻahu dropped dog licenses for microchips (July 2020)", url: "https://hawaiianhumane.org/helpie_faq/do-i-have-to-also-get-a-license-for-my-dog-on-o%ca%bbahu/" },
  mauiLeash: { label: "Maui Humane Society: Maui County animal laws (10 ft leash)", url: "https://www.mauihumanesociety.org/services/maui-county-animal-laws/" },
  mauiLicense: { label: "Maui County: dog registration and licenses", url: "https://www.mauicounty.gov/2267/Dog-Registration-and-Licenses" },
  kauaiCode: { label: "Kauaʻi County Code, Chapter 22 (leash, dog parks)", url: "https://ecode360.com/KA4947" },
  kauaiChip: { label: "Kauaʻi Humane Society: microchips replaced county licenses (June 2021)", url: "https://kauaihumanesociety.salsalabs.org/june2021monthlynewsletter" },
  hawCode: { label: "Hawaiʻi County Code, Chapter 4 (§ 4-3-5, § 4-4-29)", url: "https://www.hawaiicounty.gov/home/showpublisheddocument?id=12" },
  hawLicense: { label: "Hawaiʻi County: dog licensing", url: "https://hawaiicounty.gov/departments/animal-control/dog-licensing" },
  statePets: { label: "Hawaiʻi Division of State Parks: park rules", url: "https://dlnr.hawaii.gov/dsp/park-rules/" },
  stateChip: { label: "Hawaiʻi Revised Statutes § 143-2 (license or microchip)", url: "https://data.capitol.hawaii.gov/hrscurrent/Vol03_Ch0121-0200D/HRS0143/HRS_0143-0002.htm" },
  doh: { label: "Hawaiʻi Dept. of Health: dogs in outdoor dining areas (Aug 24, 2025)", url: "https://health.hawaii.gov/san/files/2025/08/Outdoor-Dog-Dining-Handout.pdf" },
  aqs: { label: "Hawaiʻi Dept. of Agriculture: Animal Quarantine information", url: "https://dab.hawaii.gov/ai/aqs-info/" },
  aqsFaq: { label: "Hawaiʻi Dept. of Agriculture: 5 Day Or Less program FAQ", url: "https://dab.hawaii.gov/ai/?p=2001" },
  hipop: { label: "Hawaiʻi Pet Owner Portal (apply online)", url: "https://hipop.ais.hawaii.gov/" }
};
const PATIO_RULE = "Allowed on outdoor patios that choose to welcome dogs, under the state food-code change of August 24, 2025.";
const ISLAND_FACTS = {
  Oahu: {
    restaurantsShort: "Yes, where the restaurant allows it", idShort: "Microchip (no license since 2020)",
    leash: "8 feet", cite: "Revised Ordinances of Honolulu, Chapter 7",
    parks: "Only at the 72 parks on the City's designated on-leash list (expanded February 2026).",
    beaches: "Only at designated beach parks. At some, dogs are allowed only on wet sand below the high-tide line.",
    restaurants: PATIO_RULE,
    id: "Microchip required. Oʻahu stopped issuing dog licenses on July 1, 2020.",
    sources: ["honLeash", "honParks", "honChip", "doh"]
  },
  Maui: {
    restaurantsShort: "Yes, where the restaurant allows it", idShort: "License and microchip",
    leash: "10 feet", cite: "Maui County Code § 6.04.040",
    parks: "Leashed dogs are allowed in county parks.",
    beaches: "Leashed dogs are allowed on county beaches.",
    restaurants: PATIO_RULE,
    id: "County dog license (through the Maui Humane Society) plus a microchip.",
    sources: ["mauiLeash", "mauiLicense", "doh"]
  },
  Kauai: {
    restaurantsShort: "Yes, where the restaurant allows it", idShort: "Microchip (no license since 2021)",
    leash: "8 feet", cite: "Kauaʻi County Code, Chapter 22",
    parks: "Closed to dogs except the designated dog park at Wailua Homesteads (§ 22-18.3) and by permit.",
    beaches: "County beach parks are closed to dogs. The Ke Ala Hele Makalae coastal path allows leashed dogs.",
    restaurants: PATIO_RULE + " Kauaʻi has no county ban.",
    id: "Microchip required. Kauaʻi replaced dog licenses with microchips in June 2021.",
    sources: ["kauaiCode", "kauaiChip", "doh"]
  },
  "Hawaii Island": {
    restaurantsShort: "Not allowed (§ 4-3-5)", idShort: "License and microchip",
    leash: "6 feet", cite: "Hawaiʻi County Code § 4-4-29",
    parks: "Leashed dogs are allowed in county parks.",
    beaches: "Banned from every county beach park, even on a leash (§ 4-3-5).",
    restaurants: "Not allowed. § 4-3-5 bans dogs anywhere food is sold, including restaurant patios.",
    id: "County dog license every two years ($2.10 sterilized, $6.10 not) plus a microchip.",
    sources: ["hawCode", "hawLicense"]
  }
};
const sourceList = (keys) => `<ul class="prose-list source-list">${keys.map((k) => `<li><a href="${RULE_SOURCES[k].url}" target="_blank" rel="noopener">${esc(RULE_SOURCES[k].label)}</a></li>`).join("")}</ul>`;
const factRows = (f) => [
  ["Leash length", `${f.leash} maximum (${esc(f.cite)})`],
  ["County parks", esc(f.parks)],
  ["County beaches", esc(f.beaches)],
  ["Restaurant patios", esc(f.restaurants)],
  ["License or microchip", esc(f.id)],
  ["State parks", "Closed to dogs on beaches, in campgrounds, pavilions and swimming areas, on every island."]
];

function rulesIslandPage(isle) {
  const f = ISLAND_FACTS[isle.key];
  const rules = ISLAND_RULES[isle.key];
  const list = PARKS.filter((p) => p.island === isle.key);
  const dogParks = list.filter((p) => p.category === "dog-park").sort((a, b) => a.name.localeCompare(b.name));
  const url = `/rules/${isle.slug}/`;
  const trail = [{ name: "Home", url: "/" }, { name: "Rules & safety", url: "/rules/" }, { name: isle.name, url }];
  const beachesHref = BEACH_ISLANDS.includes(isle.key) ? `/${isle.slug}/beaches/` : `/${isle.slug}/#beaches`;
  const qas = [
    { q: `What is the leash law on ${isle.name}?`, a: `Dogs must be on a leash no longer than ${f.leash} in public places (${f.cite}), except inside a fenced off-leash dog park.` },
    { q: `Are dogs allowed on beaches on ${isle.name}?`, a: `${f.beaches} State-park beaches are closed to dogs on every island.` },
    { q: `Can I take my dog to restaurants on ${isle.name}?`, a: f.restaurants },
    { q: `Where can dogs go off leash on ${isle.name}?`, a: dogParks.length ? `Only inside a fenced dog park. ${isle.name} has ${dogParks.length}: ${andList(dogParks.map(linkName))}.` : `There are no public off-leash dog parks on ${isle.name}.` },
    { q: `Does my dog need a license on ${isle.name}?`, a: f.id }
  ];
  const body = `
<h1>Dog Rules on ${esc(isle.name)}</h1>
<p class="lede">${rules.summary}</p>

<section class="panel panel-dogs">
  <h2>${esc(isle.name)} at a glance</h2>
  <div class="table-wrap"><table class="facts">
    <tbody>${factRows(f).map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join("")}</tbody>
  </table></div>
</section>

<section>
  <h2>How it works on ${esc(isle.name)}</h2>
  ${rules.detail.map((d) => `<p>${d}</p>`).join("\n  ")}
</section>

<section class="hub-group">
  <h2>Find a spot on ${esc(isle.name)}</h2>
  <ul class="chips jump-list">
    <li><a href="/${isle.slug}/">All ${list.length} places</a></li>
    ${dogParks.length ? `<li><a href="/${isle.slug}/#dog-parks">Dog parks</a></li>` : ""}
    ${list.some((p) => p.category === "beach") ? `<li><a href="${beachesHref}">Beaches</a></li>` : ""}
    ${list.some((p) => p.category === "trail") ? `<li><a href="/${isle.slug}/#trails">Trails</a></li>` : ""}
    ${list.some((p) => p.category === "patio") ? `<li><a href="/${isle.slug}/#patios">Restaurant patios</a></li>` : ""}
  </ul>
</section>

${faqBlock(qas)}

<section class="rules-note">
  <h2>Sources</h2>
  <p>Checked December 2026. Posted signs on site always win over anything here.</p>
  ${sourceList([...f.sources, "statePets"])}
  <p><a href="/rules/leash-laws/">Compare all four counties</a> · ${ISLANDS.filter((i) => i.key !== isle.key).map((i) => `<a href="/rules/${i.slug}/">${i.name} rules</a>`).join(" · ")}</p>
</section>`;
  return page({
    title: fitTitle(`Dog Rules on ${isle.name}: Leash Law, Beaches & Parks`, `${isle.name} Dog Rules: Leash Law & Beaches`),
    description: noDash(clamp(`${isle.name} dog rules in plain English: ${f.leash} leash law, where dogs can go on beaches and in parks, dog parks, restaurant patios and license rules.`)),
    canonical: url,
    breadcrumb: crumbs(trail),
    jsonld: [breadcrumbLd(trail), faqLd(qas)],
    body
  });
}

function leashLawsPage() {
  const url = "/rules/leash-laws/";
  const trail = [{ name: "Home", url: "/" }, { name: "Rules & safety", url: "/rules/" }, { name: "Leash laws", url }];
  const cols = [["leash", "Max leash"], ["parks", "County parks"], ["beaches", "County beaches"], ["restaurantsShort", "Restaurant patios"], ["idShort", "License or microchip"]];
  const qas = [
    { q: "Is there a statewide leash law in Hawaiʻi?", a: "No. Each county writes its own. The maximum leash is 8 feet on Oʻahu and Kauaʻi, 10 feet in Maui County and 6 feet on Hawaiʻi Island." },
    { q: "Can I use a retractable leash in Hawaiʻi?", a: "Only if it stays within your county's maximum: 6 feet on Hawaiʻi Island, 8 feet on Oʻahu and Kauaʻi, 10 feet on Maui. Lock it at or under that length." },
    { q: "Do dogs need to be microchipped in Hawaiʻi?", a: "Yes. State law requires a license or microchip, and every county now requires a microchip. Maui County and Hawaiʻi County also still require a dog license." },
    { q: "Where can dogs be off leash in Hawaiʻi?", a: `Only inside fenced off-leash dog parks. This map lists ${PARKS.filter((p) => p.category === "dog-park").length}; see <a href="/dog-parks/">every dog park</a>.` }
  ];
  const body = `
<h1>Hawaiʻi Leash Laws by County</h1>
<p class="lede">Hawaiʻi has no statewide leash law. Each county sets its own leash length, and the rules for parks, beaches and restaurants change from island to island.</p>

<div class="table-wrap">
  <table class="compare law-table">
    <thead><tr><th scope="col">County</th>${cols.map(([, h]) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
    <tbody>
    ${ISLANDS.map((i) => {
      const f = ISLAND_FACTS[i.key];
      return `<tr><th scope="row"><a href="/rules/${i.slug}/">${i.name}</a><span class="dim">${esc(f.cite)}</span></th>${cols.map(([k, h]) => `<td data-label="${h}">${k === "leash" ? `<strong>${f.leash}</strong>` : esc(f[k])}</td>`).join("")}</tr>`;
    }).join("\n    ")}
    </tbody>
  </table>
</div>

<section>
  <h2>Rules that apply everywhere</h2>
  <ul class="prose-list">
    <li><strong>State parks:</strong> pets are not allowed on beaches, in campgrounds, pavilions, swimming areas or lodges in any Hawaiʻi state park.</li>
    <li><strong>Microchips:</strong> state law requires every dog to be licensed or microchipped, and all four counties now require a microchip.</li>
    <li><strong>Restaurants:</strong> since August 24, 2025, the state food code lets restaurants allow dogs in outdoor dining areas if they choose to. Hawaiʻi County's own code still bans dogs anywhere food is sold.</li>
    <li><strong>Off leash:</strong> only inside fenced off-leash dog parks, and dogs must be leashed walking to and from the gate.</li>
  </ul>
</section>

${faqBlock(qas)}

<section class="rules-note">
  <h2>Sources</h2>
  <p>Checked December 2026. Posted signs on site always win over anything here.</p>
  ${sourceList(["honLeash", "mauiLeash", "kauaiCode", "hawCode", "statePets", "stateChip", "doh"])}
</section>`;
  return page({
    title: "Hawaiʻi Dog Leash Laws by County: Lengths & Rules",
    description: noDash(clamp("Hawaiʻi has no statewide leash law. Compare all four counties: 8 ft on Oʻahu and Kauaʻi, 10 ft on Maui, 6 ft on Hawaiʻi Island, plus beach, park and restaurant rules.")),
    canonical: url,
    breadcrumb: crumbs(trail),
    jsonld: [breadcrumbLd(trail), faqLd(qas)],
    body
  });
}

function bringingDogPage() {
  const url = "/rules/bringing-your-dog-to-hawaii/";
  const trail = [{ name: "Home", url: "/" }, { name: "Rules & safety", url: "/rules/" }, { name: "Bringing your dog", url }];
  const qas = [
    { q: "Does my dog have to go into quarantine in Hawaiʻi?", a: "Not if you qualify for the state's 5 Day Or Less program. Dogs that meet every requirement can be released at the airport after inspection. Dogs that don't qualify can be held for up to 120 days." },
    { q: "How long does it take to qualify?", a: "Plan on several months. FAVN blood test results can take 1 to 2 months, and your dog must arrive at least 30 days after a passing test and at least 30 days after its most recent rabies vaccine." },
    { q: "How much does it cost to bring a dog to Hawaiʻi?", a: "State fees: $185 for direct airport release in Honolulu ($244 if documents arrive late), $244 for the 5 Day Or Less program, and $165 for a Neighbor Island Inspection Permit to land in Kona, Kahului or Līhuʻe. Vet visits, the blood test and airfare are extra." },
    { q: "Can my dog fly into Maui, Kauaʻi or Kona instead of Honolulu?", a: "Yes, with a Neighbor Island Inspection Permit and a prior booking with an approved local veterinarian. Documents are due at least 30 days ahead, instead of 10 for Honolulu." }
  ];
  const body = `
<h1>Bringing Your Dog to Hawaiʻi</h1>
<p class="lede">Hawaiʻi is rabies-free, so every arriving dog goes through the state's quarantine program. Done right, that means a short inspection at the airport and your dog walks out with you the same day.</p>

<section class="panel panel-warn">
  <h2>${icon("warning", 20, "fill")}Start months ahead</h2>
  <p>The blood test results alone can take 1 to 2 months, and your dog can't arrive until at least 30 days after a passing result. Arriving early can mean up to 120 days in quarantine.</p>
</section>

<section>
  <h2>What your dog needs</h2>
  <ol class="prose-list">
    <li><strong>A working microchip</strong>, scanned at every vet visit so it matches the paperwork.</li>
    <li><strong>Two rabies vaccinations</strong>, with original certificates for the two most recent.</li>
    <li><strong>A passing FAVN rabies blood test</strong> from an approved lab: Auburn University, the University of Missouri, or the DoD lab for military families. Kansas State's test is not accepted. Results can take 1 to 2 months.</li>
    <li><strong>A 30-day wait</strong> after the passing blood test and after the most recent rabies vaccine.</li>
    <li><strong>A health certificate</strong> from your vet, including the New World screwworm inspection statement the state now requires.</li>
    <li><strong>Your application and documents</strong> to the Animal Quarantine Station at least 10 days before arrival (30 days for Kona, Kahului or Līhuʻe). You can apply online through the <a href="${RULE_SOURCES.hipop.url}" target="_blank" rel="noopener">Hawaiʻi Pet Owner Portal</a>.</li>
  </ol>
</section>

<section>
  <h2>State fees</h2>
  <div class="table-wrap"><table class="facts">
    <tbody>
      <tr><th scope="row">Direct airport release, Honolulu</th><td>$185 ($244 if documents arrive late)</td></tr>
      <tr><th scope="row">5 Day Or Less program</th><td>$244</td></tr>
      <tr><th scope="row">Neighbor Island Inspection Permit (Kona, Kahului, Līhuʻe)</th><td>$165</td></tr>
      <tr><th scope="row">Arriving before your eligible date</th><td>$244 plus $14.30 per day early</td></tr>
    </tbody>
  </table></div>
  <p class="note">Fees per pet, from the Hawaiʻi Department of Agriculture. Vet visits, the blood test and airfare are separate.</p>
</section>

<section class="panel cta-panel">
  <h2>${icon("clock", 20)}A dated plan from first vet visit to flight day</h2>
  <p>I built <strong>PetReady Hawaiʻi</strong> to date every State step for you, from the first vet visit to the day it's safe to book your flight. The Animal Quarantine Station makes every decision.</p>
  <p><a class="btn btn-primary" href="https://petreadyhawaii.com/plan" target="_blank" rel="noopener">Build your free plan</a></p>
</section>

<section>
  <h2>Once you land</h2>
  <p>Every county sets its own leash and beach rules. Read the rules for the island you're staying on before your first walk:</p>
  <ul class="chips jump-list">${ISLANDS.map((i) => `<li><a href="/rules/${i.slug}/">${i.name}</a></li>`).join("")}</ul>
</section>

${faqBlock(qas)}

<section class="rules-note">
  <h2>Sources</h2>
  <p>Checked December 2026. Requirements change, so confirm with the Animal Quarantine Station before you book.</p>
  ${sourceList(["aqs", "aqsFaq", "hipop"])}
</section>`;
  return page({
    title: "Bringing a Dog to Hawaiʻi: Quarantine Rules & Fees",
    description: noDash(clamp("How to bring your dog to Hawaiʻi without quarantine: the 5 Day Or Less program, microchip, rabies shots, FAVN test, 30-day wait, deadlines and state fees.")),
    canonical: url,
    breadcrumb: crumbs(trail),
    jsonld: [breadcrumbLd(trail), faqLd(qas)],
    body
  });
}

/* ---------- Browse hub ---------- */

/* The crawl path. Every place page is reachable from an island hub, and every
   hub from here — so nothing depends on the sitemap alone to be discovered. */
function browsePage() {
  const trail = [
    { name: "Home", url: "/" },
    { name: "Browse", url: "/browse/" }
  ];
  const body = `
<h1>Browse Every Dog-Friendly Place in Hawaiʻi</h1>
<p class="lede">All ${PARKS.length} places on the map, by island and by type.</p>

<section class="hub-group">
  <h2>By island</h2>
  <ul class="grid grid-hub">
    ${ISLANDS.map((i) => {
      const n = PARKS.filter((p) => p.island === i.key).length;
      return `<li class="card"><a href="/${i.slug}/"><strong>${esc(i.name)}</strong><span class="card-meta">${n} places</span><span class="card-desc">${esc(clamp(stripTags(ISLAND_RULES[i.key].summary), 110))}</span></a></li>`;
    }).join("\n    ")}
  </ul>
</section>

<section class="hub-group">
  <h2>By type</h2>
  <ul class="grid grid-hub">
    ${CATEGORIES.map((c) => {
      const n = PARKS.filter((p) => p.category === c.key).length;
      return `<li class="card"><a href="/${c.slug}/"><strong>${esc(c.many)}</strong><span class="card-meta">${n} places</span></a></li>`;
    }).join("\n    ")}
  </ul>
</section>

${ISLANDS.map((i) => {
    const list = PARKS.filter((p) => p.island === i.key);
    return `<section class="hub-group">
  <h2>Every place on ${esc(i.name)} <span class="count">${list.length}</span></h2>
  <ul class="link-list">
    ${list.map((p) => `<li><a href="${p._url}">${esc(p.name)}</a> <span class="dim">${esc(p.region || "")}</span></li>`).join("\n    ")}
  </ul>
</section>`;
  }).join("\n")}`;

  return page({
    title: `Browse All ${PARKS.length} Dog-Friendly Places in Hawaiʻi`,
    description: `Every dog-friendly park, beach, trail and restaurant patio on the Hawaiʻi Dog Map: ${PARKS.length} verified places across Oʻahu, Maui, Kauaʻi and Hawaiʻi Island.`,
    canonical: "/browse/",
    breadcrumb: crumbs(trail),
    jsonld: [breadcrumbLd(trail)],
    body
  });
}

/* ---------- Write ---------- */
/* ---------- Home page: the section below the map ----------
   The map is one URL whose content is all written by JS, and everything
   crawlable on it used to sit inside panels marked `hidden`, so Google saw the
   H1 and "Loading 308 spots" and nothing else (Oct 2026 audit: 734
   impressions, 6 clicks). This is real HTML under the map, generated here so its
   counts can't drift from the data, and patched into index.html between the
   home-below markers. The map itself is untouched: it stays fixed on the first
   screen and this section slides up over it. */
const ISLAND_SHORT = {
  Oahu: "Dogs only at designated parks and beaches",
  Maui: "Leashed dogs welcome in county parks and on county beaches",
  Kauai: "County parks and beaches by permit only",
  "Hawaii Island": "Leashed in county parks, not on county beaches"
};
function homeSections() {
  const n = PARKS.length;
  const count = (f) => PARKS.filter(f).length;
  const catCounts = CATEGORIES.map((c) => ({ c, n: count((p) => p.category === c.key) }));
  const phrase = (c, k) => (c.key === "dog-park" ? `${k} off-leash dog parks` : c.key === "patio" ? `${k} restaurant patios` : `${k} ${c.many.toLowerCase()}`);
  const islands = ISLANDS.map((i) => {
    const list = PARKS.filter((p) => p.island === i.key);
    const top = CATEGORIES.map((c) => ({ c, k: list.filter((p) => p.category === c.key).length }))
      .filter((x) => x.k).sort((a, b) => b.k - a.k).slice(0, 3)
      .map((x) => `${x.k} ${(x.k === 1 ? x.c.one : x.c.many).toLowerCase()}`).join(" · ");
    return `<li><a class="hb-island" href="/${i.slug}/">
      <span class="hb-island-name">${i.name}</span>
      <span class="hb-island-count">${list.length} spots</span>
      <span class="hb-island-mix">${top}</span>
      <span class="hb-island-rule">${ISLAND_SHORT[i.key]}</span>
    </a></li>`;
  }).join("\n      ");
  const types = catCounts.map(({ c, n: k }) =>
    `<li><a class="hb-type" href="/${c.slug}/">${icon(c.key, 20)}<span>${c.many}</span><span class="hb-type-count">${k}</span></a></li>`
  ).join("\n      ");
  return { intro: `<h2>Find a dog-friendly spot in Hawaiʻi</h2>
    <p class="hb-lede">${n} places across four islands where your dog is welcome, each with its leash rule
      and a flag on anything not officially confirmed.</p>`, browse: `<h3>Browse by island</h3>
    <ul class="hb-islands">
      ${islands}
    </ul>

    <h3>Browse by type</h3>
    <ul class="hb-types">
      ${types}
    </ul>

    `, more: `<p class="hb-more"><a href="/rules/">Dog rules island by island</a><a href="/browse/">Every place, A to Z</a></p>` };
}

/* The section under the full map at /map/ (scrolls up over the map). */
function homeBelow() {
  const { intro, browse, more } = homeSections();
  return `<!-- home-below:start (generated by tools/build-pages.mjs; edit there) -->
  <div class="hb-inner">
    <button class="hb-back" type="button" id="back-to-map">${icon("map-trifold", 16)}Back to the map</button>
    ${intro}

    ${browse}${more}
  </div>
  <!-- home-below:end -->`;
}

/* ---------- Home page (/), Dec 2026 ----------
   The full map moved to /map/; the home page's job is getting someone to the
   right filtered view in one tap. Everything between the home-main markers in
   index.html is written here, so the counts and the preview map's points can't
   drift from the data. The <head> (title, meta, canonical, social tags and the
   old-link forwarding script) is hand-maintained in index.html. */
// The main chain's coastline, Niʻihau (west) to Cape Kumukahi (east), Kīlauea
// Point (north) to Ka Lae (south): the home preview frames the islands, not the pins.
const HOME_MAP_BOUNDS = "-160.26,18.91,-154.80,22.24";
const HOME_STARTS = [
  { href: "/map/?near=me", ic: "crosshair", label: "Near me", primary: true },
  { href: "/map/?type=dog-parks&leash=off", ic: "dog-park", label: "Off-leash dog parks" },
  { href: "/map/?type=beaches", ic: "beach", label: "Dog-friendly beaches" },
  { href: "/map/?type=trails", ic: "trail", label: "Trails" },
  { href: "/map/?type=patios", ic: "patio", label: "Restaurant patios" }
];
function homeMain() {
  const n = PARKS.length;
  const { browse, more } = homeSections();
  const pts = PARKS.map((p) => [p.lng, p.lat, p._url, p.name, p.type === "off-leash" ? 1 : 0]);
  const starts = HOME_STARTS.map((b) =>
    `<li><a class="qs${b.primary ? " qs-primary" : ""}" href="${b.href}">${icon(b.ic, 22)}<span>${b.label}</span></a></li>`
  ).join("\n      ");
  const isles = ISLANDS.map((i) =>
    `<li><a class="qs-island" href="/map/?island=${i.slug}">${i.name}</a></li>`
  ).join("\n      ");
  return `<!-- home-main:start (generated by tools/build-pages.mjs; edit there) -->
  <section class="home-hero">
    <h1>Find where your dog is welcome in Hawaiʻi</h1>
    <p class="lede"><span id="hero-count">${n}</span> dog parks, beaches, trails and patios across four islands. Every place lists its leash rule, hours and amenities, and any spot we haven't confirmed is flagged.</p>
  </section>

  <nav class="home-start" aria-label="Open the map filtered">
    <ul class="qs-grid">
      ${starts}
    </ul>
    <ul class="qs-islands" aria-label="Open the map on an island">
      ${isles}
    </ul>
  </nav>

  <section class="hub-map-wrap home-map" aria-label="Map of all ${n} dog-friendly places">
    <div class="hub-map" id="hub-map" data-bounds="${HOME_MAP_BOUNDS}" data-points="${esc(JSON.stringify(pts))}">
      <p class="hub-map-fallback">Loading the map…</p>
    </div>
    <div class="hub-tools">
      <a class="btn btn-primary" href="/map/">${icon("map-trifold", 18)}Open the full map</a>
    </div>
  </section>

  <section class="home-below home-static" aria-label="About and browse">
    <h3>About this map</h3>
    <p>I&rsquo;m Shauna, a dog mom and rescue volunteer on Oʻahu who also fosters. I couldn&rsquo;t
      find one good list of places to bring my dogs, so I built this map.</p>
    <p>Every county writes its own dog rules, and they often contradict each other. I check each
      place against the county code, the parks department or a published list, and anything I
      can&rsquo;t confirm is flagged
      <span class="tag tag-warn">${icon("warning", 13, "fill")}Verify before visiting</span>.</p>
    <p>Molokaʻi and L&#257;naʻi aren&rsquo;t included: with no passenger ferry, there&rsquo;s no
      practical way to bring a dog to either. <a href="/rules/#sources">Data &amp; map sources</a></p>

    ${browse}
    <a class="hb-island hb-guide" href="/rules/bringing-your-dog-to-hawaii/">
      <span class="hb-island-name">Bringing your dog to Hawaiʻi</span>
      <span class="hb-island-mix">Quarantine rules, paperwork and timelines for moving or visiting with your dog.</span>
    </a>

    ${more}
  </section>
  <!-- home-main:end -->`;
}

function write(rel, html) {
  const full = join(ROOT, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, html, "utf8");
}

// Generated directories are rebuilt from scratch, so a renamed or removed
// place can't leave a stale page behind that the sitemap no longer lists.
for (const dir of ["place", "browse", "rules", ...ISLANDS.map((i) => i.slug), ...CATEGORIES.map((c) => c.slug)]) {
  const full = join(ROOT, dir);
  if (existsSync(full)) rmSync(full, { recursive: true, force: true });
}

const urls = [];
const today = new Date().toISOString().slice(0, 10);

for (const p of PARKS) {
  write(`place/${p._slug}/index.html`, placePage(p));
  urls.push({ loc: p._url, pri: "0.7" });
}
for (const isle of ISLANDS) {
  write(`${isle.slug}/index.html`, islandPage(isle));
  urls.push({ loc: `/${isle.slug}/`, pri: "0.9" });
}
for (const cat of CATEGORIES) {
  write(`${cat.slug}/index.html`, categoryPage(cat));
  urls.push({ loc: `/${cat.slug}/`, pri: "0.9" });
}
for (const key of BEACH_ISLANDS) {
  const isle = islandBy[key];
  write(`${isle.slug}/beaches/index.html`, islandBeachPage(isle));
  urls.push({ loc: `/${isle.slug}/beaches/`, pri: "0.8" });
}
write("rules/index.html", rulesPage());
urls.push({ loc: "/rules/", pri: "0.9" });
for (const isle of ISLANDS) {
  write(`rules/${isle.slug}/index.html`, rulesIslandPage(isle));
  urls.push({ loc: `/rules/${isle.slug}/`, pri: "0.8" });
}
write("rules/leash-laws/index.html", leashLawsPage());
urls.push({ loc: "/rules/leash-laws/", pri: "0.8" });
write("rules/bringing-your-dog-to-hawaii/index.html", bringingDogPage());
urls.push({ loc: "/rules/bringing-your-dog-to-hawaii/", pri: "0.8" });
write("browse/index.html", browsePage());
urls.push({ loc: "/browse/", pri: "0.6" });

/* Sitemap — regenerated so it can never drift from what actually exists. */
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${ORIGIN}/</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>
  <url><loc>${ORIGIN}/map/</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.9</priority></url>
${urls
  .map(
    (u) =>
      `  <url><loc>${ORIGIN}${u.loc}</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>${u.pri}</priority></url>`
  )
  .join("\n")}
</urlset>
`;
writeFileSync(join(ROOT, "sitemap.xml"), sitemap, "utf8");

/* The map's own index.html carries the total in its static HTML: the header
   line, the filter bar count, the loading pill and the meta descriptions. JS
   overwrites the first two at runtime, but crawlers, link unfurlers and the
   first paint all see the static number, which used to be "0 spots". Synced
   here so it can't go stale when places are added. */
// Synced in both copies of the map app: the home page and /map/.
for (const idxFile of ["index.html", "map/index.html"]) {
  const idxPath = join(ROOT, idxFile);
  const n = PARKS.length;
  const before = readFileSync(idxPath, "utf8");
  const after = before
    .replace(/(id="result-count">)\d+(<)/, `$1${n}$2`)
    .replace(/(id="filters-count"> \()\d+(\)<)/, `$1${n}$2`)
    .replace(/(id="loading-count">)\d+(<)/, `$1${n}$2`)
    .replace(/Find \d+ verified dog-friendly places/g, `Find ${n} verified dog-friendly places`)
    .replace(/<!-- home-below:start[\s\S]*?<!-- home-below:end -->/, () => homeBelow())
    .replace(/<!-- home-main:start[\s\S]*?<!-- home-main:end -->/, () => homeMain());
  if (after !== before) writeFileSync(idxPath, after, "utf8");
}

console.log(`Generated ${PARKS.length} place pages, ${ISLANDS.length} island hubs, ${CATEGORIES.length} category hubs, rules + browse.`);
console.log(`sitemap.xml: ${urls.length + 1} URLs, lastmod ${today}`);
