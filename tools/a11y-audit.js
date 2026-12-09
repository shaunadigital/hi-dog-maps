/* Button and link contrast audit (WCAG 2.2 AA), Dec 2026.
 *
 * A Playwright snippet, not a Node script: run it with Playwright's
 * `page` (e.g. the Playwright MCP's run-code tool, or wrap it in a test).
 * Start the local server first: python3 -m http.server 4174
 * (It audits whichever localhost port the page is open on when it starts.)
 *
 * For every visible button, link, chip, card link and tile on each page type,
 * it forces rest / hover / focus-visible / active with the DevTools protocol
 * (no real mouse, so nothing else is hovered) and measures, from computed styles:
 *   - text contrast: every text node's colour against the real background
 *     behind it, resolved through translucent layers, gradients (worst stop),
 *     filter: brightness() and opacity. 4.5:1, or 3:1 for large text
 *     (24px+, or 18.66px+ bold) and for icon-only controls.
 *   - focus ring: outline or box-shadow ring, against what's behind the
 *     control. 3:1. "none" means focus-visible shows nothing.
 *   - border: against what's behind the control. 3:1 required on buttons,
 *     chips and tiles; reported for cards.
 *   - height, for 44px tap targets.
 * Transitions are switched off first so mid-transition colours aren't read.
 *
 * Returns { total, failing, groups, table }: failures grouped by element
 * type, state and reason, and one measured line per element type and state.
 */
