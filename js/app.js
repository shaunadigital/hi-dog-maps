/* Hawaii Dog Map — native MapLibre GL implementation */
(function () {
  "use strict";

  const CATEGORY_LABEL = {
    "dog-park": "Dog park",
    "park": "Park",
    "beach": "Beach",
    "trail": "Trail",
    "patio": "Patio"
  };

  // Place-type icon, from the shared set in js/icons.js (Phosphor plus three
  // drawn to match). Solid by default: these mostly sit on coloured tiles
  // (pins, list dots, strip thumbnails, the panel's fallback hero), where an
  // outline breaks up at 13 to 14 px. The colour comes from the wrapper.
  function catIcon(cat, size, color, weight) {
    return '<span class="cat-ic" style="color:' + (color || "#fff") + '">' +
      hdmIcon(cat, size, weight || "fill") + "</span>";
  }

  /* Night mode follows the device setting. Read once at load: the style is
     built from these values, so a mid-session switch reloads the style (see
     the matchMedia listener near the bottom). */
  const DARK_QUERY = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const DARK = !!(DARK_QUERY && DARK_QUERY.matches);
  if (DARK) document.documentElement.classList.add("map-dark");

  /* Brand palette for the custom vector style. The night palette keeps the
     same relationships (warm land, teal water, muted green) at low value,
     rather than inverting, so it still reads as the same chart after dark. */
  const MAP_COLORS = DARK ? {
    land: "#1d2a2f",
    water: "#12313b",
    green: "#1f3a30",
    building: "#26343a",
    road: "#33464e",
    roadCasing: "#1a262b",
    label: "#c9d6dc",
    labelHalo: "#0e181c"
  } : {
    land: "#f4ecdc",
    water: "#a7dbe2",
    green: "#cfe8cd",
    building: "#e9e0cf",
    road: "#ffffff",
    roadCasing: "#e6dcc8",
    label: "#3f4b5b",
    labelHalo: "#ffffff"
  };

  /* Zoom at which the seafloor relief has fully faded and the map is back to
     the flat brand water. Shared by the raster's opacity ramp and the water
     fill's alpha ramp — the two are complements and MUST stay in step, or
     you get either a double-darkened ocean or a see-through one. */
  const BATHY_FADE = { start: 9.5, end: 11.5 };

  /* Water fill, as a zoom expression rather than a flat colour.
     Below BATHY_FADE.start it's a translucent brand tint laid OVER the
     bathymetry raster, so the reef shelves and the Maui Nui platform read
     through it in brand colours instead of Esri's slate blue. By .end the
     raster is gone and this is the original opaque #a7dbe2, so nothing changes
     at the street zooms where depth is irrelevant. */
  const WATER_FILL = ["interpolate", ["linear"], ["zoom"],
    BATHY_FADE.start, DARK ? "rgba(10, 38, 48, 0.55)" : "rgba(146, 205, 216, 0.45)",
    BATHY_FADE.end, MAP_COLORS.water];

  // Font used for map-canvas labels (must exist in the glyph server).
  // Swap here once Urbanist glyph tiles are hosted; see --font-map-label in CSS.
  // Note this one is NOT ours to pick freely: it has to be a fontstack the tile
  // server publishes, so the map's own place labels stay Noto Sans regardless of
  // what the UI uses. Noto covers the ʻokina, so island names still render right.
  const MAP_LABEL_FONT = ["Noto Sans Regular"];

  /* Recolor an OpenMapTiles-schema style (OpenFreeMap) into the brand palette. */
  function brandStyle(style) {
    (style.layers || []).forEach(function (ly) {
      const id = ly.id || "";
      const sl = ly["source-layer"] || "";
      ly.paint = ly.paint || {};
      // Sea names are ours below ISLAND_LABEL_FADE.gone (CHANNEL_LABELS, with
      // the ʻokina; the tiles spell them without). Hand over to the tile
      // labels after that. Here, not in the symbol branch: these ids contain
      // "water", so the water branch below would claim them first.
      if (ly.type === "symbol" && sl === "water_name") {
        ly.minzoom = Math.max(ly.minzoom || 0, 9.4);
      }
      if (ly.type === "background") {
        ly.paint["background-color"] = MAP_COLORS.land;
      } else if (sl === "water" || /water|ocean|sea|bay/i.test(id)) {
        // Fill gets the zoom-ramped tint (see WATER_FILL); the outline stays a
        // flat colour, since a translucent line over its own translucent fill
        // double-darkens into a visible seam along every coastline.
        if (ly.type === "fill") ly.paint["fill-color"] = WATER_FILL;
        if (ly.type === "line") ly.paint["line-color"] = MAP_COLORS.water;
      } else if (sl === "waterway") {
        if (ly.type === "line") ly.paint["line-color"] = MAP_COLORS.water;
      } else if (sl === "landcover" || sl === "park" ||
                 /wood|forest|grass|park|landcover|wetland|cemetery|golf|pitch|garden|scrub/i.test(id)) {
        if (ly.type === "fill") {
          ly.paint["fill-color"] = MAP_COLORS.green;
          // The `park` source-layer carries marine protected areas as well as
          // land parks, and Papahānaumokuākea is an enormous one sitting in open
          // ocean north-west of Kauaʻi. It draws ABOVE the bathymetry raster and
          // BELOW the water fill, so it was invisible only because that fill
          // used to be opaque — the moment WATER_FILL went translucent for the
          // bathymetry, it surfaced as a big green blob in the empty Pacific,
          // most obvious at full zoom-out.
          // Fading it across the same range the bathymetry uses keeps the two in
          // step and costs nothing real: at these zooms an individual park
          // polygon isn't legible anyway, and the islands still get their green
          // from the landcover layers, which draw above the water fill.
          if (sl === "park") {
            ly.paint["fill-opacity"] = ["interpolate", ["linear"], ["zoom"],
              BATHY_FADE.start, 0,
              BATHY_FADE.end, 1];
          }
        }
      } else if (sl === "building" || /building/i.test(id)) {
        if (ly.type === "fill") {
          ly.paint["fill-color"] = MAP_COLORS.building;
          ly.paint["fill-outline-color"] = MAP_COLORS.roadCasing;
        }
      } else if (sl === "transportation" || /road|street|highway|motorway|bridge|tunnel/i.test(id)) {
        if (ly.type === "line") {
          ly.paint["line-color"] = /casing|outline/i.test(id) ? MAP_COLORS.roadCasing : MAP_COLORS.road;
        }
      } else if (ly.type === "symbol") {
        ly.paint["text-color"] = MAP_COLORS.label;
        ly.paint["text-halo-color"] = MAP_COLORS.labelHalo;
        ly.paint["text-halo-width"] = 1.4;      } else if (DARK && ly.type === "fill") {
        // Anything the rules above don't name (residential and industrial
        // landuse, airports, piers) keeps Positron's near-white fill, which
        // shows up as glaring patches on the night map. Fold it into the land.
        ly.paint["fill-color"] = MAP_COLORS.building;
      }
    });
    return style;
  }

  /* Add shaded relief + satellite into the initial style.
     Uses Esri's CORS-enabled raster hillshade (the free terrarium DEM has no CORS,
     so WebGL can't use it for true terrain/hillshade/contours without an API key). */
  function augmentStyle(style) {
    brandStyle(style);
    style.sources = style.sources || {};

    /* Seafloor relief. At the zooms this map opens on, ~80% of the frame is
       ocean, and a flat fill wastes all of it — this puts the reef shelves,
       the submerged Maui Nui platform (Maui/Molokaʻi/Lānaʻi/Kahoʻolawe are one
       drowned landmass) and the Hawaiian Ridge into that space.
       Esri's ocean basemap, same free CORS-enabled, no-key family as the
       hillshade below it. Note the {z}/{y}/{x} order — Esri, not XYZ. */
    style.sources.bathymetry = {
      type: "raster",
      tiles: ["https://services.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 12,
      attribution: "Bathymetry &copy; Esri, GEBCO, NOAA"
    };
    // Directly above the background so every vector layer — landcover, roads,
    // buildings, hillshade, labels — still draws on top of it. The raster
    // carries its own rendering of the land, which is why it has to fade out
    // (below) rather than sit under the map permanently.
    let bgIdx = 0;
    for (let i = 0; i < style.layers.length; i++) {
      if (style.layers[i].type === "background") { bgIdx = i + 1; break; }
    }
    style.layers.splice(bgIdx, 0, {
      id: "bathymetry",
      type: "raster",
      source: "bathymetry",
      // Layer maxzoom, not just source maxzoom: without it MapLibre keeps
      // fetching (overzoomed) ocean tiles at street level for a layer that is
      // fully transparent by then.
      maxzoom: BATHY_FADE.end + 0.5,
      paint: {
        "raster-opacity": ["interpolate", ["linear"], ["zoom"],
          BATHY_FADE.start, 0.92,
          BATHY_FADE.end, 0],
        // Contrast, NOT hue-rotate/desaturation. The raster paints land as well
        // as sea, so anything that drains its colour drains the islands too —
        // an earlier hue-rotate left Oʻahu as a grey smudge barely separable
        // from the water. Contrast pushes the two ends apart instead: land is
        // the bright end and deep ocean the dark end, so it brightens the
        // islands and deepens the trenches in one move.
        "raster-contrast": 0.18,
        "raster-saturation": DARK ? -0.25 : -0.08,
        // Night: cap the brightness so the reef shelves glow faintly instead
        // of the daytime chart sitting under a dark UI.
        "raster-brightness-max": DARK ? 0.42 : 1
      }
    });

    /* Coastline. The raster's own land/sea edge is soft, and laying a
       translucent water tint over it softens it further — at island-overview
       zoom the shorelines went mushy without this. A crisp coast is also just
       what a printed chart has, so it earns its place twice. Fades back as the
       bathymetry does, leaving the untouched vector coastline at street zoom. */
    const waterIdx = style.layers.findIndex(function (ly) { return ly.id === "water"; });
    if (waterIdx !== -1) {
      const waterSrc = style.layers[waterIdx].source;
      style.layers.splice(waterIdx + 1, 0, {
        id: "coastline",
        type: "line",
        source: waterSrc,
        "source-layer": "water",
        filter: ["match", ["geometry-type"], ["MultiPolygon", "Polygon"], true, false],
        paint: {
          "line-color": DARK ? "#3f8396" : "#4f8fa3",
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.7, 9, 1.2, 12, 1.6],
          "line-opacity": ["interpolate", ["linear"], ["zoom"],
            5, 0.85,
            BATHY_FADE.end, 0.28]
        }
      });

      /* Shallow-water glow and chart water lines, drawn UNDER the crisp
         coastline on the sea side of it.
         They come from their own coastline file (js/hawaii-coast.json: the
         Census 1:500k state outline, main islands only, simplified to ~25 m),
         NOT from the tiled `water` polygons. Tiles cut the ocean into squares,
         and any line offset from those polygons traces the cut edges as
         straight seams across the sea; a polygon outline also rings every
         inland pond. The rings in the file are clockwise, so the right-hand
         side (positive line-offset) is the sea. */
      style.sources.coast = { type: "geojson", data: "/js/hawaii-coast.json?v=2" };
      const coastLine = function (id, paint) {
        return { id: id, type: "line", source: "coast", layout: { "line-join": "round" }, paint: paint };
      };
      // Full strength to `a`, gone by `b`: these belong to the chart zooms,
      // not to a street map of a harbour, where the file's 25 m simplification
      // would also start to show.
      const fadeOut = function (a, b, op) { return ["interpolate", ["linear"], ["zoom"], a, op, b, 0]; };
      const lineInk = DARK ? "#4c9bb0" : "#3f8aa0";
      const extra = [
        // Turquoise reef shallows hugging every shore: a wide, heavily blurred
        // band pushed out from the coast.
        coastLine("shallows-glow", {
          "line-color": DARK ? "#2a8a94" : "#6fe0dc",
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 7, 9, 16, 12, 24],
          "line-blur": ["interpolate", ["linear"], ["zoom"], 5, 6, 9, 12, 12, 18],
          "line-offset": ["interpolate", ["linear"], ["zoom"], 5, 3, 9, 7, 12, 11],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, DARK ? 0.42 : 0.7, 10.5, DARK ? 0.34 : 0.55, 12.5, 0]
        }),
        // Water lines: the concentric echoes of the shore that hand-drawn
        // charts use, each fainter and further out.
        coastLine("waterline-1", {
          "line-color": lineInk, "line-width": 0.8,
          "line-offset": ["interpolate", ["linear"], ["zoom"], 5, 4, 10, 6],
          "line-opacity": fadeOut(10, 12, DARK ? 0.45 : 0.4)
        }),
        coastLine("waterline-2", {
          "line-color": lineInk, "line-width": 0.7,
          "line-offset": ["interpolate", ["linear"], ["zoom"], 5, 8, 10, 12],
          "line-opacity": fadeOut(10, 12, DARK ? 0.28 : 0.24)
        }),
        coastLine("waterline-3", {
          "line-color": lineInk, "line-width": 0.6,
          "line-offset": ["interpolate", ["linear"], ["zoom"], 5, 13, 10, 19],
          "line-opacity": fadeOut(10, 12, DARK ? 0.16 : 0.13)
        })
      ];
      style.layers.splice.apply(style.layers, [waterIdx + 1, 0].concat(extra));
    }

    style.sources.hillshade = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Hillshade/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 16,
      attribution: "Hillshade &copy; Esri"
    };
    // Insert relief above land/water fills but beneath the first symbol (label) layer.
    let firstSymbol = style.layers.length;
    for (let i = 0; i < style.layers.length; i++) {
      if (style.layers[i].type === "symbol") { firstSymbol = i; break; }
    }
    style.layers.splice(firstSymbol, 0, {
      id: "hillshade",
      type: "raster",
      source: "hillshade",
      paint: {
        // Held back while the bathymetry is up: that raster already carries its
        // own relief shading, and stacking this on top at full strength was
        // what turned the islands muddy. Returns to the original 0.28 exactly
        // as the bathymetry finishes fading out.
        "raster-opacity": ["interpolate", ["linear"], ["zoom"],
          BATHY_FADE.start, 0.12,
          BATHY_FADE.end, DARK ? 0.22 : 0.28],
        "raster-saturation": -1,
        "raster-brightness-max": DARK ? 0.35 : 1
      }
    });

    style.sources.satellite = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics"
    };
    style.layers.push({ id: "satellite", type: "raster", source: "satellite", layout: { visibility: "none" } });
    return style;
  }

  function rasterFallbackStyle() {
    return {
      version: 8,
      glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      sources: {
        carto: {
          type: "raster",
          tiles: ["https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png",
                  "https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png"],
          tileSize: 256,
          attribution: '&copy; OpenStreetMap &copy; CARTO'
        },
        satellite: {
          type: "raster",
          tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
          tileSize: 256, maxzoom: 19, attribution: "Imagery &copy; Esri"
        }
      },
      layers: [
        { id: "carto", type: "raster", source: "carto" },
        { id: "satellite", type: "raster", source: "satellite", layout: { visibility: "none" } }
      ]
    };
  }

  /* ---------- State + features ---------- */
  const state = { filterType: "all", filterCat: "all", openNow: false, query: "", queryRaw: "", userLoc: null };
  // "Open now" (Dec 2026): js/hours.js reads the free-text hours; places it can't read are left out, not guessed.
  const openNow = function (p) { return window.HDMHours ? HDMHours.isOpenNow(p) : null; };
  const openBtn = document.getElementById("filter-open");

  // Folds macrons and the ʻokina out of both sides, so "kaneohe" finds
  // "Kāneʻohe" and "puuhonua" finds "Puʻuhonua": almost nobody types the
  // diacritics, and the data carries them on nearly every place name.
  function foldText(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[ʻʼ‘’']/g, "")
      .toLowerCase();
  }
  const ISLAND_ALIASES = { Oahu: "oahu honolulu", Maui: "maui", Kauai: "kauai", "Hawaii Island": "big island hawaii" };
  const hayCache = new WeakMap();
  function haystack(p) {
    let h = hayCache.get(p);
    if (!h) {
      h = foldText(p.name + " " + (p.region || "") + " " + (p.island || "") + " " +
        (ISLAND_ALIASES[p.island] || "") + " " + (p.address || "") + " " +
        (CATEGORY_LABEL[p.category] || "") + " " + p.category);
      h = " " + h.replace(/[^a-z0-9]+/g, " ");
      hayCache.set(p, h);
    }
    return h;
  }
  // Every word must match the START of a word somewhere, in any order:
  // "ewa beach park" finds "ʻEwa Beach Community Park" without needing the
  // exact phrase, and "ewa" no longer matches the middle of "Leeward".
  function matchesQuery(p) {
    if (!state.query) return true;
    const h = haystack(p);
    return state.query.replace(/[^a-z0-9]+/g, " ").trim().split(" ").every(function (w) {
      return h.indexOf(" " + w) !== -1;
    });
  }

  function passesFilters(p) {
    const typeOk = state.filterType === "all" || p.type === state.filterType;
    const catOk = state.filterCat === "all" || p.category === state.filterCat;
    const openOk = !state.openNow || openNow(p) === true;
    return typeOk && catOk && openOk && matchesQuery(p);
  }

  function visibleParks() { return PARKS.filter(passesFilters); }

  function featureFor(p, idx) {
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      properties: {
        idx: idx, name: p.name, type: p.type, category: p.category,
        region: p.region || "", uncertain: p.uncertain ? 1 : 0
      }
    };
  }

  function currentFeatures() {
    const feats = [];
    PARKS.forEach(function (p, idx) { if (passesFilters(p)) feats.push(featureFor(p, idx)); });
    return { type: "FeatureCollection", features: feats };
  }

  /* ---------- Map ---------- */
  let map = null;
  let geolocateCtrl = null;
  const countEl = document.getElementById("result-count");

  function buildMap(style) {
    map = new maplibregl.Map({
      container: "map",
      style: style,
      // Rough midpoint of the four covered islands (O'ahu/Maui/Kaua'i/Hawai'i
      // Island) — fitAll() jumps to the real fitted view on load anyway, this
      // just keeps the very first frame (before data loads) reasonable. Nudged
      // south-east and zoomed out when Hawai'i Island was added.
      center: [-157.0, 20.6],
      zoom: 7.0,
      // Floor the zoom-out. Past this there is only empty Pacific that will
      // never fill in. (Pin pile-up used to be the other half of this reason;
      // clustering handles that now, but the empty-ocean half still stands.)
      //
      // Must stay BELOW the zoom that fits all four islands, which depends on
      // viewport width — MapLibre's world is 512 * 2^zoom px, and the chain
      // spans 4.75° of longitude. Measured live against the 289-place bounds:
      // 5.33 at 320px, 5.53 at 360px, 5.60 at 375px, 5.76 at 414px, 6.89 at
      // 1280px. 320px portrait is the binding case at 5.33, so this sits just
      // under it. It used to be 6 — derived from a 256px-tile formula, a full
      // zoom level too high — which silently clamped fitAll on EVERY phone and
      // cropped Kaua'i and Hawai'i Island out of the default view. Anything
      // above 5.33 brings that back. No maxBounds on purpose: that one creates
      // invisible walls, and would clamp panning for someone whose geolocate
      // puts them on the mainland.
      minZoom: 5.3,
      pitch: 20,
      bearing: 0,
      maxPitch: 72,
      attributionControl: false,
      dragRotate: true
    });
    // Attribution is deliberately SHORT. The nine data-source credits that used
    // to live here now sit on /rules/#sources, in full and linked — a county
    // parks list or a Humane Society beach guide is public-record data, not a
    // licensed tile layer that has to be stamped on the map. The tile and
    // imagery credits below still appear automatically: those come from each
    // source's own `attribution` field and ARE a licence condition.
    const attribCtrl = new maplibregl.AttributionControl({
      compact: true,
      customAttribution:
        'Dog data: <a href="/rules/#sources">county parks, Humane Societies &amp; DLNR</a>'
    });
    map.addControl(attribCtrl, "bottom-right");
    // MapLibre's compact attribution ships EXPANDED — it adds
    // `maplibregl-compact-show` on init and only drops it on first map
    // interaction. That was invisible while the three-row filter panel covered
    // the bottom of the screen; with the collapsed bar it's 144px of text
    // sitting over the map on load. Start it collapsed instead.
    const collapseAttrib = function () {
      const el = document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
      if (el) el.classList.remove("maplibregl-compact-show");
    };
    collapseAttrib();
    map.once("load", collapseAttrib);
    map.once("idle", collapseAttrib);
    // Zoom + geolocate stack top-right so the bottom stays free for filters.
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    const geolocate = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      showUserHeading: true
    });
    map.addControl(geolocate, "top-right");
    geolocate.on("trackuserlocationstart", function () { track("near-me", { page: "map" }); });
    geolocateCtrl = geolocate;
    // Any fix (from ?near=me or the button) sorts the list nearest-first.
    geolocate.on("geolocate", function (pos) {
      const first = !state.userLoc;
      state.userLoc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      // The camera is on the visitor now, so an ?island= start no longer applies.
      if (first) { initialIsland = null; renderListView(); syncUrl(); }
      // ?near=me: replace the control's street-level zoom, once, with a view
      // of the visitor plus the nearest matches. The locate button itself is
      // untouched: pressing it later still centres and follows as before.
      if (nearMeFitPending) { nearMeFitPending = false; fitNearMe(state.userLoc); }
    });
    // Run setup once — 'load' can be missed if the first render is gated (e.g. the
    // container wasn't laid out / compositing yet), so 'idle' + a poll are fallbacks.
    let setupDone = false;
    function ready() {
      if (setupDone) return;
      setupDone = true;
      onMapLoad();
    }
    map.on("load", ready);
    map.on("idle", ready);
    // Fallback for embeds that gate the initial render: once the style is up,
    // force a resize/repaint, run setup, then nudge the marker sync.
    let tries = 0;
    const poll = setInterval(function () {
      tries++;
      try {
        if (map.isStyleLoaded()) {
          map.resize();
          ready();
          map.triggerRepaint();
          clearInterval(poll);
          setTimeout(function () {
            // The 1px nudge forces a first render in panes that gate it, but any
            // camera call cancels an animation in flight: it used to stop the
            // /?place= fly-in a quarter of the way, leaving the panel open over
            // a map that never arrived. Skip the nudge while the camera moves.
            try {
              map.resize();
              if (!map.isMoving()) map.panBy([1, 1], { duration: 0 });
              syncMarkers();
              map.triggerRepaint();
            } catch (e) {}
          }, 250);
        }
      } catch (e) {}
      if (tries > 40) clearInterval(poll);
    }, 250);
  }

  function onMapLoad() {
    // Sky / atmosphere (no DEM needed)
    try {
      map.setSky(DARK ? {
        "sky-color": "#0b1a24",
        "sky-horizon-blend": 0.6,
        "horizon-color": "#1b2f38",
        "horizon-fog-blend": 0.6,
        "fog-color": "#14252c",
        "fog-ground-blend": 0.4
      } : {
        "sky-color": "#8fc7e8",
        "sky-horizon-blend": 0.6,
        "horizon-color": "#eaf4f2",
        "horizon-fog-blend": 0.6,
        "fog-color": "#e9f2ee",
        "fog-ground-blend": 0.4
      });
    } catch (e) {}

    // Location points, clustered. Zoomed out, 289 individual pins overlap into
    // an unreadable smudge (and O'ahu's 152 are the worst of it), so nearby
    // places collapse into one counted bubble until you zoom past
    // CLUSTER_MAX_ZOOM, at which point every pin is drawn individually again.
    //
    // clusterProperties tallies the off-leash share so the bubble can carry the
    // same green/blue meaning the individual pins do (see clusterEl()) — without
    // it a cluster would be a colourless dot that throws away the one attribute
    // the map is actually about.
    map.addSource("points", {
      type: "geojson",
      data: currentFeatures(),
      cluster: true,
      clusterRadius: CLUSTER_RADIUS,
      clusterMaxZoom: CLUSTER_MAX_ZOOM,
      clusterProperties: {
        offleash: ["+", ["case", ["==", ["get", "type"], "off-leash"], 1, 0]]
      }
    });
    // Invisible hit layer so the source loads + is queryable via querySourceFeatures.
    map.addLayer({ id: "points-hit", type: "circle", source: "points",
      paint: { "circle-radius": 0, "circle-opacity": 0 } });

    addIslandLabels();
    map.on("render", syncMarkers);
    map.on("idle", syncMarkers);
    map.on("moveend", syncMarkers);
    map.on("moveend", onMoveEndStrip);
    refresh();
    fitInitial(true);
    syncMarkers();
    // After fitAll, so the deep link's flyTo isn't immediately overwritten by
    // the all-islands jump.
    openFromQuery();
    // ?near=me: ask for the visitor's location once the map is up. The control
    // centres on it and the geolocate handler sorts the list. Declining just
    // leaves the normal view. A ?place= link wins: its fly-in is the point.
    if (wantNearMe && !hasPlaceParam()) {
      nearMeFitPending = true;
      try { geolocateCtrl.trigger(); } catch (e) { nearMeFitPending = false; }
    }
    // Pins paint on the next frame or two; drop the loading pill once the map
    // settles, with a timer as the backstop for panes that never fire idle.
    map.once("idle", hideLoading);
    setTimeout(hideLoading, 1500);
  }

  const loadingEl = document.getElementById("map-loading");
  function hideLoading() {
    if (!loadingEl || loadingEl.classList.contains("is-done")) return;
    loadingEl.classList.add("is-done");
    setTimeout(function () { loadingEl.hidden = true; }, 400);
  }

  // Forwarded to js/track.js, which is a no-op until analytics is configured.
  function track(name, data) {
    try { if (window.hdmTrack) window.hdmTrack(name, data); } catch (e) {}
  }

  /* ---------- Island name labels ---------- */
  /* Big letterspaced island names over the overview view, the way a printed
     chart names a landmass. These are HTML markers rather than a symbol layer
     on purpose: canvas labels can only use a fontstack the tile server
     publishes (see MAP_LABEL_FONT), which pins every label on the map to Noto
     Sans — so the one piece of type that most sets the map's character was the
     one piece we couldn't set. As HTML they're Urbanist like the rest of the UI.
     Only the four covered islands are named; Molokaʻi and Lānaʻi are
     deliberately out of the dataset (see CLAUDE.md) and naming them would
     imply coverage that isn't there.
     Positions sit off-centre from each island's centroid, which is where the
     cluster bubbles land — they're added before any pin so they stay behind
     them in DOM order either way. */
  const ISLAND_LABELS = [
    { name: "Kauaʻi", lng: -159.53, lat: 21.90 },
    { name: "Oʻahu", lng: -158.02, lat: 21.30 },
    { name: "Maui", lng: -156.45, lat: 20.65 },
    { name: "Hawaiʻi Island", lng: -155.60, lat: 19.20 }
  ];
  // Full strength at the zooms that show whole islands; gone by the time you're
  // looking at a neighbourhood, where a 13px island name is just clutter.
  const ISLAND_LABEL_FADE = { full: 8.2, gone: 9.4 };
  const islandLabelEls = [];

  /* The three big channels between the covered islands, in italic chart
     lettering, so the open water between them names a place too. Only the
     wide ones: the narrow Maui Nui channels (Pailolo, ʻAuʻau, Kalohi,
     Kealaikahiki) would sit on top of the Maui cluster at these zooms. */
  const CHANNEL_LABELS = [
    { name: "Kaʻieʻie Waho Channel", lng: -158.80, lat: 21.66, rot: -14 },
    { name: "Kaʻiwi Channel", lng: -157.50, lat: 21.22, rot: 0 },
    { name: "ʻAlenuihāhā Channel", lng: -156.12, lat: 20.43, rot: -38 }
  ];

  function addIslandLabels() {
    ISLAND_LABELS.forEach(function (isle) {
      const el = document.createElement("div");
      el.className = "island-label";
      el.textContent = isle.name;
      islandLabelEls.push(el);
      new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([isle.lng, isle.lat])
        .addTo(map);
    });
    CHANNEL_LABELS.forEach(function (ch) {
      const el = document.createElement("div");
      el.className = "channel-label";
      // Rotation lives on an inner span: MapLibre owns the marker element's
      // own transform (that is how it positions it).
      el.innerHTML = '<span style="transform:rotate(' + ch.rot + 'deg)">' + escapeHtml(ch.name) + "</span>";
      islandLabelEls.push(el);
      new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([ch.lng, ch.lat])
        .addTo(map);
    });
    updateIslandLabels();
    map.on("zoom", updateIslandLabels);
  }

  function updateIslandLabels() {
    const z = map.getZoom();
    const span = ISLAND_LABEL_FADE.gone - ISLAND_LABEL_FADE.full;
    const o = z <= ISLAND_LABEL_FADE.full ? 1
      : (z >= ISLAND_LABEL_FADE.gone ? 0 : (ISLAND_LABEL_FADE.gone - z) / span);
    for (let i = 0; i < islandLabelEls.length; i++) {
      islandLabelEls[i].style.opacity = o;
    }
  }

  /* ---------- HTML marker sync (pins + clusters) ---------- */
  // Grouping radius in screen pixels. A pin is 36px wide, so 60 means two
  // bubbles never touch — smaller values leave overlapping pairs behind at the
  // island-wide zooms this exists to clean up.
  const CLUSTER_RADIUS = 60;
  // Above this zoom nothing is grouped. ~14 is street level: by then the pins
  // are genuinely distinguishable places you'd walk between, and grouping them
  // would hide the one thing you zoomed in to see.
  const CLUSTER_MAX_ZOOM = 13;

  const markers = {};
  let markersOnScreen = {};

  /* The marker silhouette: an actual paw print rather than the generic map
     teardrop. Four toes over a big pad, and the pad is sized to still hold the
     category line-icon — dropping that to get the shape would have traded real
     information (dog park vs beach vs trail) for decoration.
     `paint-order="stroke"` puts the white keyline UNDER the fill, so only its
     outer half shows: one clean outline around the whole print, plus the gaps
     between the toes that make it read as a paw rather than a blob.
     Gradients live in one <defs> in index.html, referenced by id — 289 markers
     each carrying their own gradient definition would be 289 redundant defs. */
  const PAW_SVG =
    '<svg class="paw-shape" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">' +
      '<g stroke="#fff" stroke-width="2.4" paint-order="stroke">' +
        '<ellipse cx="7.2" cy="16.2" rx="4.5" ry="5.8" transform="rotate(-22 7.2 16.2)"/>' +
        '<ellipse cx="15.7" cy="8.9" rx="4.7" ry="6.1" transform="rotate(-8 15.7 8.9)"/>' +
        '<ellipse cx="24.3" cy="8.9" rx="4.7" ry="6.1" transform="rotate(8 24.3 8.9)"/>' +
        '<ellipse cx="32.8" cy="16.2" rx="4.5" ry="5.8" transform="rotate(22 32.8 16.2)"/>' +
        '<path d="M20 19c8 0 14 5.4 14 11.6 0 5.6-5 8.6-9.7 6.9-2.7-1-5.9-1-8.6 0C11 39.2 6 36.2 6 30.6 6 24.4 12 19 20 19Z"/>' +
      "</g></svg>";

  function pinEl(props) {
    const park = PARKS[props.idx];
    const cls = props.type === "off-leash" ? "paw-marker-offleash" : "paw-marker-leashed";
    const el = document.createElement("div");
    el.className = "map-pin" + (props.idx === selectedIdx ? " is-selected" : "");
    el.innerHTML =
      '<span class="pin-pulse" aria-hidden="true"></span>' +
      '<div class="paw-marker ' + cls + '">' + PAW_SVG +
        '<span class="paw-icon">' + catIcon(props.category, 14) + "</span></div>" +
      '<div class="marker-tip">' + escapeHtml(props.name) + "</div>";
    el.addEventListener("click", function (e) {
      e.stopPropagation();
      // Phones with the card strip up: a tap picks the place and brings its
      // card into view (the Google Maps pattern); the card opens the details.
      // Everywhere else a pin opens the panel directly, as before.
      if (stripActive()) { selectFromPin(props.idx); return; }
      openModal(park);
    });
    return el;
  }

  /* ---------- Selected place ---------- */
  // One place at a time is "selected": the one whose panel is open, or whose
  // card is centred in the strip. Its pin grows and gets a pulsing ring so
  // the map shows which place you are reading about.
  let selectedIdx = null;
  function setSelected(idx) {
    if (selectedIdx === idx) return;
    const prev = selectedIdx != null && markers["p" + selectedIdx];
    if (prev) {
      prev.getElement().classList.remove("is-selected");
      prev.getElement().style.zIndex = "";
    }
    selectedIdx = idx;
    const cur = idx != null && markers["p" + idx];
    if (cur) {
      cur.getElement().classList.add("is-selected");
      cur.getElement().style.zIndex = "10";
    }
  }

  /* A grouped bubble standing in for `point_count` nearby places. The ring is a
     conic gradient split by the off-leash share, so the cluster keeps the same
     colour language as the pins it replaced — a mostly-green bubble is a
     mostly-off-leash area at a glance, before you zoom in at all. */
  function clusterEl(props, coords) {
    const count = props.point_count;
    const offleash = props.offleash || 0;
    const pct = count ? Math.round((offleash / count) * 100) : 0;
    const size = count < 10 ? "cluster-sm" : (count < 50 ? "cluster-md" : "cluster-lg");
    const el = document.createElement("div");
    el.className = "cluster-pin " + size;
    // Three toe beans over the bubble turn the count into a paw print, the
    // same mark as the pins, so the zoomed-out map is unmistakably this site.
    el.innerHTML =
      '<span class="cluster-toes" aria-hidden="true"><i></i><i></i><i></i></span>' +
      '<div class="cluster-ring" style="--offleash-pct:' + pct + '%">' +
        '<div class="cluster-body">' + (props.point_count_abbreviated || count) + "</div>" +
      "</div>" +
      '<div class="marker-tip">' + count + " places · " + offleash + " off-leash</div>";
    el.addEventListener("click", function (e) {
      e.stopPropagation();
      zoomToCluster(props.cluster_id, coords);
    });
    return el;
  }

  /* Clicking a cluster zooms exactly far enough to break it apart — one step,
     not a guess. */
  function zoomToCluster(clusterId, coords) {
    const src = map.getSource("points");
    if (!src) return;
    const guess = function () { return map.getZoom() + 2; };
    const go = function (zoom) {
      if (typeof zoom !== "number" || !isFinite(zoom)) zoom = guess();
      // Never overshoot: for near-coincident places supercluster reports an
      // expansion zoom up in the high teens, which would slam the camera from
      // island view to rooftop in one tap. One step past CLUSTER_MAX_ZOOM
      // already guarantees the group is fully broken up, since nothing is
      // clustered at all beyond that.
      map.easeTo({ center: coords, zoom: Math.min(zoom, CLUSTER_MAX_ZOOM + 1), duration: 600 });
    };
    // Promise-based in MapLibre v4, and it round-trips to the worker, so it can
    // reject. A tapped bubble that doesn't move the camera reads as a broken
    // map, so every failure path still zooms — two levels in splits most
    // groups, and anything it doesn't split can just be tapped again.
    try {
      Promise.resolve(src.getClusterExpansionZoom(clusterId))
        .then(go)
        .catch(function () { go(guess()); });
    } catch (e) {
      go(guess());
    }
  }

  function syncMarkers() {
    if (!map.isSourceLoaded("points")) return;
    const newMarkers = {};
    const features = map.querySourceFeatures("points");
    for (let i = 0; i < features.length; i++) {
      const props = features[i].properties;
      let id, marker;
      if (props.cluster) {
        // A cluster has no fixed real-world home, so unlike a pin it does take
        // its position from the (tile-quantized) feature geometry. Set once at
        // creation — a cluster_id identifies one group at one zoom, so it never
        // needs re-positioning and never picks up the frame-to-frame jitter.
        id = "c" + props.cluster_id;
        marker = markers[id];
        if (!marker) {
          const coords = features[i].geometry.coordinates;
          marker = markers[id] = new maplibregl.Marker({ element: clusterEl(props, coords), anchor: "center" })
            .setLngLat(coords);
        }
      } else {
        // Pins never move — anchor once to the EXACT data coordinate.
        // (querySourceFeatures geometry is tile-quantized and jitters frame to frame.)
        id = "p" + props.idx;
        marker = markers[id];
        if (!marker) {
          const park = PARKS[props.idx];
          marker = markers[id] = new maplibregl.Marker({ element: pinEl(props), anchor: "bottom" })
            .setLngLat([park.lng, park.lat]);
          if (props.idx === selectedIdx) marker.getElement().style.zIndex = "10";
        }
      }
      newMarkers[id] = marker;
      if (!markersOnScreen[id]) marker.addTo(map);
    }
    for (const id in markersOnScreen) {
      if (!newMarkers[id]) {
        markersOnScreen[id].remove();
        // Pins are a fixed set of 289, so caching them all is bounded and worth
        // it. Clusters are not: there's a different grouping at every zoom and
        // every filter combination, so keeping them would pile up detached
        // nodes for the whole session. Drop them and rebuild on demand.
        if (id.charAt(0) === "c") delete markers[id];
      }
    }
    markersOnScreen = newMarkers;
  }

  function clearClusterMarkers() {
    for (const id in markersOnScreen) {
      if (id.charAt(0) !== "c") continue;
      markersOnScreen[id].remove();
      delete markersOnScreen[id];
      delete markers[id];
    }
  }

  function fitAll(animate) {
    const fc = currentFeatures();
    if (!map || !fc.features.length) return;
    const b = new maplibregl.LngLatBounds();
    fc.features.forEach(function (f) { b.extend(f.geometry.coordinates); });
    applyCamera(cameraForPadded(b), animate);
  }

  /* Mercator y of a latitude, in degrees — the projected span is what a fit is
     actually limited by, not the raw latitude span. */
  function mercY(lat) {
    return (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2));
  }

  /* How many zoom levels of VERTICAL slack fitting `b` would leave — i.e. how
     much taller the frame is than the bounds need. Positive means width binds
     and the leftover height shows as empty ocean above and below.
     Measured: 375x812 portrait leaves 1.42; 1280x800 desktop leaves -0.38
     (height binds, no slack at all). */
  function verticalSlack(b) {
    const pad = padding();
    const availW = Math.max(1, window.innerWidth - pad.left - pad.right);
    const availH = Math.max(1, window.innerHeight - pad.top - pad.bottom);
    const lngSpan = Math.max(1e-6, b.getEast() - b.getWest());
    const mercSpan = Math.max(1e-6, mercY(b.getNorth()) - mercY(b.getSouth()));
    return Math.log2((availH / mercSpan) / (availW / lngSpan));
  }

  /* The view the map opens on.
     A portrait phone cannot show all four islands AND fill the frame — the
     chain is 1.44:1 (wide and shallow) against a 0.46:1 viewport, so width
     binds at z5.60 while the height would allow z7.02. That 1.4-level gap is
     dead ocean, and no amount of padding recovers it (zeroing the side padding
     buys 0.2).
     So on shapes where the gap is large, open on Oʻahu instead: it holds 152 of
     the 289 places, sits mid-chain so zooming out reveals its neighbours in
     both directions, and fills the frame. Anywhere with the aspect ratio to
     show all four — desktop, landscape, tablets — still does.
     This is a default view, NOT the island picker CLAUDE.md rejects: there's no
     switcher UI, and one pinch out still returns the whole continuous map. */
  /* Chosen against measured shapes, not guessed — it's a slack threshold rather
     than a width breakpoint so it tracks the actual emptiness, and a short phone
     (where the frame isn't very empty) correctly keeps all four:
       iPhone 14 portrait  390x844   slack 1.43  ->  Oʻahu
       iPhone SE portrait  375x812   slack 1.42  ->  Oʻahu
       small Android       360x640   slack 1.01  ->  all four
       iPad portrait       768x1024  slack 0.99  ->  all four
       iPhone landscape    812x375   slack -1.43 ->  all four
       desktop            1280x800   slack -0.37 ->  all four
     0.9 was the first instinct and would have caught the portrait iPad, which
     has ample room to show the whole chain at z6.44. */
  const SLACK_LIMIT = 1.2; // ≈ frame 2.3x taller than the chain needs
  let initialIsland = null; // set from ?island= by applyQueryFilters()

  // First view glides in from a little further out and flat, settling into
  // the fitted, tilted view as the pins arrive, instead of a hard cut. Skipped
  // for deep links (the fly-to-place is the motion there) and for anyone who
  // asked for reduced motion.
  const REDUCED_MOTION = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function introCamera(cam) {
    let hasPlace = false;
    try { hasPlace = !!new URLSearchParams(window.location.search).get("place"); } catch (e) {}
    if (REDUCED_MOTION || hasPlace) { applyCamera(cam, false); return; }
    map.jumpTo({ center: cam.center, zoom: cam.zoom - 1.15, pitch: 0, bearing: -12 });
    map.easeTo({
      center: cam.center, zoom: cam.zoom, pitch: 20, bearing: 0,
      duration: 1700,
      easing: function (t) { return 1 - Math.pow(1 - t, 3); }
    });
  }

  function fitInitial(intro) {
    const apply = function (cam) {
      if (intro && cam) introCamera(cam); else applyCamera(cam, false);
    };
    const fc = currentFeatures();
    if (!map || !fc.features.length) return;
    const all = new maplibregl.LngLatBounds();
    fc.features.forEach(function (f) { all.extend(f.geometry.coordinates); });

    // Arriving from an island hub's "Open the full map" (/?island=Maui):
    // open on that island. A starting view, not a picker; the rest of the
    // chain is one pinch away, the same as the Oʻahu default below.
    if (initialIsland) {
      const isl = fc.features.filter(function (f) { return PARKS[f.properties.idx].island === initialIsland; });
      if (isl.length) {
        const b = new maplibregl.LngLatBounds();
        isl.forEach(function (f) { b.extend(f.geometry.coordinates); });
        const cam = cameraForPadded(b);
        if (cam) { apply(cam); return; }
      }
    }

    if (verticalSlack(all) > SLACK_LIMIT) {
      const oahu = PARKS.filter(function (p) { return p.island === "Oahu"; });
      if (oahu.length) {
        const b = new maplibregl.LngLatBounds();
        oahu.forEach(function (p) { b.extend([p.lng, p.lat]); });
        const cam = cameraForPadded(b);
        if (cam) { apply(cam); return; }
      }
    }
    apply(cameraForPadded(all));
  }

  /* ---------- ?near=me first view ----------
     The locate control's own camera is street level (z15+), which shows the
     blue dot and maybe one pin: no way to judge what is near. Instead fit the
     visitor plus the NEAR_ME_COUNT nearest places that pass the filters,
     between NEAR_ME_MIN_ZOOM and NEAR_ME_MAX_ZOOM.
     - If all of them don't fit at the floor zoom, take the largest nearest-k
       that does, so the dot and the closest matches stay on screen.
     - If not even the single nearest match fits at the floor (another island,
       or the visitor is out at sea), show the visitor's island instead, with
       the dot. That is the one case allowed below the floor: an island does
       not fit at z10 on any screen. The list still sorts nearest first.
     Our move cancels the control's fit and drops it out of follow mode (it
     does that on any camera move it didn't make), so later location updates
     don't snap the camera back to street level. */
  const NEAR_ME_COUNT = 8;
  const NEAR_ME_MIN_ZOOM = 10;
  const NEAR_ME_MAX_ZOOM = 14;
  const NEAR_ME_ISLAND_KM = 120; // nearest place beyond this: not on any covered island
  let nearMeFitPending = false;

  function nearMePadding() {
    const pad = padding();
    const header = document.querySelector(".top-left");
    const headerBottom = header ? Math.ceil(header.getBoundingClientRect().bottom) : 76;
    const panel = document.querySelector(".filter-panel");
    const panelH = panel ? Math.ceil(panel.getBoundingClientRect().height) : 90;
    const phone = !!(mobileQuery && mobileQuery.matches);
    // Pins are bottom-anchored and 40px tall, so the top needs the header plus
    // a pin. On phones the card strip (6 + 92 + 10px, 8px above the bar)
    // appears at this zoom, so the bottom clears the bar AND the strip.
    const STRIP_H = 116;
    return {
      top: headerBottom + 12 + 40,
      bottom: panelH + 12 + 12 + (phone ? STRIP_H : 0),
      left: pad.left + 16,
      right: pad.right + 16
    };
  }

  // `points[0]` is the visitor (a centred dot); the rest are places (pins sit
  // ABOVE their coordinate). cameraForBounds fits a flat map, but the view is
  // tilted 20°, which pushes the bottom of the frame outward by 10px or more:
  // enough to put the nearest pin under the filter bar on a desktop. So the
  // flat fit is checked against the tilted projection and eased out in small
  // steps until every point clears the chrome.
  function nearMeCam(points) {
    const b = new maplibregl.LngLatBounds();
    points.forEach(function (pt) { b.extend(pt); });
    const pad = nearMePadding();
    let cam;
    try { cam = map.cameraForBounds(b, { padding: pad, maxZoom: NEAR_ME_MAX_ZOOM }); }
    catch (e) { return null; }
    if (!cam) return null;
    let tr;
    try { tr = map.transform.clone(); } catch (e) { return cam; }
    if (!tr || typeof tr.locationPoint !== "function") return cam;
    const W = window.innerWidth, H = window.innerHeight;
    const fits = function () {
      for (let i = 0; i < points.length; i++) {
        const q = tr.locationPoint(maplibregl.LngLat.convert(points[i]));
        const top = i === 0 ? q.y - 12 : q.y; // pad.top already reserves the 40px pin
        const bottom = i === 0 ? q.y + 12 : q.y;
        if (q.x < pad.left || q.x > W - pad.right || top < pad.top || bottom > H - pad.bottom) return false;
      }
      return true;
    };
    const center = maplibregl.LngLat.convert(cam.center);
    for (let z = cam.zoom; z > 4; z -= 0.05) {
      tr.pitch = 20; tr.bearing = 0; tr.zoom = z; tr.center = center;
      if (fits()) return { center: center, zoom: z };
    }
    return cam;
  }

  function fitNearMe(loc) {
    if (!map || !loc) return;
    const me = [loc.lng, loc.lat];
    const ranked = PARKS
      .filter(passesFilters)
      .map(function (p) { return { p: p, d: distKm(loc.lat, loc.lng, p.lat, p.lng) }; })
      .sort(function (a, z) { return a.d - z.d; })
      .slice(0, NEAR_ME_COUNT);
    let cam = null;
    for (let k = ranked.length; k >= 1; k--) {
      const c = nearMeCam([me].concat(ranked.slice(0, k).map(function (r) { return [r.p.lng, r.p.lat]; })));
      if (c && c.zoom >= NEAR_ME_MIN_ZOOM) { cam = c; break; }
    }
    if (!cam) {
      // Very far from any match: the visitor's own island, with the dot.
      let nearest = null, nd = Infinity;
      PARKS.forEach(function (p) {
        const d = distKm(loc.lat, loc.lng, p.lat, p.lng);
        if (d < nd) { nd = d; nearest = p; }
      });
      if (nearest && nd <= NEAR_ME_ISLAND_KM) {
        const pts = [me];
        PARKS.forEach(function (p) { if (p.island === nearest.island) pts.push([p.lng, p.lat]); });
        cam = nearMeCam(pts);
      }
      if (!cam) cam = { center: maplibregl.LngLat.convert(me), zoom: NEAR_ME_MIN_ZOOM };
    }
    cam.zoom = Math.min(NEAR_ME_MAX_ZOOM, cam.zoom);
    const target = { center: cam.center, zoom: cam.zoom, pitch: 20, bearing: 0 };
    if (REDUCED_MOTION) map.jumpTo(target);
    else map.easeTo(Object.assign({ duration: 900 }, target));
  }

  function applyCamera(cam, animate) {
    if (!cam) return;
    const target = { center: cam.center, zoom: cam.zoom, pitch: 20, bearing: 0 };
    if (animate) map.easeTo(Object.assign({ duration: 800 }, target));
    else map.jumpTo(target);
  }

  /* The padding every fit uses, measured from the actual chrome. Split out so
     verticalSlack() reasons about the same numbers cameraForPadded() applies. */
  function padding() {
    const panel = document.querySelector(".filter-panel");
    const panelH = panel ? Math.ceil(panel.getBoundingClientRect().height) : 90;
    const side = window.innerWidth <= 700 ? 24 : 90;
    return { top: 130, bottom: panelH + 34, left: side, right: side };
  }

  function cameraForPadded(b) {
    if (!map) return null;
    // The floating panels sit top and bottom, so wide SIDE padding buys nothing
    // — and on a 320px phone 90px each side ate 56% of the viewport, pushing the
    // fit-everything zoom down to 4.37 and well under minZoom. Narrow the sides
    // on small screens; that lifts the tightest fit to 5.33 and keeps "zoom out
    // to see all four islands" working on the smallest phone.
    //
    // 700 is the same width the rest of the app already calls mobile (the CSS
    // breakpoint, and flyToPark's panel-side padding), rather than a threshold
    // of its own. It was 560, which cost 561-700px widths 180px of side padding
    // — 32% of the viewport at 568 — for no reason the fit needed.
    const side = window.innerWidth <= 700 ? 24 : 90;
    // Bottom clears the filter panel, top clears the header — BOTH measured, not
    // assumed. The panel wraps to three rows on a phone (148px portrait, 124px
    // landscape) and sits on one row on a desktop (86px). CLUSTER_OVERHANG is
    // added to the bottom because the southernmost marker at these zooms is a
    // cluster bubble, and bubbles are centre-anchored — half of a 60px one hangs
    // BELOW its coordinate, where a pin sits entirely above its own.
    const panel = document.querySelector(".filter-panel");
    const panelH = panel ? Math.ceil(panel.getBoundingClientRect().height) : 90;
    const CLUSTER_OVERHANG = 34;
    // .bottom, not .height — the header floats 12-16px down from the top, and
    // what matters is where it ENDS. +12 is the gap below it.
    const header = document.querySelector(".top-left");
    const headerClear = (header ? Math.ceil(header.getBoundingClientRect().bottom) : 76) + 12;
    // Roomiest first, then progressively less. Which padding is affordable
    // depends entirely on viewport SHAPE, so it can't be a constant:
    //   - Portrait phone (320x568): the island chain spans 4.75° of longitude
    //     against 3.05° of latitude, so WIDTH is what limits the fit. Vertical
    //     padding is therefore free — every entry below returns the SAME 5.33,
    //     so the roomiest is always the one taken.
    //   - Landscape phone (812x375): almost no height to begin with, so padding
    //     really does bite — 158 demands 4.23, and only 40 (5.47) clears
    //     minZoom. Below minZoom cameraForBounds returns the camera happily and
    //     the map then clamps it, silently cropping islands out of a view whose
    //     whole job is showing all of them.
    //   - Desktop (1280x800): HEIGHT binds instead, and 120 (6.89) is taken.
    //   - Smallest landscape (568x320): 130 of fixed top padding plus 40 of
    //     bottom is 53% of the viewport, so even the tightest of the first four
    //     only reaches 5.02 and clamps. Hence the last three entries, which give
    //     up header clearance rather than crop an island: 568x320 lands on the
    //     fifth (5.42). The top is what has to give on these — the width-limited
    //     fit there is 5.84, nowhere near binding.
    // So: take the roomiest padding whose camera the map can actually adopt.
    let cam = null, tightest = null;
    const pads = [
      { top: 130, bottom: panelH + CLUSTER_OVERHANG },
      { top: 130, bottom: 120 },
      { top: 130, bottom: 90 },
      { top: 130, bottom: 40 },
      { top: headerClear, bottom: 40 },
      { top: headerClear, bottom: 24 },
      { top: 24, bottom: 24 }
    ];
    for (let i = 0; i < pads.length; i++) {
      const c = map.cameraForBounds(b, { padding: { top: pads[i].top, bottom: pads[i].bottom, left: side, right: side }, maxZoom: 12.5 });
      if (!c) continue;
      tightest = c;
      if (c.zoom >= map.getMinZoom()) { cam = c; break; }
    }
    return cam || tightest;
  }

  function refresh() {
    const fc = currentFeatures();
    if (countEl) countEl.textContent = fc.features.length;
    if (map && map.getSource("points")) {
      // Every cluster on screen was computed from the OLD filter set — its
      // count, its off-leash ring and even its position are all about to be
      // wrong. cluster_ids are reused across data updates, so a cached bubble
      // would survive the swap still showing the previous numbers. Drop them
      // all; syncMarkers rebuilds from the new data on the next frame.
      clearClusterMarkers();
      map.getSource("points").setData(fc);
    }
    updateFilterCounts();
    updateFilterSummary(fc.features.length);
    renderListView();
    // Filters changed: the next settle (usually the fitAll that follows)
    // rebuilds the cards from the new set.
    stripDirty = true;
    if (map && strip && !strip.hidden) renderStrip(null);
  }
  let stripDirty = false;

  function flyToPark(park) {
    if (!map) return;
    // Keep the focused pin clear of the detail panel: on desktop the panel
    // covers the right ~440px, on narrow screens it's a bottom sheet, so
    // pad the camera on whichever side the panel will occupy.
    const mobile = window.innerWidth <= 700;
    const padding = mobile
      ? { top: 60, bottom: Math.round(window.innerHeight * 0.5), left: 40, right: 40 }
      : { top: 70, bottom: 70, left: 70, right: 440 };
    map.flyTo({ center: [park.lng, park.lat], zoom: 15, pitch: 20, bearing: 0, essential: true, duration: 900, padding: padding });
  }

  function focusPark(park) {
    flyToPark(park);
    openModal(park);
  }

  /* ---------- Deep link from the generated static pages ---------- */
  /* Every page under /place/<slug>/ has a "Show on the map" button pointing at
     /?place=<slug>. Without this the button would just dump you at the
     all-islands view and you'd have to find the place yourself.

     MUST stay byte-identical to slugify() in tools/build-pages.mjs — the two
     independently turn the same name into the same string, and a mismatch
     silently degrades every one of those buttons to a no-op. Same reasoning
     there: NFD + combining-mark strip removes macrons, and the ʻokina/quote
     family is deleted rather than hyphenated so "Puʻuhonua" doesn't become
     "pu-uhonua". */
  function slugifyName(s) {
    return String(s)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[ʻʼ‘’']/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  /* Rebuilds the builder's slug→place assignment rather than just slugifying
     each name and comparing. The two differ only for duplicate names, which
     the builder disambiguates by appending the island and then a counter — and
     a plain name match would hand every one of those duplicates back the FIRST
     place with that name, i.e. confidently open the wrong park. There are no
     duplicate names today; this keeps that from becoming a silent bug the day
     someone adds one. Must stay in step with the same loop in
     tools/build-pages.mjs, including iterating PARKS in dataset order. */
  let slugMap = null;
  function getSlugMap() {
    if (slugMap) return slugMap;
    slugMap = Object.create(null);
    for (let i = 0; i < PARKS.length; i++) {
      let s = slugifyName(PARKS[i].name);
      if (slugMap[s]) s = s + "-" + slugifyName(PARKS[i].island);
      const base = s;
      let n = 2;
      while (slugMap[s]) s = base + "-" + n++;
      slugMap[s] = PARKS[i];
    }
    return slugMap;
  }

  function placeSlug(park) {
    const m = getSlugMap();
    for (const k in m) if (m[k] === park) return k;
    return "";
  }

  function hasPlaceParam() {
    try { return !!new URLSearchParams(window.location.search).get("place"); } catch (e) { return false; }
  }

  function openFromQuery() {
    let slug;
    try {
      slug = new URLSearchParams(window.location.search).get("place");
    } catch (e) { return; }
    if (!slug) return;
    const park = getSlugMap()[slug];
    if (park) {
      openSource = "link";
      focusPark(park);
    }
  }

  /* ---------- Nearby navigation (prev/next through neighbouring places) ---------- */
  // Opening a place builds an "outward walk" from it: the place itself, then
  // its nearest neighbours in distance order. Stepping never rebuilds the
  // list, so the walk stays anchored to wherever you started and stepping
  // back returns the way you came, rather than drifting.
  //
  // Neighbours are drawn from visibleParks(), NOT all of PARKS — if someone
  // has filtered to off-leash only, stepping into a leashed park would
  // silently contradict the filter they set.
  //
  // The distance cap matters on a multi-island map: without it, the "nearest"
  // place to a Kaua'i entry (only 9 of them) is on O'ahu, 150km across open
  // ocean, which is not a nearby place in any useful sense.
  const NEARBY_MAX_KM = 25;
  const NEARBY_MAX = 12;
  let navList = [];
  let navIndex = 0;

  function distKm(aLat, aLng, bLat, bLng) {
    const R = 6371, r = Math.PI / 180;
    const dLat = (bLat - aLat) * r, dLng = (bLng - aLng) * r;
    const s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  function buildNav(anchor) {
    const near = visibleParks()
      .filter(function (p) { return p !== anchor; })
      .map(function (p) { return { p: p, d: distKm(anchor.lat, anchor.lng, p.lat, p.lng) }; })
      .filter(function (x) { return x.d <= NEARBY_MAX_KM; })
      .sort(function (a, b) { return a.d - b.d; })
      .slice(0, NEARBY_MAX - 1)
      .map(function (x) { return x.p; });
    navList = [anchor].concat(near);
    navIndex = 0;
  }

  function stepNav(delta) {
    const next = navIndex + delta;
    if (next < 0 || next >= navList.length) return;
    navIndex = next;
    const park = navList[navIndex];
    flyToPark(park);
    openModal(park, true);
  }

  function renderNav() {
    const prev = document.getElementById("modal-prev");
    const next = document.getElementById("modal-next");
    if (!prev || !next) return;
    const has = navList.length > 1;
    prev.hidden = !has;
    next.hidden = !has;
    if (!has) return;
    prev.disabled = navIndex <= 0;
    next.disabled = navIndex >= navList.length - 1;
    const p = navList[navIndex - 1], n = navList[navIndex + 1];
    prev.title = p ? "Back to " + p.name : "";
    next.title = n ? "Nearby: " + n.name : "";
  }

  /* ---------- Basemap style (Map / Satellite layer visibility) ---------- */
  // Wired up alongside the Map/Satellite/List view-toggle chips below —
  // basemap style and view mode share one button group in the filter bar.
  function setBasemap(name) {
    if (!map || !map.getLayer("satellite")) return;
    map.setLayoutProperty("satellite", "visibility", name === "satellite" ? "visible" : "none");
    // The island labels are HTML, so they sit above whichever basemap is up and
    // can't be restyled by the style itself. Their default ocean-teal-on-white-
    // halo is invisible over satellite imagery, so flag the mode for CSS.
    document.body.classList.toggle("basemap-satellite", name === "satellite");
  }

  /* ---------- Filters ---------- */
  // Reuse the same line-icon set as the markers/hero, so filter chips read as
  // part of the same visual system instead of mismatched emoji.
  // Icon slots in index.html. Filled here rather than inlined so the page's
  // markup stays readable and every icon comes from the one set.
  document.querySelectorAll("[data-ic]").forEach(function (el) {
    el.innerHTML = hdmIcon(el.getAttribute("data-ic"), Number(el.getAttribute("data-size")) || 16,
      el.getAttribute("data-w") || "regular");
  });
  document.querySelectorAll(".chip-icon").forEach(function (el) {
    el.innerHTML = hdmIcon(el.getAttribute("data-icon"), 15, "both");
  });

  const filterReset = document.getElementById("filter-reset");
  const resetDivider = document.getElementById("reset-divider");

  // Live per-chip counts: how many results this option would leave, given the
  // OTHER axis's current selection and the active search — so counts update
  // as you filter instead of always showing the unfiltered total.
  function updateFilterCounts() {
    document.querySelectorAll("[data-filter-type]").forEach(function (btn) {
      const t = btn.getAttribute("data-filter-type");
      const n = PARKS.filter(function (p) {
        const typeOk = t === "all" || p.type === t;
        const catOk = state.filterCat === "all" || p.category === state.filterCat;
        const openOk = !state.openNow || openNow(p) === true;
        return typeOk && catOk && openOk && matchesQuery(p);
      }).length;
      const el = btn.querySelector(".chip-count");
      if (el) el.textContent = " (" + n + ")";
      btn.classList.toggle("chip-empty", n === 0);
    });
    document.querySelectorAll("[data-filter-cat]").forEach(function (btn) {
      const c = btn.getAttribute("data-filter-cat");
      const n = PARKS.filter(function (p) {
        const catOk = c === "all" || p.category === c;
        const typeOk = state.filterType === "all" || p.type === state.filterType;
        const openOk = !state.openNow || openNow(p) === true;
        return catOk && typeOk && openOk && matchesQuery(p);
      }).length;
      const el = btn.querySelector(".chip-count");
      if (el) el.textContent = " (" + n + ")";
      btn.classList.toggle("chip-empty", n === 0);
    });
    if (openBtn) {
      const n = PARKS.filter(function (p) {
        const typeOk = state.filterType === "all" || p.type === state.filterType;
        const catOk = state.filterCat === "all" || p.category === state.filterCat;
        return typeOk && catOk && openNow(p) === true && matchesQuery(p);
      }).length;
      const el = openBtn.querySelector(".chip-count");
      if (el) el.textContent = " (" + n + ")";
      openBtn.classList.toggle("chip-empty", n === 0 && !state.openNow);
    }
  }

  function updateResetVisibility() {
    const active = state.filterType !== "all" || state.filterCat !== "all" || state.openNow || !!state.query;
    filterReset.hidden = !active;
    resetDivider.hidden = !active;
  }

  /* ---------- Collapsed filter bar ---------- */
  const filterPanel = document.getElementById("filter-panel");
  const filterSheet = document.getElementById("filter-sheet");
  const filtersToggle = document.getElementById("filters-toggle");
  const filtersSummary = document.getElementById("filters-summary");
  const filtersCount = document.getElementById("filters-count");

  const TYPE_LABEL = { "off-leash": "Off-leash", leashed: "Leashed" };
  const CAT_PLURAL = {
    "dog-park": "Dog parks", park: "Parks", beach: "Beaches",
    trail: "Trails", patio: "Patios"
  };

  /* The collapsed bar has to say what's filtered, or a map showing 23 of 289
     pins looks broken rather than filtered. Reads out the active filters and
     the live count; falls back to "All places" when nothing is applied. */
  function updateFilterSummary(count) {
    if (!filtersSummary) return;
    const bits = [];
    if (state.query) bits.push("“" + state.queryRaw + "”");
    if (state.filterCat !== "all") bits.push(CAT_PLURAL[state.filterCat] || state.filterCat);
    if (state.filterType !== "all") bits.push(TYPE_LABEL[state.filterType] || state.filterType);
    if (state.openNow) bits.push("Open now");
    const filtered = bits.length > 0;
    filtersSummary.textContent = filtered ? bits.join(" · ") : "All places";
    if (filtersCount) filtersCount.textContent = " (" + count + ")";
    filtersToggle.classList.toggle("has-filters", filtered);
    filtersToggle.setAttribute(
      "aria-label",
      (filtered ? "Filters: " + bits.join(", ") : "Filter places") + ", " + count + " shown"
    );
  }

  function setSheetOpen(open) {
    if (!filterSheet) return;
    filterSheet.hidden = !open;
    filterPanel.classList.toggle("sheet-open", open);
    filtersToggle.setAttribute("aria-expanded", open ? "true" : "false");
    updateStripVisibility();
  }

  if (filtersToggle) {
    filtersToggle.addEventListener("click", function () {
      const opening = filterSheet.hidden;
      setSheetOpen(opening);
      // Desktop only: focusing on a phone throws up the keyboard over the
      // chips the person probably opened the sheet to tap.
      if (opening && searchInput && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
        searchInput.focus({ preventScroll: true });
      }
    });
  }

  /* ---------- Search ---------- */
  // Lives at the top of the filter sheet rather than in the header, so it costs
  // no map space until asked for. Narrows the same set the chips do, and the
  // collapsed bar reads it out, so a searched map never looks broken.
  const searchInput = document.getElementById("search-input");
  let searchFitTimer = null;
  let searchTrackTimer = null;
  function setQuery(raw) {
    state.queryRaw = String(raw || "").trim();
    state.query = foldText(state.queryRaw);
    refresh();
    updateResetVisibility();
    filtersTouched();
    clearTimeout(searchFitTimer);
    searchFitTimer = setTimeout(function () {
      if (visibleParks().length) fitAll(true);
    }, 450);
    clearTimeout(searchTrackTimer);
    if (state.query.length >= 3) {
      searchTrackTimer = setTimeout(function () {
        track("search", { q: state.query.slice(0, 40), results: visibleParks().length });
      }, 1500);
    }
  }
  if (searchInput) {
    searchInput.addEventListener("input", function () { setQuery(searchInput.value); });
    // Safari's clear button and Escape-to-clear fire "search", not always "input".
    searchInput.addEventListener("search", function () { setQuery(searchInput.value); });
    searchInput.addEventListener("keydown", function (e) {
      // Enter on a phone: close the sheet and show the map of what matched.
      if (e.key === "Enter") {
        e.preventDefault();
        searchInput.blur();
        setSheetOpen(false);
        const hits = visibleParks();
        if (hits.length === 1) { openSource = "search"; focusPark(hits[0]); }
      }
    });
  }

  /* ---------- Hide-all-chrome toggle ---------- */
  const chromeHide = document.getElementById("chrome-hide");
  const chromeRestore = document.getElementById("chrome-restore");

  function setChromeHidden(hidden) {
    document.body.classList.toggle("chrome-hidden", hidden);
    if (chromeRestore) chromeRestore.hidden = !hidden;
    // Collapse the sheet on the way out, so restoring never brings back a
    // panel that's taller than the one the user hid.
    if (hidden) setSheetOpen(false);
    updateStripVisibility();
  }

  if (chromeHide) chromeHide.addEventListener("click", function () { setChromeHidden(true); });
  if (chromeRestore) chromeRestore.addEventListener("click", function () { setChromeHidden(false); });

  document.querySelectorAll("[data-filter-type]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll("[data-filter-type]").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      state.filterType = btn.getAttribute("data-filter-type");
      refresh();
      fitAll(true);
      updateResetVisibility();
      filtersTouched();
      track("filter", { leash: state.filterType });
    });
  });

  document.querySelectorAll("[data-filter-cat]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll("[data-filter-cat]").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      state.filterCat = btn.getAttribute("data-filter-cat");
      refresh();
      fitAll(true);
      updateResetVisibility();
      filtersTouched();
      track("filter", { category: state.filterCat });
    });
  });

  if (openBtn) {
    openBtn.addEventListener("click", function () {
      state.openNow = !state.openNow;
      openBtn.classList.toggle("active", state.openNow);
      openBtn.setAttribute("aria-pressed", String(state.openNow));
      refresh();
      fitAll(true);
      updateResetVisibility();
      filtersTouched();
      track("filter", { openNow: state.openNow });
    });
    // Places open and close while the page sits open; re-check every 5 minutes.
    setInterval(function () { if (state.openNow) refresh(); else updateFilterCounts(); }, 5 * 60 * 1000);
  }

  filterReset.addEventListener("click", function () {
    state.filterType = "all";
    state.filterCat = "all";
    state.openNow = false;
    if (openBtn) { openBtn.classList.remove("active"); openBtn.setAttribute("aria-pressed", "false"); }
    state.query = "";
    state.queryRaw = "";
    if (searchInput) searchInput.value = "";
    document.querySelectorAll("[data-filter-type]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-filter-type") === "all");
    });
    document.querySelectorAll("[data-filter-cat]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-filter-cat") === "all");
    });
    refresh();
    fitAll(true);
    updateResetVisibility();
    filtersTouched();
  });

  /* ---------- List view ---------- */
  // Alternative to the map for browsing every place. Its content is rebuilt
  // by refresh() regardless of which view is active, so the text exists in
  // the DOM at load — real content for search crawlers and screen readers,
  // not something only created on demand when a user opens the panel.
  //
  // Shares one chip group with the Map/Satellite basemap toggle: viewMode
  // ("map"|"list") and basemapName ("map"|"satellite") are tracked
  // separately so returning to map view never clobbers whichever basemap
  // style was last chosen.
  let viewMode = "map";
  let basemapName = "map";
  const listView = document.getElementById("list-view");
  const listGrid = document.getElementById("list-grid");
  const listViewCount = document.getElementById("list-view-count");

  function milesFromUser(p) {
    return distKm(state.userLoc.lat, state.userLoc.lng, p.lat, p.lng) * 0.621371;
  }

  function renderListView() {
    const loc = state.userLoc;
    const parks = visibleParks().slice().sort(loc
      ? function (a, b) { return milesFromUser(a) - milesFromUser(b); }
      : function (a, b) { return a.name.localeCompare(b.name); });
    listViewCount.textContent = parks.length + (parks.length === 1 ? " place" : " places") +
      " matching your filters" + (loc ? ", nearest first" : "");
    if (parks.length === 0) {
      listGrid.innerHTML = '<li class="list-empty">No matches. Try different filters or a different search.</li>';
      return;
    }
    listGrid.innerHTML = parks.map(function (park) {
      const dotCls = park.type === "off-leash" ? "icon-offleash" : "icon-leashed";
      // Commons serves fixed thumbnail steps; 500px covers the full-width band at 2x.
      // Lazy, so only cards scrolled into view fetch. A failed thumb removes
      // itself and the card falls back to its text-only layout.
      const thumb = park.photo
        ? '<img class="list-card-thumb" src="' + escapeHtml(park.photo.replace(/\/\d+px-/, "/500px-")) +
          '" alt="" loading="lazy" decoding="async" width="500" height="282" onerror="this.remove()">'
        : "";
      return (
        '<li>' +
          '<button class="list-card' + (thumb ? " has-thumb" : "") + '" data-list-idx="' + PARKS.indexOf(park) + '">' +
            thumb +
            '<div class="list-card-head">' +
              '<span class="list-card-icon ' + dotCls + '">' + catIcon(park.category, 13) + "</span>" +
              '<span class="list-card-name">' + escapeHtml(park.name) + "</span>" +
            "</div>" +
            '<div class="list-card-meta">' +
              escapeHtml((CATEGORY_LABEL[park.category] || "") + " · " + (park.region || "") +
                (park.island ? ", " + park.island : "") +
                (park.type === "off-leash" ? " · Off-leash" : " · Leashed") +
                (loc ? " · " + formatMiles(milesFromUser(park)) : "")) +
            "</div>" +
            '<p class="list-card-desc">' + escapeHtml(park.description || "") + "</p>" +
          "</button>" +
        "</li>"
      );
    }).join("");
  }

  function formatMiles(mi) {
    return (mi < 10 ? mi.toFixed(1) : String(Math.round(mi))) + " mi";
  }

  listGrid.addEventListener("click", function (e) {
    const btn = e.target.closest("[data-list-idx]");
    if (!btn) return;
    const park = PARKS[Number(btn.getAttribute("data-list-idx"))];
    if (!park) return;
    showMapView();
    openSource = "list";
    focusPark(park);
  });

  function updateViewButtons() {
    document.querySelectorAll("[data-view]").forEach(function (b) {
      const v = b.getAttribute("data-view");
      const active = viewMode === "list" ? v === "list" : v === basemapName;
      b.classList.toggle("active", active);
    });
  }

  // Return to map view without changing whichever basemap style was active.
  function showMapView() {
    viewMode = "map";
    listView.hidden = true;
    updateViewButtons();
    updateStripVisibility();
  }

  function setViewMode(mode) {
    if (mode === "list") {
      viewMode = "list";
      listView.hidden = false;
    } else {
      basemapName = mode; // "map" or "satellite"
      setBasemap(mode);
      viewMode = "map";
      listView.hidden = true;
    }
    updateViewButtons();
    updateStripVisibility();
  }

  document.querySelectorAll("[data-view]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      setViewMode(btn.getAttribute("data-view"));
      track("view", { mode: btn.getAttribute("data-view") });
    });
  });

  /* ---------- Card strip (phones) ---------- */
  // A swipeable row of the places in view, above the filter bar. Swiping
  // centres a card, highlights its pin and glides the map to it; tapping a
  // pin brings its card into view; tapping a card opens the full panel.
  // Phones only: on desktop the map has room for hover tips and the side
  // panel, and the strip would just cover the map.
  //
  // The strip is rebuilt only when the PERSON moves the map (or changes
  // filters). Moves the strip itself causes are flagged with stripDriving,
  // or every swipe would re-sort the cards out from under the thumb.
  const strip = document.getElementById("card-strip");
  const stripTrack = document.getElementById("card-track");
  const STRIP_MIN_ZOOM = 8.0; // one island fills a phone at ~8.1 to 8.7 (Oʻahu opens at 8.71 on a 390px phone); below this it is several islands
  const STRIP_MAX = 25;
  const mobileQuery = window.matchMedia ? window.matchMedia("(max-width: 700px)") : null;
  let stripIdxs = [];
  let stripDriving = false;
  let stripScrollTimer = null;
  let stripProgrammaticScroll = false;

  function stripAllowed() {
    return !!(strip && map && mobileQuery && mobileQuery.matches &&
      viewMode !== "list" && backdrop.hidden && guideEl.hidden &&
      (!filterSheet || filterSheet.hidden) &&
      !document.body.classList.contains("chrome-hidden") &&
      map.getZoom() >= STRIP_MIN_ZOOM);
  }
  function stripActive() { return !!(strip && !strip.hidden && stripIdxs.length); }

  function placeStrip() {
    // Sit just above the filter bar, whatever height it has wrapped to.
    const panel = document.getElementById("filter-panel");
    if (!panel) return;
    const top = panel.getBoundingClientRect().top;
    strip.style.bottom = Math.max(12, Math.round(window.innerHeight - top + 8)) + "px";
  }

  function stripCard(idx) {
    const p = PARKS[idx];
    const off = p.type === "off-leash";
    const thumb = p.photo
      ? '<img src="' + escapeHtml(p.photo.replace(/\/\d+px-/, "/500px-")) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">'
      : "";
    return '<button class="strip-card" type="button" data-strip-idx="' + idx + '">' +
      '<span class="strip-thumb strip-' + p.category + '">' + catIcon(p.category, 26) + thumb + "</span>" +
      '<span class="strip-text">' +
        '<span class="strip-name">' + escapeHtml(p.name) + "</span>" +
        '<span class="strip-meta">' + escapeHtml((CATEGORY_LABEL[p.category] || "") + " · " + (p.region || p.island || "")) + "</span>" +
        '<span class="strip-tag ' + (off ? "is-off" : "is-on") + '">' + (off ? "Off-leash" : "Leash required") + "</span>" +
      "</span>" +
    "</button>";
  }

  function renderStrip(mustInclude) {
    if (!strip) return;
    if (!stripAllowed()) { strip.hidden = true; return; }
    const b = map.getBounds();
    // Nearest first from the visitor when their location is on screen
    // (?near=me or the locate button); otherwise from the middle of the map.
    const u = state.userLoc;
    const c = u && b.contains([u.lng, u.lat]) ? u : map.getCenter();
    const list = [];
    PARKS.forEach(function (p, idx) {
      if (passesFilters(p) && b.contains([p.lng, p.lat])) {
        list.push({ idx: idx, d: distKm(c.lat, c.lng, p.lat, p.lng) });
      }
    });
    list.sort(function (a, z) { return a.d - z.d; });
    const idxs = list.slice(0, STRIP_MAX).map(function (x) { return x.idx; });
    if (mustInclude != null && idxs.indexOf(mustInclude) === -1) idxs.unshift(mustInclude);
    if (!idxs.length) { strip.hidden = true; stripIdxs = []; return; }
    stripIdxs = idxs;
    stripTrack.innerHTML = idxs.map(stripCard).join("");
    strip.hidden = false;
    placeStrip();
    stripProgrammaticScroll = true;
    stripTrack.scrollLeft = 0;
    setTimeout(function () { stripProgrammaticScroll = false; }, 80);
    const sel = mustInclude != null ? mustInclude : idxs[0];
    setSelected(sel);
    if (mustInclude != null) scrollToCard(sel, false);
  }

  function updateStripVisibility() {
    if (!strip || !map) return;
    if (!stripAllowed()) { strip.hidden = true; return; }
    if (strip.hidden) renderStrip(selectedIdx);
  }

  function scrollToCard(idx, smooth) {
    const card = stripTrack.querySelector('[data-strip-idx="' + idx + '"]');
    if (!card) return;
    stripProgrammaticScroll = true;
    const left = card.offsetLeft - (stripTrack.clientWidth - card.offsetWidth) / 2;
    stripTrack.scrollTo({ left: left, behavior: smooth && !REDUCED_MOTION ? "smooth" : "auto" });
    setTimeout(function () { stripProgrammaticScroll = false; }, smooth ? 700 : 80);
  }

  // The map follows the strip: centre the place in the area the strip and
  // filter bar leave visible, keeping the zoom the person chose.
  function glideToCard(idx) {
    const p = PARKS[idx];
    const pad = { top: 90, bottom: Math.round(window.innerHeight - strip.getBoundingClientRect().top + 30), left: 30, right: 30 };
    stripDriving = true;
    // At island zoom the place is folded into a cluster, so the highlighted
    // pin wouldn't exist. Come in to where pins stand alone (the same cap a
    // cluster tap uses); after that, swipes keep whatever zoom you're at.
    const zoom = Math.max(map.getZoom(), CLUSTER_MAX_ZOOM + 1);
    map.easeTo({ center: [p.lng, p.lat], zoom: zoom, padding: pad, duration: REDUCED_MOTION ? 0 : 700 });
  }

  function selectFromPin(idx) {
    setSelected(idx);
    if (stripIdxs.indexOf(idx) === -1) renderStrip(idx);
    else scrollToCard(idx, true);
    track("pin-select", { category: PARKS[idx].category });
  }

  function onMoveEndStrip(e) {
    if (stripDriving) { stripDriving = false; return; }
    if (stripDirty) { stripDirty = false; renderStrip(null); return; }
    // Only a move the person made (drag, pinch, zoom buttons, geolocate)
    // re-sorts the cards; camera moves the app makes keep the current set,
    // except that the strip appears or disappears as the zoom crosses
    // STRIP_MIN_ZOOM either way.
    const userMove = !!(e && e.originalEvent);
    if (!strip) return;
    if (userMove || strip.hidden || !stripAllowed()) renderStrip(null);
  }

  if (strip) {
    stripTrack.addEventListener("scroll", function () {
      if (stripProgrammaticScroll) return;
      clearTimeout(stripScrollTimer);
      stripScrollTimer = setTimeout(function () {
        // The card nearest the middle is the one the swipe landed on.
        const mid = stripTrack.scrollLeft + stripTrack.clientWidth / 2;
        let best = null, bestD = Infinity;
        stripTrack.querySelectorAll(".strip-card").forEach(function (el) {
          const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
          if (d < bestD) { bestD = d; best = el; }
        });
        if (!best) return;
        const idx = Number(best.getAttribute("data-strip-idx"));
        if (idx === selectedIdx) return;
        setSelected(idx);
        glideToCard(idx);
      }, 140);
    }, { passive: true });

    stripTrack.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-strip-idx]");
      if (!btn) return;
      e.stopPropagation();
      const park = PARKS[Number(btn.getAttribute("data-strip-idx"))];
      openSource = "card";
      focusPark(park);
    });

    if (mobileQuery && mobileQuery.addEventListener) {
      mobileQuery.addEventListener("change", function () { if (map) renderStrip(selectedIdx); });
    }
    window.addEventListener("resize", function () { if (!strip.hidden) placeStrip(); });
  }

  /* ---------- Modal ---------- */
  const backdrop = document.getElementById("modal-backdrop");
  // How the next openModal() was reached, for tracking only: "pin" unless a
  // list card, search or deep link set it just before. Reset on every open.
  let openSource = "pin";

  // Guards against a stale photo load finishing after a newer park has
  // already been opened (openModal can be called again before a prior
  // photo's Image() has resolved) — only the most recent call may paint.
  let heroLoadToken = 0;

  // Held as a live reference, NOT re-queried per open: painting the hero clears
  // its children via innerHTML, which detaches this node from the document. A
  // fresh getElementById would then return null on the next open.
  const heroSpinner = document.getElementById("hero-spinner");

  // Replace the hero's contents while keeping the spinner node alive.
  function setHeroContent(hero, html, spinning) {
    hero.innerHTML = html;
    if (heroSpinner) {
      hero.appendChild(heroSpinner);
      heroSpinner.hidden = !spinning;
    }
  }

  // Required CC attribution for a Commons photo — never render a Commons hero
  // without it. Aerials carry their own Esri credit instead.
  function commonsCredit(park) {
    if (!park.photoCredit) return "";
    return "Photo: " + escapeHtml(park.photoCredit) +
      (park.photoLicense ? " / " + escapeHtml(park.photoLicense) : "") +
      ', via <a href="' + escapeHtml(park.photoSource || "https://commons.wikimedia.org/") +
      '" target="_blank" rel="noopener">Wikimedia Commons</a>';
  }

  // Esri World Imagery export, framed on the place's own coordinates — so it is
  // correct by construction for every entry, needs no API key, and adds no repo
  // weight. This is the middle hero tier: it covers the ~156 places that have no
  // Commons photo and realistically never will (patios, small neighbourhood
  // parks, bark parks are not subjects Commons contributors photograph).
  // Requested pixel size matters far more than you'd expect: this endpoint renders
  // each image on demand, and cost climbs steeply past ~720px wide. Measured cold,
  // same endpoint, different places: 480px 555ms | 600px 671ms | 720px 1109ms |
  // 900px 3244ms. 720x360 is the knee of that curve — still ~1.75x the hero's CSS
  // width, and roughly three times faster than the 900px version this used to request.
  const AERIAL_SPAN_M = 420; // ground width of the frame; ~2:1 suits the hero box
  const AERIAL_PX = [720, 360];
  function aerialUrl(park, w, h) {
    if (typeof park.lat !== "number" || typeof park.lng !== "number") return "";
    // bbox aspect must match the requested pixel aspect or Esri stretches it
    const halfLat = (AERIAL_SPAN_M * (h / w)) / 2 / 111320;
    const halfLng = AERIAL_SPAN_M / 2 / (111320 * Math.cos(park.lat * Math.PI / 180));
    const bbox = [park.lng - halfLng, park.lat - halfLat,
                  park.lng + halfLng, park.lat + halfLat].join(",");
    return "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery" +
      "/MapServer/export?bbox=" + bbox + "&bboxSR=4326&imageSR=3857" +
      "&size=" + w + "," + h + "&format=jpg&f=image";
  }

  // Warm the browser cache for the places either side of the current one, so
  // stepping through neighbours is instant instead of paying the load again.
  // Only the immediate neighbours — prefetching the whole walk would fire a
  // dozen on-demand aerial renders for images most people never look at.
  const prefetched = Object.create(null);
  function prefetchNeighbourHeroes() {
    [navList[navIndex - 1], navList[navIndex + 1]].forEach(function (p) {
      if (!p) return;
      const url = p.photo || aerialUrl(p, AERIAL_PX[0], AERIAL_PX[1]);
      if (!url || prefetched[url]) return;
      prefetched[url] = true;
      const img = new Image();
      img.src = url;
    });
  }

  // isStep is true only when arriving via the prev/next arrows, swipe or arrow
  // keys — a fresh selection (pin or list card) re-anchors the nearby walk.
  function openModal(park, isStep) {
    track("place-open", { via: isStep ? "nearby" : openSource, category: park.category, island: park.island });
    openSource = "pin";
    setSelected(PARKS.indexOf(park));
    if (strip) strip.hidden = true;
    if (!isStep) buildNav(park);
    renderNav();
    const modalEl = document.querySelector("#modal-backdrop .modal");
    if (modalEl) modalEl.scrollTop = 0; // don't land mid-way down the next place
    const myToken = ++heroLoadToken;
    const hero = document.getElementById("modal-hero");
    const heroCredit = document.getElementById("modal-hero-credit");
    hero.className = "modal-hero hero-" + park.category;
    hero.style.backgroundImage = "";
    setHeroContent(hero, catIcon(park.category, 66), true);
    heroCredit.hidden = true;
    heroCredit.innerHTML = "";

    // Load off-DOM first, and only paint on a successful load — a broken URL
    // then falls through to the next tier instead of showing an empty box.
    const load = function (url, creditHtml, onFail) {
      const img = new Image();
      img.onload = function () {
        if (myToken !== heroLoadToken) return;
        hero.style.backgroundImage = "url('" + url + "')";
        setHeroContent(hero, "", false);
        hero.classList.add("hero-loaded");
        if (creditHtml) {
          heroCredit.innerHTML = creditHtml;
          heroCredit.hidden = false;
        }
      };
      img.onerror = function () {
        if (myToken !== heroLoadToken) return;
        if (onFail) { onFail(); return; }
        if (heroSpinner) heroSpinner.hidden = true; // nothing left to try; keep the icon
      };
      img.src = url;
    };

    const showAerial = function () {
      const url = aerialUrl(park, AERIAL_PX[0], AERIAL_PX[1]);
      if (!url) { if (heroSpinner) heroSpinner.hidden = true; return; } // no coords
      load(url, 'Satellite imagery &copy; <a href="https://www.esri.com/"' +
                ' target="_blank" rel="noopener">Esri</a>', null);
    };

    if (park.photo) {
      load(park.photo, commonsCredit(park), showAerial);
    } else {
      showAerial();
    }
    prefetchNeighbourHeroes();

    document.getElementById("modal-title").textContent = park.name;
    document.getElementById("modal-address").textContent = park.address || "";
    document.getElementById("modal-desc").textContent = park.description || "";
    document.getElementById("modal-dog-rules").textContent = park.dogRules || "";
    const updEl = document.getElementById("modal-updated");
    if (updEl) {
      const ym = typeof PARKS_UPDATED !== "undefined" && PARKS_UPDATED[park.name];
      const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
      const slug = placeSlug(park);
      updEl.innerHTML = (ym ? "Info last updated " + MONTHS[Number(ym.slice(5, 7)) - 1] + " " + ym.slice(0, 4) + ". " : "") +
        (slug ? '<a href="/place/' + slug + '/#report">Report a change</a>' : "");
      updEl.hidden = !updEl.innerHTML;
    }
    const hoursEl = document.getElementById("modal-hours");
    const isOpen = openNow(park);
    hoursEl.innerHTML = (isOpen === true ? '<span class="open-badge is-open">Open now</span> '
      : isOpen === false ? '<span class="open-badge is-closed">Closed now</span> ' : "") +
      escapeHtml(park.hours || "Check posted signs");

    document.getElementById("modal-badges").innerHTML =
      '<span class="tag ' + (park.type === "off-leash" ? "tag-offleash" : "tag-leashed") + '">' +
        (park.type === "off-leash" ? hdmIcon("off-leash", 14, "fill") + " Off-leash" : hdmIcon("leashed", 14, "fill") + " Leash required") +
      "</span>" +
      '<span class="tag tag-region">' + escapeHtml(CATEGORY_LABEL[park.category] || "Park") + "</span>" +
      '<span class="tag tag-region">' + escapeHtml(park.region || "") + "</span>" +
      (park.uncertain ? '<span class="tag tag-uncertain">' + hdmIcon("warning", 14, "fill") + " Verify before visiting</span>" : "");

    const amenities = document.getElementById("modal-amenities");
    amenities.innerHTML = "";
    (park.amenities || []).forEach(function (a) {
      const li = document.createElement("li");
      const ic = hdmAmenityIcon(a);
      if (ic) li.innerHTML = hdmIcon(ic, 13);
      li.appendChild(document.createTextNode(a));
      amenities.appendChild(li);
    });
    if (!park.amenities || park.amenities.length === 0) {
      const li = document.createElement("li");
      li.textContent = "No info";
      amenities.appendChild(li);
    }

    const dest = park.lat + "," + park.lng;
    document.getElementById("modal-directions").href =
      "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(dest);
    document.getElementById("modal-streetview").href =
      "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(park.name + ", " + (park.address || (park.island || "Hawaii") + ", HI"));

    backdrop.hidden = false;
  }

  function closeModal() {
    backdrop.hidden = true;
    // Keep the highlight only where the strip will show that place's card.
    updateStripVisibility();
    if (!stripActive()) setSelected(null);
  }

  document.getElementById("modal-close").addEventListener("click", closeModal);

  /* ---------- Rules & safety guide ---------- */
  // A full-page section rather than the side-panel component, so the island
  // table has room to read as a table. It also absorbed what used to be the
  // separate About panel — one page, one entry point.
  const guideEl = document.getElementById("guide");

  function openGuide(currentIsland) {
    closeModal();
    // Highlight the reader's own island when the guide is opened from a place,
    // so the table lands as "here's your rule" rather than a generic chart.
    const rows = guideEl.querySelectorAll(".guide-table tbody tr");
    for (let i = 0; i < rows.length; i++) {
      rows[i].classList.toggle("is-current",
        !!currentIsland && rows[i].getAttribute("data-island") === currentIsland);
    }
    guideEl.hidden = false;
    guideEl.scrollTop = 0;
    if (strip) strip.hidden = true;
    if (history.replaceState) history.replaceState(null, "", "#rules");
  }

  function closeGuide() {
    guideEl.hidden = true;
    updateStripVisibility();
    // Keep the filter params: closing the guide shouldn't unfilter a shared link.
    if (history.replaceState) history.replaceState(null, "", location.pathname + location.search);
  }

  document.getElementById("guide-trigger").addEventListener("click", function () { openGuide(); });
  document.getElementById("guide-logo").addEventListener("click", function () { openGuide(); });
  document.getElementById("guide-close").addEventListener("click", closeGuide);
  // Opened from a place, so pass its island through to highlight that row.
  document.getElementById("guide-link").addEventListener("click", function (e) {
    e.stopPropagation();
    const p = navList[navIndex];
    openGuide(p ? p.island : null);
  });

  // Deep link: /#rules opens the guide directly, so it can be linked to from
  // anywhere and crawlers have a stable URL for it.
  if (location.hash === "#rules") openGuide();

  // Click outside the detail panel closes it. The backdrop itself is
  // pointer-events:none (see CSS), so clicks on the map/markers/filter bar
  // reach their real targets first — a marker's own click handler already
  // calls stopPropagation() (swap content, don't close), and a list-card
  // click already manages the panel itself, so both are excluded here to
  // avoid this listener immediately undoing what they just did. The guide
  // triggers are excluded since opening the guide is itself a click "outside"
  // the (now-closing) detail panel.
  document.addEventListener("click", function (e) {
    if (e.target.closest(".modal")) return;
    if (e.target.closest("#guide")) return;
    if (e.target.closest("#guide-trigger") || e.target.closest("#guide-logo")) return;
    if (e.target.closest(".list-card")) return;
    if (!backdrop.hidden) closeModal();
  });

  document.getElementById("modal-prev").addEventListener("click", function (e) {
    e.stopPropagation();
    stepNav(-1);
  });
  document.getElementById("modal-next").addEventListener("click", function (e) {
    e.stopPropagation();
    stepNav(1);
  });

  // Horizontal swipe across the panel steps through nearby places. The panel
  // scrolls vertically, so only act on a flick that is clearly horizontal —
  // otherwise an ordinary scroll would fire it. Listeners are passive: we
  // never preventDefault, so vertical scrolling stays native and smooth.
  (function () {
    const panel = document.querySelector("#modal-backdrop .modal");
    if (!panel) return;
    let sx = 0, sy = 0, st = 0;
    panel.addEventListener("touchstart", function (e) {
      const t = e.changedTouches[0];
      sx = t.clientX; sy = t.clientY; st = Date.now();
    }, { passive: true });
    panel.addEventListener("touchend", function (e) {
      const t = e.changedTouches[0];
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Date.now() - st > 600) return;              // too slow for a flick
      if (Math.abs(dx) < 55) return;                  // too short to be intentional
      if (Math.abs(dx) < Math.abs(dy) * 1.6) return;  // really a vertical scroll
      stepNav(dx < 0 ? 1 : -1);                       // swipe left => next
    }, { passive: true });
  })();

  // Capture phase, so this wins over MapLibre's own arrow-key panning: its
  // handler sits on the map container and would otherwise fire first whenever
  // the canvas still holds focus, panning the map *and* stepping the panel.
  // Only claims the keys while the panel is open — arrow-key panning is
  // untouched the rest of the time.
  document.addEventListener("keydown", function (e) {
    if (backdrop.hidden) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if (e.target && e.target.matches && e.target.matches("input, textarea")) return; // moving the caret
    e.preventDefault();
    e.stopPropagation();
    stepNav(e.key === "ArrowRight" ? 1 : -1);
  }, true);

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    // Innermost thing first, so Escape always undoes the most recent action.
    // A non-empty search box clears itself first (the browser does that for
    // type=search); only an empty one lets Escape fall through.
    if (e.target === searchInput && searchInput.value) return;
    if (!backdrop.hidden) closeModal();
    else if (!guideEl.hidden) closeGuide();
    else if (viewMode === "list") showMapView();
    else if (filterSheet && !filterSheet.hidden) setSheetOpen(false);
    else if (document.body.classList.contains("chrome-hidden")) setChromeHidden(false);
  });

  /* ---------- Utils ---------- */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // schema.org type per category — used only for structured-data markup below.
  const SCHEMA_TYPE = {
    "dog-park": "Park", "park": "Park", "beach": "Beach",
    "trail": "TouristAttraction", "patio": "FoodEstablishment"
  };

  // Generated live from PARKS at load time (not a static hand-maintained
  // blob), so it can never drift out of sync with the dataset.
  function injectStructuredData() {
    const items = PARKS.map(function (p, i) {
      const item = {
        "@type": SCHEMA_TYPE[p.category] || "Place",
        "name": p.name,
        "description": p.description || "",
        "address": { "@type": "PostalAddress", "streetAddress": p.address || "", "addressRegion": "HI", "addressCountry": "US" },
        "geo": { "@type": "GeoCoordinates", "latitude": p.lat, "longitude": p.lng }
      };
      if (p.photo) item.image = p.photo;
      return { "@type": "ListItem", "position": i + 1, "item": item };
    });
    const data = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "WebSite",
          "name": "Hawaii Dog Map",
          "url": "https://hawaiidogmap.com/",
          "description": "Interactive map of dog-friendly parks, beaches, trails, and patios across Oʻahu, Maui, Kauaʻi, and Hawaiʻi Island."
        },
        {
          "@type": "ItemList",
          "name": "Dog-friendly places on Oʻahu, Maui, Kauaʻi, and Hawaiʻi Island",
          "numberOfItems": items.length,
          "itemListElement": items
        }
      ]
    };
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.textContent = JSON.stringify(data);
    document.head.appendChild(script);
  }
  injectStructuredData();

  /* ---------- URL filters (deep links + shareable state) ---------- */
  // Links can open the map already filtered:
  //   ?island=oahu|maui|kauai|hawaii-island   starting view on that island
  //   ?type=dog-parks|parks|beaches|trails|patios
  //   ?leash=off|on
  //   ?q=<search>
  //   ?near=me   ask for location, centre there, list nearest-first
  // Older links still work: ?cat=beach (the category hubs) and ?island=Maui
  // (the island hubs; matched through slugifyName, so any casing works).
  // ?place= is handled separately by openFromQuery() and never touched here.
  // Applied before the map exists, so the first refresh() and fitInitial()
  // already use it. syncUrl() writes the same params back as filters change.
  const LEASH_PARAM = { off: "off-leash", on: "leashed" };
  const CAT_SLUG = {}; // "dog-parks" -> "dog-park", built from the chip labels
  Object.keys(CAT_PLURAL).forEach(function (k) { CAT_SLUG[slugifyName(CAT_PLURAL[k])] = k; });
  const ISLAND_SLUG = {}; // "hawaii-island" -> "Hawaii Island"
  PARKS.forEach(function (p) { if (p.island) ISLAND_SLUG[slugifyName(p.island)] = p.island; });
  let wantNearMe = false;

  function setChipActive(attr, value) {
    document.querySelectorAll("[" + attr + "]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute(attr) === value);
    });
  }

  (function applyQueryFilters() {
    let params;
    try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
    const typeRaw = (params.get("type") || params.get("cat") || "").toLowerCase();
    const cat = CAT_SLUG[typeRaw] || (CAT_PLURAL[typeRaw] ? typeRaw : null);
    if (cat) {
      state.filterCat = cat;
      setChipActive("data-filter-cat", cat);
    }
    const leash = LEASH_PARAM[(params.get("leash") || "").toLowerCase()];
    if (leash) {
      state.filterType = leash;
      setChipActive("data-filter-type", leash);
    }
    const isl = ISLAND_SLUG[slugifyName(params.get("island") || "")];
    if (isl) initialIsland = isl;
    const q = params.get("q");
    if (q && searchInput) {
      searchInput.value = q.slice(0, 60);
      state.queryRaw = searchInput.value.trim();
      state.query = foldText(state.queryRaw);
    }
    wantNearMe = (params.get("near") || "").toLowerCase() === "me";
    if (state.filterCat !== "all" || state.filterType !== "all" || state.query) {
      updateResetVisibility();
      updateFilterSummary(visibleParks().length);
    }
  })();

  // Called after any filter change the visitor makes. Those changes refit to
  // every matching place, so an ?island= starting view no longer describes
  // what's on screen and is dropped.
  function filtersTouched() {
    initialIsland = null;
    syncUrl();
  }

  // Rewrites the filter params to match the current state, in place (no reload,
  // no history entry), so the address bar is always a shareable link. Leaves
  // every other param (?place=, utm_*, …) and the hash alone.
  function syncUrl() {
    if (!history.replaceState) return;
    let params;
    try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
    ["island", "type", "cat", "leash", "q", "near"].forEach(function (k) { params.delete(k); });
    if (initialIsland) params.set("island", slugifyName(initialIsland));
    if (state.filterCat !== "all") params.set("type", slugifyName(CAT_PLURAL[state.filterCat] || state.filterCat));
    if (state.filterType !== "all") params.set("leash", state.filterType === "off-leash" ? "off" : "on");
    if (state.queryRaw) params.set("q", state.queryRaw);
    if (state.userLoc) params.set("near", "me");
    const qs = params.toString();
    history.replaceState(history.state, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
  }

  // The map palette is baked into the style at load, so if the device flips
  // between light and dark while the page is open (sunset auto-switch), reload
  // to rebuild it rather than leave a light map under dark panels.
  if (DARK_QUERY && DARK_QUERY.addEventListener) {
    DARK_QUERY.addEventListener("change", function () { location.reload(); });
  }

  /* ---------- Init ---------- */
  fetch("https://tiles.openfreemap.org/styles/positron")
    .then(function (r) { return r.json(); })
    .then(function (style) { buildMap(augmentStyle(style)); })
    .catch(function () { buildMap(rasterFallbackStyle()); });
})();