async (page) => {
  // Audits whichever local server the page is on (to compare two builds,
  // open the other port first); otherwise the usual one.
  const here = page.url();
  const BASE = /^http:\/\/localhost:\d+/.test(here) ? new URL(here).origin : "http://localhost:4174";
  const PASSES = [
    { path: "/", w: 1280 }, { path: "/", w: 390 },
    { path: "/oahu/", w: 1280 }, { path: "/beaches/", w: 390 },
    { path: "/maui/beaches/", w: 1280 },
    { path: "/place/ala-wai-dog-park/", w: 1280 }, { path: "/place/ala-wai-dog-park/", w: 390 },
    { path: "/rules/", w: 1280 }, { path: "/rules/oahu/", w: 390 },
    { path: "/browse/", w: 1280 }, { path: "/browse/", w: 390 },
    // The map app: place panel + open filter sheet, list view, rules guide;
    // light and dark (styles.css has a prefers-color-scheme: dark block).
    ...["light", "dark"].flatMap((scheme) => [
      { path: "/map/?place=ala-wai-dog-park", w: 1280, scheme },
      { path: "/map/", w: 1280, scheme, setup: "sheet" },
      { path: "/map/", w: 390, scheme, setup: "sheet" },
      { path: "/map/", w: 768, scheme, setup: "sheet" },
      { path: "/map/", w: 1280, scheme, setup: "list" },
      { path: "/map/", w: 1280, scheme, setup: "guide" },
      { path: "/map/?island=oahu", w: 390, scheme, setup: "strip" },
    ]),
  ];
  const STATES = [[], ["hover"], ["focus", "focus-visible"], ["hover", "active"]];
  const NAMES = ["rest", "hover", "focus-visible", "active"];

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");

  const rows = [];
  for (const pass of PASSES) {
    // Leave the page before switching colour scheme: the map reloads itself
    // on a scheme change, which would abort the next navigation.
    await page.goto("about:blank");
    await page.emulateMedia({ colorScheme: pass.scheme || "light" });
    await page.setViewportSize({ width: pass.w, height: pass.w < 500 ? 844 : 800 });
    await cdp.send("Network.clearBrowserCache");
    for (let tries = 0; ; tries++) {
      try { await page.goto(BASE + pass.path, { waitUntil: "domcontentloaded" }); break; }
      catch (e) { if (tries > 2) throw e; await page.waitForTimeout(1000); }
    }
    if (pass.path.startsWith("/map/")) {
      await page.waitForFunction(() => document.getElementById("map-loading")?.hidden === true, null, { timeout: 20000 });
      await page.waitForTimeout(1200);
      if (pass.setup === "sheet") await page.click("#filters-toggle");
      if (pass.setup === "list") await page.click('[data-view="list"]');
      if (pass.setup === "guide") await page.click("#guide-trigger");
      if (pass.setup === "strip") await page.waitForTimeout(1500);
    } else {
      await page.waitForTimeout(400);
    }
    await page.mouse.move(0, 0);
    await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });

    // Tag one representative of each element type that is actually visible.
    const count = await page.evaluate(() => {
      const SEL = 'a[href], button, [role="button"], summary, input[type="submit"], input[type="button"], input[type="search"], input[type="text"], input[type="email"], select, textarea';
      const seen = new Set();
      let n = 0;
      document.querySelectorAll(SEL).forEach((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (r.width < 2 || r.height < 2 || cs.visibility === "hidden" || el.closest("[hidden]")) return;
        if (el.closest(".maplibregl-canvas-container, .maplibregl-marker")) return;
        const cls = (e) => (e && e.classList ? [...e.classList].filter((c) => !/^is-|^has-/.test(c)).sort().join(".") : "");
        const sig = el.tagName.toLowerCase() + "." + cls(el) + (el.matches(".active, [aria-pressed=true]") ? ":on" : "") +
          " < " + cls(el.parentElement) + " < " + cls(el.parentElement && el.parentElement.parentElement);
        if (seen.has(sig)) return;
        seen.add(sig);
        el.setAttribute("data-ax", String(n++));
        el.setAttribute("data-ax-sig", sig);
      });
      return n;
    });
    const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
    const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "[data-ax]" });

    for (let s = 0; s < STATES.length; s++) {
      for (const nodeId of nodeIds) await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: STATES[s] });
      const res = await page.evaluate(measureAll);
      for (const r of res) rows.push({ page: pass.path + (pass.setup ? " [" + pass.setup + "]" : ""), w: pass.w, scheme: pass.scheme || "light", state: NAMES[s], ...r });
    }
    for (const nodeId of nodeIds) await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
    void count;
  }
  await page.emulateMedia({ colorScheme: "light" });

  const failures = rows.filter((r) => !r.textOk || (r.state === "focus-visible" && !r.ringOk) || (r.isControl && r.border != null && r.border < 3) || (r.isControl && r.h < 44));
  // Failures grouped by element type, state and reason, one line each.
  const groups = {};
  for (const r of failures) {
    const why = [
      !r.textOk && `text ${r.text} < ${r.need} (${r.fg} on ${r.bg})`,
      r.state === "focus-visible" && !r.ringOk && `ring: ${r.ring}`,
      r.isControl && r.border != null && r.border < 3 && `border ${r.border}`,
      r.isControl && r.h < 44 && `height ${r.h}px`,
    ].filter(Boolean).join("; ");
    const k = r.sig.split(" < ")[0] + " | " + r.scheme + " | " + r.state + " | " + why;
    if (!groups[k]) groups[k] = `"${r.label}" on ${r.page} @${r.w}`;
  }
  // One line per element type, scheme and state (first page it appears on),
  // for the before/after table: text ratio | focus ring | border | tap height.
  const table = {};
  for (const r of rows) {
    const k = r.sig.split(" < ")[0] + " | " + r.scheme + " | " + r.state;
    if (!table[k]) table[k] = `${r.text ?? "-"} | ${r.ring} | ${r.border ?? "-"} | ${r.h}px | "${r.label}" ${r.page} @${r.w}`;
  }
  return {
    total: rows.length, failing: failures.length,
    groups: Object.entries(groups).map(([k, v]) => k + " | " + v),
    table: Object.entries(table).map(([k, v]) => k + " | " + v),
  };

  /* ---------- runs in the page ---------- */
  function measureAll() {
    const parse = (str) => {
      const m = String(str).match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    };
    const stops = (img) => (img && img !== "none" ? (img.match(/rgba?\([^)]+\)/g) || []).map(parse) : []);
    const over = (top, bot) => {
      const a = top[3];
      return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1];
    };
    const mix = (a, b, t) => [a[0] * t + b[0] * (1 - t), a[1] * t + b[1] * (1 - t), a[2] * t + b[2] * (1 - t), 1];
    const bright = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3]];
    const lum = (c) => {
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const brightness = (cs) => { const m = cs.filter.match(/brightness\(([\d.]+)\)/); return m ? +m[1] : 1; };

    // All opaque colours that can sit behind `el` (several when a gradient
    // is involved), with filter and opacity applied. `from` lets the caller
    // start at the element itself or at its parent.
    function backgrounds(el) {
      const chain = [];
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) chain.push(n);
      // layers top-down: each is a list of candidate colours
      const layers = [];
      for (const n of chain) {
        const cs = getComputedStyle(n);
        const g = stops(cs.backgroundImage);
        if (g.length) layers.push({ node: n, colors: g });
        const bc = parse(cs.backgroundColor);
        if (bc && bc[3] > 0) layers.push({ node: n, colors: [bc] });
        if (layers.length && layers[layers.length - 1].colors.every((c) => c[3] >= 1)) break;
      }
      let cands = [[255, 255, 255, 1]];
      for (let i = layers.length - 1; i >= 0; i--) {
        const L = layers[i];
        const next = [];
        for (const c of cands) for (const t of L.colors) next.push(over(t, c));
        cands = next.slice(0, 16);
        const cs = getComputedStyle(L.node);
        const f = brightness(cs);
        if (f !== 1 && (i === 0 || layers[i - 1].node !== L.node)) cands = cands.map((c) => bright(c, f));
      }
      return cands;
    }
    function backdrop(el) { return el.parentElement ? backgrounds(el.parentElement) : [[255, 255, 255, 1]]; }
    // Opacity on the element or an ancestor fades it toward what's behind.
    function opacityOf(el) {
      let o = 1, node = null;
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        const v = +getComputedStyle(n).opacity;
        if (v < 1) { o *= v; node = node || n; }
      }
      return { o, node };
    }
    function textNodesOf(el) {
      const out = [];
      const walk = (n) => {
        if (n.nodeType === 1) {
          const cs = getComputedStyle(n);
          if (cs.display === "none" || cs.visibility === "hidden") return;
          if ([...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) out.push(n);
          [...n.children].forEach(walk);
        }
      };
      walk(el);
      return out;
    }

    const res = [];
    document.querySelectorAll("[data-ax]").forEach((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const texts = textNodesOf(el);
      let worst = null;
      // Disabled controls are exempt (WCAG 1.4.3). A control with no text and
      // no inline SVG draws its icon as a background image: nothing to measure.
      const iconless = !texts.length && !el.querySelector("svg");
      const targets = el.disabled ? [] : texts.length ? texts : iconless ? [] : [el];
      for (const t of targets) {
        const tcs = getComputedStyle(t);
        let fg = parse(tcs.color);
        let bgs = backgrounds(t);
        const f = brightness(cs);
        if (f !== 1) fg = bright(fg, f);
        const op = opacityOf(t);
        const behind = op.node ? backdrop(op.node)[0] : null;
        for (let bg of bgs) {
          let fgc = over(fg, bg);
          if (op.o < 1) { fgc = mix(fgc, behind, op.o); bg = mix(bg, behind, op.o); }
          const ratioV = ratio(fgc, bg);
          const size = parseFloat(tcs.fontSize), wt = +tcs.fontWeight;
          const large = !texts.length || size >= 24 || (size >= 18.66 && wt >= 700);
          const need = large ? 3 : 4.5;
          if (!worst || ratioV / need < worst.r / worst.need) worst = { r: ratioV, need, fg: fgc, bg, size };
        }
      }
      // Focus ring
      let ring = null;
      if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) {
        if (cs.outlineStyle === "auto") ring = { kind: "browser default", r: 3 };
        else {
          const oc = parse(cs.outlineColor);
          if (oc && oc[3] > 0) ring = { kind: "outline", r: Math.min(...backdrop(el).map((b) => ratio(over(oc, b), b))) };
        }
      }
      if (!ring && cs.boxShadow && cs.boxShadow !== "none") {
        const m = cs.boxShadow.match(/rgba?\([^)]+\)\s+0px\s+0px\s+0px\s+([\d.]+)px/);
        if (m && parseFloat(m[1]) >= 2) {
          const sc = parse(cs.boxShadow);
          ring = { kind: "shadow ring", r: Math.min(...backdrop(el).map((b) => ratio(over(sc, b), b))) };
        }
      }
      // Border
      let border = null;
      const bw = parseFloat(cs.borderTopWidth);
      const bc = parse(cs.borderTopColor);
      if (bw > 0 && bc && bc[3] > 0) border = Math.min(...backdrop(el).map((b) => ratio(over(bc, b), b)));
      const isControl = el.matches(".btn, .chip, .qs, .qs-island, .site-nav-cta, .hb-back, .guide-trigger, input, select, textarea, button:not(.maplibregl-ctrl button):not(.strip-card):not(.list-card)");
      const hex = (c) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
      res.push({
        sig: el.getAttribute("data-ax-sig"),
        label: (el.getAttribute("aria-label") || el.textContent || el.value || "").trim().replace(/\s+/g, " ").slice(0, 40),
        text: worst ? +worst.r.toFixed(2) : null,
        need: worst ? worst.need : null,
        fg: worst ? hex(worst.fg) : null,
        bg: worst ? hex(worst.bg) : null,
        textOk: !worst || worst.r >= worst.need - 0.005,
        ring: ring ? ring.kind + " " + ring.r.toFixed(2) : "none",
        ringOk: !!ring && ring.r >= 3 - 0.005,
        border: border == null ? null : +border.toFixed(2),
        isControl,
        // Tap target: the layout box (not shrunk by a press animation's
        // transform), or the invisible ::after hit box if larger.
        h: Math.round(Math.max(el.offsetHeight || r.height, parseFloat(getComputedStyle(el, "::after").height) || 0)),
      });
    });
    return res;
  }
}
