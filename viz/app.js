/* global d3, topojson, maplibregl */

/* Static bins of |% vs rest-of-city mean|: ≤2 gray, then 2–5, 5–10, ≥10. Same hexes as the legend. */
const NEAR_AVERAGE = "#8f8b84";
const CHEAP_BINS = ["#bd7b67", "#a75039", "#8b2e1e"];
const COSTLY_BINS = ["#5d8f9a", "#356875", "#14424e"];

/** ISO 3166-1 numeric ids used by world-atlas */
const CA_IDS = new Set([398, 860, 417, 762, 795]); // KZ, UZ, KG, TJ, TM
/** KZ-only frame with neighbour fringe + locator */
const FIT_IDS_CONTEXT = new Set([398]);
/** Classic Central Asia frame (no locator) */
const FIT_IDS_REGION = new Set([398, 860, 417, 795, 762]); // KZ UZ KG TM TJ
/** Cropped fringe around the frame (Russia, China, Iran, …) */
const NEIGHBOR_IDS = new Set([643, 156, 364, 4, 496, 586, 31]); // RU CN IR AF MN PK AZ

/** Top Kazakhstan cities by population (2024 city estimates); roses fill in as data arrives */
const KZ_TOP_CITIES = [
  { id: "almaty", name: "Almaty", lon: 76.8897, lat: 43.2389, population: 2348103 },
  { id: "astana", name: "Astana", lon: 71.4305, lat: 51.1282, population: 1639176 },
  { id: "shymkent", name: "Shymkent", lon: 69.5901, lat: 42.3419, population: 1294050 },
  { id: "aktobe", name: "Aktobe", lon: 57.1667, lat: 50.2833, population: 598683 },
  { id: "karaganda", name: "Karaganda", lon: 73.125948, lat: 49.799977, population: 533344 },
  { id: "taraz", name: "Taraz", lon: 71.3667, lat: 42.9, population: 487499 },
  { id: "oskemen", name: "Oskemen", lon: 82.6286, lat: 49.9483, population: 360689 },
  { id: "pavlodar", name: "Pavlodar", lon: 76.9674, lat: 52.2873, population: 336073 },
  { id: "atyrau", name: "Atyrau", lon: 51.8833, lat: 47.1167, population: 328616 },
  { id: "semey", name: "Semey", lon: 80.2275, lat: 50.4111, population: 315314 },
  { id: "aktau", name: "Aktau", lon: 51.1722, lat: 43.6481, population: 298716 },
  { id: "kyzylorda", name: "Kyzylorda", lon: 65.5092, lat: 44.8528, population: 287661 },
  { id: "kostanay", name: "Kostanay", lon: 63.6246, lat: 53.2144, population: 277064 },
  { id: "oral", name: "Oral", lon: 51.3667, lat: 51.2333, population: 259361 },
  { id: "turkestan", name: "Turkestan", lon: 68.2518, lat: 43.2973, population: 245606 },
  { id: "petropavl", name: "Petropavl", lon: 69.15, lat: 54.8667, population: 222113 },
];

function priceBin(pct) {
  const a = Math.abs(pct);
  if (a < 5) return 0;
  if (a < 10) return 1;
  return 2;
}

function divergingColor(pct) {
  if (pct == null || Number.isNaN(pct)) return "#b5b1a8";
  if (Math.abs(pct) <= 2) return NEAR_AVERAGE;
  return (pct < 0 ? CHEAP_BINS : COSTLY_BINS)[priceBin(pct)];
}

/** Approx. National Bank rate, Dec 2026 */
const KZT_PER_USD = 470;
const SQFT_PER_M2 = 10.76391041671;
let currency = "USD";
let areaUnit = "m2"; // "m2" | "sqft"
let lang = "en"; // "en" | "ru" | "kk"
/** "context" = KZ + fringe + locator; "region" = Central Asia only */
let mapMode = "region";
let i18nCatalog = null;

function t(key, vars = {}) {
  const pack = i18nCatalog?.[lang] || i18nCatalog?.en || {};
  let s = pack[key] ?? i18nCatalog?.en?.[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    s = s.replaceAll(`{${k}}`, String(v));
  }
  return s;
}

function localeTag() {
  return i18nCatalog?.[lang]?.locale || "en-US";
}

function cityName(id, fallback = "") {
  return i18nCatalog?.[lang]?.cities?.[id] || i18nCatalog?.en?.cities?.[id] || fallback || id;
}

function countryName(id) {
  return i18nCatalog?.[lang]?.countries?.[id] || i18nCatalog?.en?.countries?.[id] || id;
}

/** Anchor points for country labels on the KZ-framed map */
const COUNTRY_LABELS = [
  { id: "kz", lon: 66.0, lat: 48.1, focus: true },
  { id: "ru", lon: 57.1, lat: 55.7 },
  { id: "cn", lon: 85.8, lat: 43.6 },
  { id: "uz", lon: 62.6, lat: 42.15 },
  { id: "tm", lon: 58.0, lat: 40.05 },
  { id: "kg", lon: 74.3, lat: 41.25 },
];

const DIRECTION_CODES = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
];

function directionLabel(codeOrIndex) {
  const dirs =
    i18nCatalog?.[lang]?.directions ||
    i18nCatalog?.en?.directions ||
    DIRECTION_CODES;
  const idx =
    typeof codeOrIndex === "number"
      ? codeOrIndex
      : DIRECTION_CODES.indexOf(codeOrIndex);
  if (idx < 0) return String(codeOrIndex ?? "");
  return dirs[idx] ?? DIRECTION_CODES[idx] ?? String(codeOrIndex);
}

function renderCompassLegend() {
  const svg = d3.select("#legend-compass");
  if (svg.empty()) return;

  const labels =
    i18nCatalog?.[lang]?.directions ||
    i18nCatalog?.en?.directions ||
    DIRECTION_CODES;

  // Fan N → E (5 of 16 sectors), same footprint as other legend SVGs
  const width = 120;
  const height = 78;
  const cx = 16;
  const cy = 66;
  const innerR = 6;
  const outerR = 46;
  const labelR = 58;
  const halfDeg = 11.25;
  const nShow = 5;

  svg.attr("viewBox", `0 0 ${width} ${height}`);
  svg.selectAll("*").remove();

  const g = svg.append("g").attr("transform", `translate(${cx},${cy})`);
  const arc = d3.arc().innerRadius(innerR).outerRadius(outerR);

  for (let i = 0; i < nShow; i++) {
    const midDeg = i * 22.5;
    const start = ((midDeg - halfDeg) * Math.PI) / 180;
    const end = ((midDeg + halfDeg) * Math.PI) / 180;
    const mid = (midDeg * Math.PI) / 180;

    g.append("path")
      .attr("class", "legend-dir-wedge")
      .attr("d", arc({ startAngle: start, endAngle: end }));

    const isCardinal = i % 4 === 0;
    const isOrdinal = i % 2 === 0 && !isCardinal;
    g.append("text")
      .attr(
        "class",
        `legend-dir-label${
          isCardinal
            ? " legend-dir-label--cardinal"
            : isOrdinal
              ? " legend-dir-label--ordinal"
              : ""
        }`
      )
      .attr("x", labelR * Math.sin(mid))
      .attr("y", -labelR * Math.cos(mid))
      .text(labels[i]);
  }
}

function formatNumber(n) {
  if (n == null) return "—";
  return Number(n).toLocaleString(localeTag());
}

function formatPct(v) {
  if (v == null) return "—";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toFixed(1)}%`;
}

function currencySymbol() {
  return currency === "USD" ? "$" : "₸";
}

function syncUnitButtons() {
  document.querySelectorAll("[data-cycle]").forEach((btn) => {
    if (btn.dataset.cycle === "currency") btn.textContent = currency === "USD" ? "$" : "₸";
    if (btn.dataset.cycle === "area") btn.textContent = areaUnit === "m2" ? "m²" : "sqft";
  });
}

function areaLabel() {
  return areaUnit === "sqft" ? t("areaSqft") : t("areaM2");
}

function priceColHeading() {
  return t("colMeanPrice", { symbol: currencySymbol(), area: areaLabel() });
}

function medianColHeading() {
  return t("colMedianPrice", { symbol: currencySymbol(), area: areaLabel() });
}

function applyStaticI18n() {
  document.documentElement.lang = t("htmlLang");
  document.title = t("docTitle");
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (!key) return;
    if (el instanceof SVGTextElement || el.tagName === "text") {
      el.textContent = t(key);
    } else {
      el.textContent = t(key);
    }
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const key = el.getAttribute("data-i18n-aria");
    if (key) el.setAttribute("aria-label", t(key));
  });
  // Legend price title depends on area unit
  const priceLegend = document.querySelector(".legend-block--price h2");
  if (priceLegend) {
    priceLegend.textContent = areaUnit === "sqft" ? t("legendPriceSqft") : t("legendPrice");
  }
  // Area toggle button labels
  document.querySelectorAll('.segmented[data-i18n-aria="ariaArea"] button').forEach((btn) => {
    if (btn.dataset.area === "m2") btn.textContent = t("areaM2");
    if (btn.dataset.area === "sqft") btn.textContent = t("areaSqft");
  });
  document.querySelectorAll('.segmented[data-i18n-aria="ariaMapMode"] button').forEach((btn) => {
    if (btn.dataset.map === "context") btn.textContent = t("mapModeContext");
    if (btn.dataset.map === "region") btn.textContent = t("mapModeRegion");
  });
}

/** @param {number|null|undefined} vKztPerM2 price in KZT per m² */
function formatMoney(vKztPerM2, { withUnit = true } = {}) {
  if (vKztPerM2 == null) return "—";
  let v = vKztPerM2;
  if (areaUnit === "sqft") v /= SQFT_PER_M2;
  if (currency === "USD") v /= KZT_PER_USD;
  const amount = formatNumber(Math.round(v));
  const money = currency === "USD" ? `$${amount}` : `${amount} ₸`;
  return withUnit ? `${money}/${areaLabel()}` : money;
}

function wedgePath(innerR, outerR, startAngle, endAngle) {
  return d3
    .arc()
    .innerRadius(innerR)
    .outerRadius(outerR)
    .startAngle(startAngle)
    .endAngle(endAngle)();
}

async function loadJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Failed to load ${path}`);
  return res.json();
}

function drawRose(g, cityData, radius) {
  const sectorAngle = (2 * Math.PI) / cityData.n_sectors;
  const innerR = radius * 0.08;
  const maxN = d3.max(cityData.sectors, (d) => d.n) || 1;
  const radiusForN = d3.scaleSqrt().domain([0, maxN]).range([radius * 0.42, radius]);

  const wedges = g
    .selectAll("path.rose-wedge")
    .data(cityData.sectors)
    .join("path")
    .attr("class", "rose-wedge")
    .attr("d", (d) => {
      const mid = (d.compass_mid_deg * Math.PI) / 180;
      const half = sectorAngle / 2;
      return wedgePath(innerR, radiusForN(d.n || 0), mid - half, mid + half);
    })
    .attr("fill", (d) => divergingColor(d.pct_vs_city_mean));

  g.append("circle").attr("class", "rose-ring").attr("r", radius);

  return wedges;
}

function drawRosePlaceholder(g, radius, nSectors = 16) {
  const sectorAngle = (2 * Math.PI) / nSectors;
  const innerR = radius * 0.08;

  g.selectAll("path.placeholder-wedge")
    .data(d3.range(nSectors))
    .join("path")
    .attr("class", "placeholder-wedge")
    .attr("d", (i) => {
      const mid = i * sectorAngle;
      const half = sectorAngle / 2;
      return wedgePath(innerR, radius, mid - half, mid + half);
    });

  g.append("circle").attr("class", "placeholder-ring").attr("r", radius);
}

/** Fixed export page width — map/header/legend/footer share one figure */
const EXPORT_WIDTH = 2400;
const EXPORT_PAD = 72;
const EXPORT_CONTENT_W = EXPORT_WIDTH - EXPORT_PAD * 2;
const EXPORT_MAP_H = Math.round(EXPORT_CONTENT_W * 0.74);
const EXPORT_NS = "http://www.w3.org/2000/svg";

const MAP_EXPORT_CSS = `
  .country { fill: #b9b5ab; stroke: none; stroke-linejoin: round; }
  .country.is-focus { fill: #ddd9d0; }
  .country-mesh { fill: none; stroke: #ffffff; stroke-width: 0.9pt; stroke-linejoin: round; stroke-linecap: round; }
  .water, .water--sea, .water--lagoon { fill: #ebffff; stroke: #ebffff; stroke-width: 0.5; stroke-linejoin: round; }
  .city-leader { stroke: #171a1c; stroke-width: 1; fill: none; stroke-linejoin: miter; stroke-linecap: butt; }
  .city-anchor { fill: #171a1c; stroke: #ffffff; stroke-width: 1.25; }
  .city-label, .scale-bar-label { font-family: Manrope, system-ui, sans-serif; font-weight: 500; fill: #171a1c; stroke: none; }
  .country-label, .country-label--focus { font-family: Manrope, system-ui, sans-serif; font-style: italic; font-weight: 500; fill: #171a1c; stroke: none; }
  .rose-ring { fill: none; stroke: #000; stroke-width: 1.15; stroke-dasharray: 3.5 6; }
  .placeholder-wedge { fill: rgba(201, 206, 212, 0.35); stroke: rgba(28, 33, 36, 0.12); stroke-width: 0.5; }
  .placeholder-ring { fill: none; stroke: #000; stroke-width: 1.1; stroke-dasharray: 3.5 6; }
  .rose-wedge { stroke: #ffffff; stroke-width: 0.55; stroke-linejoin: round; }
  .scale-bar-line, .scale-bar-tick { stroke: #171a1c; stroke-width: 1.5; stroke-linecap: square; }
  .locator-frame { fill: #ffffff; stroke: none; }
  .locator-border { fill: none; stroke: #171a1c; stroke-width: 1; }
  .locator-land { fill: #b9b5ab; stroke: none; }
  .locator-land--focus { fill: #ddd9d0; }
  .locator-highlight { fill: none; stroke: #171a1c; stroke-width: 1; }
  .export-title { font-family: Fraunces, Georgia, serif; font-weight: 550; fill: #171a1c; }
  .export-body { font-family: Manrope, system-ui, sans-serif; font-weight: 500; fill: #171a1c; }
  .export-muted { font-family: Manrope, system-ui, sans-serif; font-weight: 500; fill: #171a1c; }
  .legend-petal { fill: none; stroke: rgba(28, 33, 36, 0.7); stroke-width: 1.15; stroke-dasharray: 3 2.5; }
  .legend-petal-caption, .legend-dir-label, .legend-nested-label { font-family: Manrope, system-ui, sans-serif; font-weight: 500; fill: #171a1c; }
  .legend-dir-wedge { fill: none; stroke: rgba(28, 33, 36, 0.7); stroke-width: 1.15; stroke-dasharray: 3 2.5; }
  .legend-ring { fill: none; stroke: rgba(28, 33, 36, 0.55); stroke-width: 1; }
`;

const LEGEND_BAR_COLORS = [
  "#8b2e1e",
  "#a75039",
  "#bd7b67",
  "#8f8b84",
  "#5d8f9a",
  "#356875",
  "#14424e",
];

let embeddedExportFontsCss = null;

function bufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function loadEmbeddedExportFontsCss() {
  if (embeddedExportFontsCss != null) return embeddedExportFontsCss;
  try {
    const cssUrl =
      "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,550&family=Manrope:ital,wght@0,500;1,500&display=swap";
    let cssText = await fetch(cssUrl).then((r) => {
      if (!r.ok) throw new Error(`font css ${r.status}`);
      return r.text();
    });
    const urls = [...cssText.matchAll(/url\(([^)]+)\)/g)].map((m) =>
      m[1].replace(/['"]/g, "")
    );
    for (const url of [...new Set(urls)]) {
      const res = await fetch(url);
      if (!res.ok) continue;
      const mime =
        (url.includes(".woff2") && "font/woff2") ||
        (url.includes(".woff") && "font/woff") ||
        res.headers.get("content-type") ||
        "font/woff2";
      const dataUrl = `data:${mime};base64,${bufferToBase64(await res.arrayBuffer())}`;
      cssText = cssText.split(url).join(dataUrl);
    }
    embeddedExportFontsCss = cssText;
  } catch (err) {
    console.warn("Could not embed fonts for export", err);
    embeddedExportFontsCss = "";
  }
  return embeddedExportFontsCss;
}

function svgEl(name, attrs = {}) {
  const el = document.createElementNS(EXPORT_NS, name);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) el.setAttribute(k, String(v));
  }
  return el;
}

function measureTextWidth(text, font) {
  const canvas = measureTextWidth._c || (measureTextWidth._c = document.createElement("canvas"));
  const ctx = canvas.getContext("2d");
  ctx.font = font;
  return ctx.measureText(text).width;
}

function wrapTextLines(text, maxWidth, font) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let line = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const next = `${line} ${words[i]}`;
    if (measureTextWidth(next, font) <= maxWidth) line = next;
    else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

function appendTextBlock(parent, lines, x, y, lineHeight, className, fontSize, anchor = "start") {
  let cursor = y;
  lines.forEach((line, i) => {
    const text = svgEl("text", {
      class: className,
      x,
      y: cursor,
      "font-size": fontSize,
      "text-anchor": anchor,
    });
    text.textContent = line;
    parent.appendChild(text);
    if (i < lines.length - 1) cursor += lineHeight;
  });
  // Last baseline — callers add their own gap after this
  return cursor;
}

function cloneLegendSvg(id, x, y, w = 120, h = 78) {
  const source = document.querySelector(id);
  if (!source) return null;
  const nested = svgEl("svg", {
    x,
    y,
    width: w,
    height: h,
    viewBox: source.getAttribute("viewBox") || `0 0 ${w} ${h}`,
    overflow: "visible",
  });
  nested.innerHTML = source.innerHTML;
  return nested;
}

function buildExportLegend(parent, x, y, width) {
  const titleSize = 28;
  const noteSize = 22;
  const blockGap = 36;
  const svgH = 96;
  let cursorX = x;
  const top = y;

  // Price block
  const priceTitle =
    document.querySelector(".legend-block--price h2")?.textContent?.trim() || t("legendPrice");
  const cheap =
    document.querySelector(".legend-end--cheap")?.textContent?.trim() || t("legendCheaper");
  const costly =
    document.querySelector(".legend-end--costly")?.textContent?.trim() || t("legendCostlier");
  const priceW = 420;
  appendTextBlock(parent, [priceTitle], cursorX, top + 24, 32, "export-body", titleSize);
  const ends = svgEl("text", {
    class: "export-body",
    x: cursorX,
    y: top + 56,
    "font-size": noteSize,
  });
  ends.textContent = `${cheap}    ${costly}`;
  parent.appendChild(ends);

  const ticks = [
    { label: "−10%", at: 1 / 7 },
    { label: "−5%", at: 2 / 7 },
    { label: "±2%", at: 0.5 },
    { label: "+5%", at: 5 / 7 },
    { label: "+10%", at: 6 / 7 },
  ];
  const tickY = top + 86;
  ticks.forEach(({ label, at }) => {
    const tick = svgEl("text", {
      class: "export-body",
      x: cursorX + at * priceW,
      y: tickY,
      "font-size": 18,
      "text-anchor": "middle",
    });
    tick.textContent = label;
    parent.appendChild(tick);
  });

  const barY = top + 98;
  const barH = 28;
  const cellW = priceW / LEGEND_BAR_COLORS.length;
  LEGEND_BAR_COLORS.forEach((color, i) => {
    parent.appendChild(
      svgEl("rect", {
        x: cursorX + i * cellW,
        y: barY,
        width: cellW,
        height: barH,
        fill: color,
      })
    );
  });

  cursorX += priceW + blockGap;
  // Height to the last legend note baseline, without extra empty band under the columns
  const legendH = Math.max(barY + barH - top, 36 + svgH + 22) + 4;

  const sizeBlocks = [
    {
      title: document.querySelector(".legend-size-item--compass strong")?.textContent?.trim(),
      note: document.querySelector(".legend-size-item--compass .legend-size-note")?.textContent?.trim(),
      svg: "#legend-compass",
    },
    {
      title: document.querySelector(".legend-size-item--nested strong")?.textContent?.trim(),
      note: document.querySelector(".legend-size-item--nested .legend-size-note")?.textContent?.trim(),
      svg: "#legend-city-listings",
    },
    {
      title: document.querySelector(".legend-size-item--petals strong")?.textContent?.trim(),
      note: document.querySelector(".legend-size-item--petals .legend-size-note")?.textContent?.trim(),
      svg: ".legend-petal-svg",
    },
  ];

  for (const block of sizeBlocks) {
    // Column rules — a touch stronger than on-screen so they survive the large export
    const ruleX = cursorX - blockGap / 2;
    parent.appendChild(
      svgEl("line", {
        x1: ruleX,
        y1: top + 2,
        x2: ruleX,
        y2: top + legendH - 2,
        stroke: "#c5c4bf",
        "stroke-width": 2,
        "stroke-linecap": "square",
      })
    );

    appendTextBlock(
      parent,
      [block.title || ""],
      cursorX,
      top + 24,
      30,
      "export-body",
      titleSize
    );
    const cloned = cloneLegendSvg(block.svg, cursorX, top + 36, 150, svgH);
    if (cloned) parent.appendChild(cloned);
    appendTextBlock(
      parent,
      [block.note || ""],
      cursorX,
      top + 36 + svgH + 22,
      26,
      "export-body",
      noteSize
    );
    cursorX += 170 + blockGap;
  }

  return legendH;
}

function unionBBox(boxes) {
  const valid = boxes.filter((b) => b && Number.isFinite(b.width) && b.width > 0);
  if (!valid.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of valid) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function prepareMapClone(source) {
  const clone = source.cloneNode(true);
  clone.removeAttribute("role");
  clone.removeAttribute("aria-label");
  clone.removeAttribute("width");
  clone.removeAttribute("height");
  clone.removeAttribute("id");
  clone.querySelectorAll(".is-active").forEach((el) => el.classList.remove("is-active"));

  // Crop to drawn geography + roses, not the tall empty SVG frame
  let box = null;
  try {
    box = unionBBox([
      source.querySelector(".map-layer")?.getBBox(),
      source.querySelector(".cities-layer")?.getBBox(),
      source.querySelector(".scale-bar")?.getBBox(),
      source.querySelector(".locator")?.getBBox(),
    ]);
  } catch {
    box = null;
  }

  const fullW = source.viewBox?.baseVal?.width || source.clientWidth || EXPORT_CONTENT_W;
  const fullH = source.viewBox?.baseVal?.height || source.clientHeight || EXPORT_MAP_H;
  const padX = 12;
  const padY = 4;
  const viewX = box ? box.x - padX : 0;
  const viewY = box ? box.y - padY : 0;
  const viewW = box ? box.width + padX * 2 : fullW;
  const viewH = box ? box.height + padY * 2 : fullH;
  const exportH = Math.round(EXPORT_CONTENT_W * (viewH / viewW));

  clone.setAttribute("viewBox", `${viewX} ${viewY} ${viewW} ${viewH}`);
  clone.setAttribute("width", String(EXPORT_CONTENT_W));
  clone.setAttribute("height", String(exportH));
  clone.setAttribute("x", String(EXPORT_PAD));
  return { node: clone, height: exportH };
}

async function buildExportSvg() {
  const source = document.querySelector("#map");
  if (!source) return null;
  await document.fonts.ready;
  const fontCss = await loadEmbeddedExportFontsCss();

  const title =
    document.querySelector(".page-header h1")?.textContent?.trim() || t("title");
  const lede =
    document.querySelector(".page-header .lede")?.textContent?.replace(/\s+/g, " ").trim() ||
    t("lede");
  const footerLines = [
    ...document.querySelectorAll(".page-footer p"),
  ].map((p) => p.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);

  const root = svgEl("svg", {
    xmlns: EXPORT_NS,
    width: EXPORT_WIDTH,
    height: 1000,
    viewBox: `0 0 ${EXPORT_WIDTH} 1000`,
  });

  const style = svgEl("style");
  style.textContent = `${fontCss}\n${MAP_EXPORT_CSS}`;
  root.appendChild(style);
  root.appendChild(svgEl("rect", { width: "100%", height: "100%", fill: "#ffffff" }));

  let y = EXPORT_PAD + 8;
  const titleSize = 108;
  const titleLines = wrapTextLines(
    title,
    EXPORT_CONTENT_W,
    `550 ${titleSize}px Fraunces, Georgia, serif`
  );
  y = appendTextBlock(
    root,
    titleLines,
    EXPORT_WIDTH / 2,
    y + titleSize * 0.85,
    titleSize * 1.05,
    "export-title",
    titleSize,
    "middle"
  );

  const ledeSize = 28;
  const ledeLines = wrapTextLines(
    lede,
    EXPORT_CONTENT_W,
    `500 ${ledeSize}px Manrope, system-ui, sans-serif`
  );
  y = appendTextBlock(
    root,
    ledeLines,
    EXPORT_PAD,
    y + ledeSize + 44,
    ledeSize * 1.4,
    "export-body",
    ledeSize
  );
  y += 48;

  const legendH = buildExportLegend(root, EXPORT_PAD, y, EXPORT_CONTENT_W);
  // Simplified sits tight; scientific is in between tight and a full gap
  y += mapMode === "region" ? legendH - 90 : legendH - 30;

  const mapExport = prepareMapClone(source);
  mapExport.node.setAttribute("y", String(y));
  root.appendChild(mapExport.node);
  y += mapExport.height + 36;

  const footerSize = 24;
  const footerFont = `500 ${footerSize}px Manrope, system-ui, sans-serif`;
  for (const para of footerLines) {
    const lines = wrapTextLines(para, EXPORT_CONTENT_W, footerFont);
    y = appendTextBlock(
      root,
      lines,
      EXPORT_PAD,
      y + footerSize,
      footerSize * 1.4,
      "export-body",
      footerSize
    );
    y += 18;
  }

  y += EXPORT_PAD - 18;
  root.setAttribute("height", String(Math.ceil(y)));
  root.setAttribute("viewBox", `0 0 ${EXPORT_WIDTH} ${Math.ceil(y)}`);
  return root;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function exportMapSvg() {
  const clone = await buildExportSvg();
  if (!clone) return;
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    new XMLSerializer().serializeToString(clone);
  downloadBlob(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }), "cheaper-side-of-town.svg");
}

async function exportMapPng() {
  const clone = await buildExportSvg();
  if (!clone) return;
  const height = Math.ceil(Number(clone.getAttribute("height")) || EXPORT_MAP_H);
  const xml = new XMLSerializer().serializeToString(clone);
  const svgUrl = URL.createObjectURL(
    new Blob([xml], { type: "image/svg+xml;charset=utf-8" })
  );
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = EXPORT_WIDTH;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, EXPORT_WIDTH, height);
    ctx.drawImage(img, 0, 0, EXPORT_WIDTH, height);
    URL.revokeObjectURL(svgUrl);
    canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, "cheaper-side-of-town.png");
    }, "image/png");
  };
  img.onerror = () => {
    URL.revokeObjectURL(svgUrl);
    console.error("PNG export failed");
  };
  img.src = svgUrl;
}

function setupTooltip(stage) {
  const tip = d3.select(stage).append("div").attr("class", "tooltip");
  const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  let activeKey = null;

  function place(event, html) {
    const rect = stage.getBoundingClientRect();
    const pad = 8;
    const gap = 10;
    const tipEl = tip.node();

    tip
      .html(html)
      .classed("is-on", true)
      .classed("is-below", false)
      .style("left", "0px")
      .style("top", "0px");

    const tw = tipEl.offsetWidth;
    const th = tipEl.offsetHeight;
    let x = event.clientX - rect.left + stage.scrollLeft;
    let y = event.clientY - rect.top + stage.scrollTop;

    const minX = pad + tw / 2;
    const maxX = stage.clientWidth + stage.scrollLeft - pad - tw / 2;
    x = Math.min(Math.max(x, minX), Math.max(minX, maxX));

    const localY = y - stage.scrollTop;
    const spaceAbove = localY - pad;
    const spaceBelow = stage.clientHeight - localY - pad;
    const below = spaceAbove < th + gap && spaceBelow >= spaceAbove;
    if (below) {
      // tip sits at y+gap … y+gap+th
      const maxY = stage.scrollTop + stage.clientHeight - pad - gap - th;
      y = Math.min(y, Math.max(stage.scrollTop + pad, maxY));
    } else {
      // tip sits at y-gap-th … y-gap
      const minY = stage.scrollTop + pad + gap + th;
      y = Math.max(y, minY);
    }

    tip
      .classed("is-below", below)
      .style("left", `${x}px`)
      .style("top", `${y}px`);
  }

  stage.addEventListener("pointerdown", (event) => {
    if (!tip.classed("is-on")) return;
    if (event.target.closest?.(".rose-wedge, .city--placeholder")) return;
    activeKey = null;
    tip.classed("is-on", false);
  });

  return {
    canHover,
    show(event, html, key = null) {
      activeKey = key;
      place(event, html);
    },
    toggle(event, html, key) {
      if (activeKey === key && tip.classed("is-on")) {
        activeKey = null;
        tip.classed("is-on", false);
        return false;
      }
      activeKey = key;
      place(event, html);
      return true;
    },
    hide() {
      activeKey = null;
      tip.classed("is-on", false);
    },
  };
}

function ringArea(ring) {
  // Absolute spherical-ish planar shoelace in lon/lat degrees
  let sum = 0;
  for (let i = 0, n = ring.length - 1; i < n; i += 1) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return Math.abs(sum) / 2;
}

function largestPolygonGeometry(geometry) {
  if (!geometry) return null;
  if (geometry.type === "Polygon") return geometry;
  if (geometry.type !== "MultiPolygon" || !geometry.coordinates?.length) {
    return geometry;
  }
  let best = geometry.coordinates[0];
  let bestArea = -1;
  for (const poly of geometry.coordinates) {
    const ring = poly?.[0];
    if (!ring?.length) continue;
    const area = ringArea(ring);
    if (area > bestArea) {
      bestArea = area;
      best = poly;
    }
  }
  return { type: "Polygon", coordinates: best };
}

function planarBounds(geometry) {
  // Lon/lat min-max — immune to d3-geo spherical winding surprises
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  const walk = (coords) => {
    if (!coords?.length) return;
    if (typeof coords[0] === "number") {
      const x = coords[0];
      const y = coords[1];
      if (Number.isFinite(x) && Number.isFinite(y)) {
        found = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      return;
    }
    for (const c of coords) walk(c);
  };
  walk(geometry?.coordinates);
  if (found && maxX > minX && maxY > minY) {
    return [
      [minX, minY],
      [maxX, maxY],
    ];
  }
  return d3.geoBounds({ type: "Feature", properties: {}, geometry });
}

function ringSignedArea(ring) {
  let sum = 0;
  for (let i = 0, n = ring.length - 1; i < n; i += 1) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return sum / 2;
}

/** MapLibre/GeoJSON expect CCW exteriors and CW holes. */
function ensureGeoJsonWinding(geometry) {
  if (!geometry?.coordinates) return geometry;
  const fixPolygon = (rings) =>
    rings.map((ring, i) => {
      if (!ring?.length) return ring;
      const area = ringSignedArea(ring);
      const wantCcw = i === 0; // exterior CCW, holes CW
      const isCcw = area > 0;
      return wantCcw === isCcw ? ring : ring.slice().reverse();
    });
  if (geometry.type === "Polygon") {
    return { type: "Polygon", coordinates: fixPolygon(geometry.coordinates) };
  }
  if (geometry.type === "MultiPolygon") {
    return {
      type: "MultiPolygon",
      coordinates: geometry.coordinates.map(fixPolygon),
    };
  }
  return geometry;
}

/** Web Mercator without d3-geo spherical winding — safe for thumbs. */
function planarMercatorProject(lon, lat) {
  const x = (lon * Math.PI) / 180;
  const latRad = (lat * Math.PI) / 180;
  const y = Math.log(Math.tan(Math.PI / 4 + latRad / 2));
  return [x, y];
}

function fitPlanarMercator(bounds, size, pad) {
  const [[minLon, minLat], [maxLon, maxLat]] = bounds;
  const corners = [
    planarMercatorProject(minLon, minLat),
    planarMercatorProject(maxLon, minLat),
    planarMercatorProject(maxLon, maxLat),
    planarMercatorProject(minLon, maxLat),
  ];
  const minX = Math.min(...corners.map((p) => p[0]));
  const maxX = Math.max(...corners.map((p) => p[0]));
  const minY = Math.min(...corners.map((p) => p[1]));
  const maxY = Math.max(...corners.map((p) => p[1]));
  const inner = size - pad * 2;
  const scale = Math.min(inner / (maxX - minX || 1), inner / (maxY - minY || 1));
  const x0 = pad + (inner - (maxX - minX) * scale) / 2;
  const y0 = pad + (inner - (maxY - minY) * scale) / 2;
  return (lon, lat) => {
    const [x, y] = planarMercatorProject(lon, lat);
    return [x0 + (x - minX) * scale, y0 + (maxY - y) * scale];
  };
}

function projectRingPath(project, ring) {
  let d = "";
  let started = false;
  for (const c of ring || []) {
    const p = project(c[0], c[1]);
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    d += `${started ? "L" : "M"}${p[0].toFixed(2)},${p[1].toFixed(2)}`;
    started = true;
  }
  return started ? `${d}Z` : "";
}

function priceHistSpark(city) {
  const hist = city?.price_histogram;
  const counts = hist?.counts;
  if (!counts?.length) {
    return `<span class="price-hist-empty">—</span>`;
  }

  const width = 72;
  const height = 28;
  const padX = 1;
  const padY = 2;
  const gap = 1;
  const n = counts.length;
  const maxCount = Math.max(...counts, 1);
  const innerW = width - padX * 2;
  const barW = Math.max(1, (innerW - gap * (n - 1)) / n);
  const chartH = height - padY * 2;
  const edges = hist.edges || [];
  const lo = edges[0];
  const hi = edges[edges.length - 1];
  const median = city.city_median_price_per_m2;
  const title = t("histTitle", { area: areaLabel() });

  const bars = counts
    .map((count, i) => {
      const h = (count / maxCount) * chartH;
      const x = padX + i * (barW + gap);
      const y = padY + (chartH - h);
      return (
        `<rect class="price-hist-bar" x="${x.toFixed(2)}" y="${y.toFixed(2)}" ` +
        `width="${barW.toFixed(2)}" height="${Math.max(h, 0.5).toFixed(2)}" />`
      );
    })
    .join("");

  let medianLine = "";
  if (
    median != null &&
    lo != null &&
    hi != null &&
    Number.isFinite(lo) &&
    Number.isFinite(hi) &&
    hi > lo
  ) {
    const tMed = Math.min(1, Math.max(0, (median - lo) / (hi - lo)));
    const x = padX + tMed * innerW;
    medianLine =
      `<line class="price-hist-median" x1="${x.toFixed(2)}" y1="${padY}" ` +
      `x2="${x.toFixed(2)}" y2="${(padY + chartH).toFixed(2)}" />`;
  }

  return (
    `<svg class="price-hist-spark" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}" title="${title}">` +
    bars +
    medianLine +
    `</svg>`
  );
}

function studyAreaThumb(area) {
  const size = 56;
  const pad = 4;
  if (!area?.center && !area?.boundary) {
    return `<svg class="study-thumb is-empty" width="${size}" height="${size}" aria-hidden="true"></svg>`;
  }

  const [lon, lat] = area.center || [0, 0];
  const boundaryGeom =
    largestPolygonGeometry(area.boundary) ||
    d3.geoCircle().center([lon, lat]).radius(10 / 111.32)();

  const bounds = planarBounds(boundaryGeom);
  const project = fitPlanarMercator(bounds, size, pad);
  const [cx, cy] = project(lon, lat);
  const outline = projectRingPath(project, boundaryGeom.coordinates?.[0]);
  const all = area.points || [];
  const step = Math.max(1, Math.ceil(all.length / 180));
  const dots = all
    .filter((_, i) => i % step === 0)
    .map((pt) => {
      const lonLat = Array.isArray(pt) ? pt : [pt.lon, pt.lat];
      const p = project(lonLat[0], lonLat[1]);
      if (!p) return "";
      return `<circle class="study-dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="0.9" />`;
    })
    .join("");

  return (
    `<svg class="study-thumb" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">` +
    `<path class="study-circle" d="${outline}" />` +
    dots +
    `<circle class="study-center" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="1.6" />` +
    `</svg>`
  );
}

async function main() {
  const [topology, bundle, water, studyAreas, i18n] = await Promise.all([
    loadJSON("./data/countries-50m.json"),
    loadJSON("./data/cities_sectors.json"),
    loadJSON("./data/water_bodies.geojson"),
    loadJSON("./data/study_areas.json"),
    loadJSON("./i18n.json"),
  ]);
  i18nCatalog = i18n;
  const savedLang = localStorage.getItem("viz-lang");
  if (savedLang && i18nCatalog[savedLang]) lang = savedLang;
  const savedMap = localStorage.getItem("viz-map-mode");
  if (savedMap === "context" || savedMap === "region") mapMode = savedMap;
  const isRegion = mapMode === "region";

  // English stays first. Russian and Kazakh swap so neither looks preferred.
  const langGroup = document.querySelector('.segmented[data-i18n-aria="ariaLanguage"]');
  if (langGroup) {
    const buttons = Array.from(langGroup.querySelectorAll("button"));
    const en = buttons.find((btn) => btn.dataset.lang === "en");
    const rest = buttons.filter((btn) => btn !== en);
    if (Math.random() < 0.5) rest.reverse();
    if (en) langGroup.appendChild(en);
    rest.forEach((btn) => langGroup.appendChild(btn));
  }

  if (lang === "en") {
    currency = "USD";
    areaUnit = "m2";
  }
  syncUnitButtons();
  applyStaticI18n();
  document.querySelectorAll('.segmented[data-i18n-aria="ariaLanguage"] button').forEach((btn) => {
    const on = btn.dataset.lang === lang;
    btn.classList.toggle("is-active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
  document.querySelectorAll('.segmented[data-i18n-aria="ariaMapMode"] button').forEach((btn) => {
    const on = btn.dataset.map === mapMode;
    btn.classList.toggle("is-active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });

  const byId = new Map((bundle.cities || []).map((c) => [c.id, c]));
  const liveCities = bundle.cities || [];

  const countries = topojson.feature(topology, topology.objects.countries);
  const fitIds = isRegion ? FIT_IDS_REGION : FIT_IDS_CONTEXT;
  const mapIds = isRegion ? new Set(CA_IDS) : new Set([...CA_IDS, ...NEIGHBOR_IDS]);
  // Keep neighbour pieces that actually touch the KZ frame.
  // Do NOT drop by lon-span: Russia's mainland crosses the antimeridian and would vanish.
  const FRINGE = { minLon: 40, maxLon: 96, minLat: 38, maxLat: 58 };
  function regionalizeFeature(feature) {
    const geom = feature?.geometry;
    if (!geom) return feature;
    const polys =
      geom.type === "Polygon"
        ? [geom.coordinates]
        : geom.type === "MultiPolygon"
          ? geom.coordinates
          : [];
    const kept = [];
    for (const poly of polys) {
      let hit = false;
      for (const ring of poly) {
        for (const c of ring) {
          if (
            c[0] >= FRINGE.minLon &&
            c[0] <= FRINGE.maxLon &&
            c[1] >= FRINGE.minLat &&
            c[1] <= FRINGE.maxLat
          ) {
            hit = true;
            break;
          }
        }
        if (hit) break;
      }
      if (hit) kept.push(poly);
    }
    if (!kept.length) return null;
    return {
      ...feature,
      geometry:
        kept.length === 1
          ? { type: "Polygon", coordinates: kept[0] }
          : { type: "MultiPolygon", coordinates: kept },
    };
  }
  const mapFeatures = countries.features
    .filter((f) => mapIds.has(Number(f.id)))
    .map((f) =>
      !isRegion && NEIGHBOR_IDS.has(Number(f.id)) ? regionalizeFeature(f) : f
    )
    .filter(Boolean)
    .sort((a, b) => Number(Number(a.id) === 398) - Number(Number(b.id) === 398));
  const fitFeatures = {
    type: "FeatureCollection",
    features: mapFeatures.filter((f) => fitIds.has(Number(f.id))),
  };
  const activeCountryLabels = isRegion ? [] : COUNTRY_LABELS;

  const svg = d3.select("#map");
  const stage = document.querySelector(".stage");
  const mapFrame = document.querySelector(".map-frame") || stage;
  const tooltip = setupTooltip(mapFrame);

  const width = Math.max(280, mapFrame.clientWidth || stage.clientWidth || 320);
  const height = Math.min(
    Math.max(Math.round(width * 0.74), 280),
    Math.round(window.innerHeight * 0.72),
    880
  );
  svg.attr("viewBox", `0 0 ${width} ${height}`).attr("width", width).attr("height", height);

  const projection = d3.geoMercator();
  const path = d3.geoPath(projection);
  const padX = isRegion
    ? Math.max(16, Math.round(width * 0.03))
    : Math.max(4, Math.round(width * 0.008));
  const padTop = isRegion
    ? Math.max(20, Math.round(height * 0.05))
    : Math.max(18, Math.round(height * 0.035));
  const padBottom = isRegion
    ? Math.max(20, Math.round(height * 0.05))
    : Math.max(6, Math.round(height * 0.012));
  projection.fitExtent(
    [
      [padX, padTop],
      [width - padX, height - padBottom],
    ],
    fitFeatures
  );
  // Crop neighbour fringe to the SVG frame (Mercator already cuts the antimeridian)
  projection.clipExtent([
    [0, 0],
    [width, height],
  ]);

  const mapLayer = svg.append("g").attr("class", "map-layer");
  mapLayer
    .selectAll("path.country")
    .data(mapFeatures)
    .join("path")
    .attr("class", (d) => (Number(d.id) === 398 ? "country is-focus" : "country"))
    .attr("d", path);

  mapLayer
    .selectAll("path.water")
    .data(water.features)
    .join("path")
    .attr("class", (d) => `water water--${d.properties.kind || "lake"}`)
    .attr("d", path);

  const countryMesh = topojson.mesh(topology, topology.objects.countries, (a, b) => {
    const aid = Number(a.id);
    const bid = Number(b.id);
    return aid !== bid && mapIds.has(aid) && mapIds.has(bid);
  });
  mapLayer.append("path").datum(countryMesh).attr("class", "country-mesh").attr("d", path);

  const countryLabels = mapLayer.append("g").attr("class", "country-labels").attr("aria-hidden", "true");
  countryLabels
    .selectAll("text")
    .data(activeCountryLabels)
    .join("text")
    .attr("class", (d) => (d.focus ? "country-label country-label--focus" : "country-label"))
    .attr("data-country-id", (d) => d.id)
    .attr("text-anchor", "middle")
    .attr("dominant-baseline", "middle")
    .attr("x", (d) => {
      const p = projection([d.lon, d.lat]);
      return p ? p[0] : -999;
    })
    .attr("y", (d) => {
      const p = projection([d.lon, d.lat]);
      return p ? p[1] : -999;
    })
    .text((d) => countryName(d.id));

  const KM_PER_MILE = 1.609344;
  // Eurasia crop: Europe → just past eastern Kazakhstan
  const LOCATOR_BOUNDS = [[18, 12], [100, 68]];

  // Scale bar + locator near the fitted country bounds
  function renderScaleBar() {
    svg.select("g.scale-bar").remove();
    svg.select("g.locator").remove();

    const [[, ], [x1, y1]] = path.bounds(fitFeatures); // bottom-right of fitted geography
    const maxPx = Math.min(140, Math.max(80, (x1 - 24) * 0.28));
    const yRef = Math.min(height - 40, Math.max(40, y1 - 36));
    const xRight = Math.min(width - 24, x1 - 8);
    const a = projection.invert([xRight - maxPx, yRef]);
    const b = projection.invert([xRight, yRef]);
    if (!a || !b) return;
    const spanKm = d3.geoDistance(a, b) * 6371;
    if (!(spanKm > 0)) return;

    const useMiles = areaUnit === "sqft";
    const span = useMiles ? spanKm / KM_PER_MILE : spanKm;
    const candidates = useMiles
      ? [25, 50, 100, 150, 200, 300, 500]
      : [50, 100, 200, 250, 500, 750, 1000];

    let nice = candidates[0];
    for (const c of candidates) {
      if ((c / span) * maxPx <= maxPx) nice = c;
      else break;
    }
    const barPx = (nice / span) * maxPx;
    if (!(barPx > 12)) return;

    const sx = Math.max(16, xRight - barPx);
    const sy = height - 14;

    // Locator only in KZ-context mode
    const locW = Math.min(168, Math.max(128, width * 0.17));
    const locH = Math.round(locW * 0.7);
    const locPad = 2;
    const locX = 0;
    const locY = height - locH;
    if (!isRegion && locY >= 0) {
      const loc = svg
        .append("g")
        .attr("class", "locator")
        .attr("transform", `translate(${locX.toFixed(1)}, ${locY.toFixed(1)})`)
        .attr("aria-hidden", "true");

      loc
        .append("rect")
        .attr("class", "locator-frame")
        .attr("width", locW)
        .attr("height", locH);

      // Zoom a normal Mercator onto the window, then stroke Kazakhstan.
      // Corners, not a polygon: a ring's spherical winding can mean "the rest of the globe".
      // clipExtent crops neighbours; antimeridian clipping is already in geoMercator.
      const [[minLon, minLat], [maxLon, maxLat]] = LOCATOR_BOUNDS;
      const locProjection = d3.geoMercator().fitExtent(
        [
          [locPad, locPad],
          [locW - locPad, locH - locPad],
        ],
        {
          type: "MultiPoint",
          coordinates: [
            [minLon, minLat],
            [maxLon, minLat],
            [maxLon, maxLat],
            [minLon, maxLat],
          ],
        }
      );
      locProjection.clipExtent([
        [0, 0],
        [locW, locH],
      ]);
      const locPath = d3.geoPath(locProjection);
      const land = loc.append("g");
      const ordered = countries.features.slice().sort(
        (a, b) => Number(Number(a.id) === 398) - Number(Number(b.id) === 398)
      );
      land
        .selectAll("path")
        .data(ordered)
        .join("path")
        .attr("class", (d) =>
          Number(d.id) === 398 ? "locator-land locator-land--focus" : "locator-land"
        )
        .attr("d", locPath);

      // Black rect = main map extent (KZ + neighbours), not KZ alone
      const [[x0, y0], [x1, y1]] = locPath.bounds(fitFeatures);
      const boxPad = 1;
      land
        .append("rect")
        .attr("class", "locator-highlight")
        .attr("x", x0 - boxPad)
        .attr("y", y0 - boxPad)
        .attr("width", x1 - x0 + boxPad * 2)
        .attr("height", y1 - y0 + boxPad * 2);

      loc
        .append("rect")
        .attr("class", "locator-border")
        .attr("width", locW)
        .attr("height", locH);
    }

    // Scale bar only in scientific (context) mode
    if (isRegion) return;

    const g = svg
      .append("g")
      .attr("class", "scale-bar")
      .attr("transform", `translate(${sx.toFixed(1)}, ${sy.toFixed(1)})`)
      .attr("aria-hidden", "true");

    g.append("line")
      .attr("class", "scale-bar-line")
      .attr("x1", 0)
      .attr("x2", barPx)
      .attr("y1", 0)
      .attr("y2", 0);

    g.append("line")
      .attr("class", "scale-bar-tick")
      .attr("x1", 0)
      .attr("x2", 0)
      .attr("y1", -5)
      .attr("y2", 5);

    g.append("line")
      .attr("class", "scale-bar-tick")
      .attr("x1", barPx)
      .attr("x2", barPx)
      .attr("y1", -5)
      .attr("y2", 5);

    g.append("text")
      .attr("class", "scale-bar-label")
      .attr("x", barPx / 2)
      .attr("y", -7)
      .attr("text-anchor", "middle")
      .text(t(useMiles ? "scaleMi" : "scaleKm", { n: nice }));
  }

  renderScaleBar();

  // Rose size tracks projected country size (not the tall empty SVG frame)
  const [[gx0, gy0], [gx1, gy1]] = path.bounds(fitFeatures);
  const geoSize = Math.min(gx1 - gx0, gy1 - gy0);
  const minRoseR = Math.max(6, geoSize * 0.028);
  const maxRoseR = Math.max(minRoseR * 1.8, geoSize * 0.072);
  const maxListings = d3.max(liveCities, (c) => c.n_listings) || 1;
  const radiusForCity = d3.scaleSqrt().domain([0, maxListings]).range([minRoseR, maxRoseR]);
  // Match body text on a normal screen; shrink with the country only when the map is smaller
  const bodySize = parseFloat(getComputedStyle(document.body).fontSize) || 16;
  const labelSize = Math.min(bodySize, geoSize * 0.03);
  const labelGap = labelSize * 0.2;
  countryLabels.selectAll("text").attr("font-size", labelSize);
  svg.select(".scale-bar-label").attr("font-size", labelSize * 0.85);
  const citiesLayer = svg.append("g").attr("class", "cities-layer");
  const studyModal = document.querySelector("#study-modal");
  const studyModalMapEl = document.querySelector("#study-modal-map");
  let activeStudyId = null;
  let studyMap = null;

  function closeStudyModal() {
    activeStudyId = null;
    studyModal?.setAttribute("hidden", "");
    document.body.classList.remove("modal-open");
    if (studyMap) {
      studyMap.remove();
      studyMap = null;
    }
    document
      .querySelectorAll(".study-cell.is-active")
      .forEach((el) => el.classList.remove("is-active"));
  }

  function openStudyModal(cityId) {
    const marker = KZ_TOP_CITIES.find((c) => c.id === cityId);
    const area = studyAreas.cities?.[cityId];
    const city = byId.get(cityId);
    if (!marker || !area?.center || !studyModalMapEl) return;

    activeStudyId = cityId;
    const [lon, lat] = area.center;
    const boundaryGeom = ensureGeoJsonWinding(
      area.boundary ||
        d3.geoCircle().center([lon, lat]).radius(10 / 111.32)()
    );
    const pts = area.points || [];

    const title = document.querySelector("#study-modal-title");
    const note = document.querySelector("#study-modal-note");
    const displayName = cityName(marker.id, marker.name);
    if (title) {
      const place =
        `<mark class="study-count">${t("studyPlace", {
          city: displayName,
          country: t("studyCountry"),
        })}</mark>`;
      title.innerHTML = t("studyTitle", { place });
    }
    if (note) {
      const basemap =
        `<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>`;
      const osm =
        `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OSM</a>`;
      const highlight =
        `<mark class="study-count">${t("studyHighlight", {
          n: formatNumber(pts.length),
        })}</mark>`;
      note.innerHTML = pts.length
        ? t("studyNote", { highlight, basemap, osm })
        : t("studyNoteEmpty", { basemap, osm });
    }

    studyModal?.removeAttribute("hidden");
    document.body.classList.add("modal-open");

    if (studyMap) {
      studyMap.remove();
      studyMap = null;
    }
    // Drop any leftover MapLibre DOM so the next map can fill the pane
    studyModalMapEl.replaceChildren();

    const bounds = planarBounds(boundaryGeom);
    const fitStudyBounds = () => {
      if (!studyMap) return;
      studyMap.resize();
      studyMap.fitBounds(
        [
          [bounds[0][0], bounds[0][1]],
          [bounds[1][0], bounds[1][1]],
        ],
        { padding: 28, duration: 0 }
      );
    };

    studyMap = new maplibregl.Map({
      container: studyModalMapEl,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [lon, lat],
      zoom: 11.2,
      attributionControl: false,
    });
    studyMap.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    studyMap.on("load", () => {
      studyMap.addSource("study-ring", {
        type: "geojson",
        data: { type: "Feature", properties: {}, geometry: boundaryGeom },
      });
      studyMap.addLayer({
        id: "study-ring-fill",
        type: "fill",
        source: "study-ring",
        paint: { "fill-color": "#14424e", "fill-opacity": 0.08 },
      });
      studyMap.addLayer({
        id: "study-ring-line",
        type: "line",
        source: "study-ring",
        paint: {
          "line-color": "#14424e",
          "line-width": 2,
          "line-dasharray": [2, 1.5],
        },
      });

      const cityMean = city?.city_mean_price_per_m2;
      studyMap.addSource("study-points", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: pts.map((pt) => {
            const x = Array.isArray(pt) ? pt[0] : pt.lon;
            const y = Array.isArray(pt) ? pt[1] : pt.lat;
            const ppm2 = Array.isArray(pt) ? null : pt.ppm2;
            const pct =
              cityMean && ppm2 != null ? ((ppm2 / cityMean) - 1) * 100 : null;
            return {
              type: "Feature",
              properties: { color: divergingColor(pct) },
              geometry: { type: "Point", coordinates: [x, y] },
            };
          }),
        },
      });
      studyMap.addLayer({
        id: "study-points-circle",
        type: "circle",
        source: "study-points",
        paint: {
          "circle-radius": 3.2,
          "circle-color": ["get", "color"],
          "circle-opacity": 0.82,
          "circle-stroke-width": 0,
        },
      });

      studyMap.addSource("study-center", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [lon, lat] },
        },
      });
      studyMap.addLayer({
        id: "study-center-circle",
        type: "circle",
        source: "study-center",
        paint: {
          "circle-radius": 5,
          "circle-color": "#171a1c",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      // Modal layout settles after paint; resize + fit so the canvas fills the pane
      fitStudyBounds();
      requestAnimationFrame(() => {
        fitStudyBounds();
        setTimeout(fitStudyBounds, 50);
        setTimeout(fitStudyBounds, 200);
      });
    });

    document.querySelectorAll(".study-cell").forEach((el) => {
      el.classList.toggle("is-active", el.dataset.cityId === cityId);
    });
  }

  // Turkestan stays in the table, but 294 listings are too thin for a rose on the map
  const cityMarks = KZ_TOP_CITIES.filter((marker) => marker.id !== "turkestan").map((marker) => {
    const city = byId.get(marker.id);
    const center = city?.center || { lon: marker.lon, lat: marker.lat };
    const [cx, cy] = projection([center.lon, center.lat]);
    const live = Boolean(city);
    return {
      marker,
      city,
      cx,
      cy,
      live,
      name: cityName(marker.id, city?.city || marker.name),
      side: marker.id === "karaganda" || marker.id === "oskemen" ? "below" : "above",
      // City rose size encodes listing volume; placeholders stay at the floor
      radius: live ? radiusForCity(city.n_listings) : minRoseR,
      ox: 0,
      oy: 0,
    };
  });

  for (const item of cityMarks) {
    item.ox = item.cx;
    item.oy = item.cy;
  }

  // Screen y grows downward. x/y is a direction; extra is pixels beyond the rose radius.
  const NUDGE = {
    taraz: { x: 0.98, y: -0.19, extra: 8 },
    semey: { x: -0.64, y: -0.77, extra: -14 },
    karaganda: { x: 0.87, y: 0.49, extra: -10 },
  };

  function syncLeader(leader, anchor, dx, dy, radius) {
    const shift = Math.hypot(dx, dy);
    if (shift < 4) {
      leader.attr("display", "none");
      anchor.attr("display", "none");
      return;
    }
    const ux = dx / shift;
    const uy = dy / shift;
    const end = Math.max(3.2, shift - radius);
    leader
      .attr("display", null)
      .attr("x1", ux * 3.2)
      .attr("y1", uy * 3.2)
      .attr("x2", ux * end)
      .attr("y2", uy * end);
    anchor.attr("display", null);
  }

  for (const item of cityMarks) {
    const nudge = NUDGE[item.marker.id];
    if (!nudge) continue;
    const len = Math.hypot(nudge.x, nudge.y) || 1;
    const dist = item.radius + nudge.extra;
    item.ox = item.cx + (nudge.x / len) * dist;
    item.oy = item.cy + (nudge.y / len) * dist;
  }

  let tableSort = { key: "rank", dir: "asc" };

  function tableRows() {
    return KZ_TOP_CITIES.map((marker, i) => {
      const city = byId.get(marker.id);
      return {
        marker,
        rank: i + 1,
        name: cityName(marker.id, marker.name),
        population: marker.population,
        listings: city ? city.n_listings : null,
        price: city ? city.city_mean_price_per_m2 : null,
        median: city ? city.city_median_price_per_m2 : null,
        city,
      };
    });
  }

  function cmpNullable(a, b, dir) {
    const aNull = a == null;
    const bNull = b == null;
    if (aNull && bNull) return 0;
    if (aNull) return 1;
    if (bNull) return -1;
    if (a < b) return -1 * dir;
    if (a > b) return 1 * dir;
    return 0;
  }

  function sortedTableRows() {
    const dir = tableSort.dir === "asc" ? 1 : -1;
    const key = tableSort.key;
    return tableRows().sort((a, b) => {
      if (key === "name") {
        return a.name.localeCompare(b.name, localeTag()) * dir;
      }
      return cmpNullable(a[key], b[key], dir) || a.rank - b.rank;
    });
  }

  function syncSortHeaders() {
    document.querySelectorAll(".city-table th.is-sortable").forEach((th) => {
      const active = th.dataset.sort === tableSort.key;
      th.setAttribute("aria-sort", active ? (tableSort.dir === "asc" ? "ascending" : "descending") : "none");
      th.classList.toggle("is-sorted", active);
      th.classList.toggle("is-sorted-asc", active && tableSort.dir === "asc");
      th.classList.toggle("is-sorted-desc", active && tableSort.dir === "desc");
    });
  }

  function renderCityTable() {
    const head = document.querySelector("#price-col-head");
    if (head) head.textContent = priceColHeading();
    const medianHead = document.querySelector("#median-col-head");
    if (medianHead) medianHead.textContent = medianColHeading();

    const tbody = document.querySelector("#city-table-body");
    if (!tbody) return;
    tbody.innerHTML = sortedTableRows()
      .map((row) => {
        const area = studyAreas.cities?.[row.marker.id];
        const pop = formatNumber(row.population);
        const listings = row.listings != null ? formatNumber(row.listings) : "—";
        const price =
          row.price != null ? formatMoney(row.price, { withUnit: false }) : "—";
        const median =
          row.median != null ? formatMoney(row.median, { withUnit: false }) : "—";
        const empty = row.city ? "" : ' class="is-empty"';
        const active = activeStudyId === row.marker.id ? " is-active" : "";
        const hasPts = area?.points?.length ? "" : " is-disabled";
        return (
          `<tr${empty}>` +
          `<td class="rank-cell">${row.rank}</td>` +
          `<td>${row.name}</td>` +
          `<td class="study-cell${active}${hasPts}" data-city-id="${row.marker.id}" title="${
            area?.points?.length ? t("studyOpen") : t("studyEmpty")
          }">${studyAreaThumb(area)}</td>` +
          `<td>${pop}</td>` +
          `<td>${listings}</td>` +
          `<td>${price}</td>` +
          `<td>${median}</td>` +
          `<td class="hist-cell">${priceHistSpark(row.city)}</td>` +
          `</tr>`
        );
      })
      .join("");

    syncSortHeaders();
  }

  document.querySelectorAll(".city-table th.is-sortable").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (tableSort.key === key) {
        tableSort.dir = tableSort.dir === "asc" ? "desc" : "asc";
      } else {
        tableSort.key = key;
        tableSort.dir = key === "name" || key === "rank" ? "asc" : "desc";
      }
      renderCityTable();
    });
  });

  document.querySelector(".city-table-wrap")?.addEventListener("click", (event) => {
    const cell = event.target.closest(".study-cell");
    if (!cell || cell.classList.contains("is-disabled")) return;
    openStudyModal(cell.dataset.cityId);
  });

  studyModal?.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", closeStudyModal);
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && activeStudyId) closeStudyModal();
  });

  function renderCityListingsLegend() {
    const svg = d3.select("#legend-city-listings");
    if (svg.empty()) return;

    const counts = liveCities.map((c) => c.n_listings).filter((n) => n > 0);
    if (!counts.length) return;

    const maxN = d3.max(counts);
    // Nice nested breaks; radii use sqrt scale like the map roses
    const top = Math.max(5000, Math.ceil(maxN / 5000) * 5000);
    const values = [top / 4, top / 2, top];

    const width = 120;
    const height = 78;
    const baseline = height - 4;
    const maxR = 34;
    const rScale = d3.scaleSqrt().domain([0, d3.max(values)]).range([0, maxR]);
    const cx = width / 2;

    svg.attr("viewBox", `0 0 ${width} ${height}`);
    svg.selectAll("*").remove();

    const g = svg.append("g");
    values
      .slice()
      .sort((a, b) => b - a)
      .forEach((v) => {
        const r = rScale(v);
        const cy = baseline - r;
        g.append("circle")
          .attr("class", "legend-ring")
          .attr("cx", cx)
          .attr("cy", cy)
          .attr("r", r);
        g.append("text")
          .attr("class", "legend-nested-label")
          .attr("x", cx)
          .attr("y", cy - r + 11)
          .attr("text-anchor", "middle")
          .text(v >= 1000 ? String(Math.round(v / 1000)) : String(v));
      });
  }

  function updateMapCityLabels() {
    citiesLayer.selectAll("g.city").each(function () {
      const id = this.getAttribute("data-city-id");
      if (!id) return;
      d3.select(this).select(".city-label").text(cityName(id));
    });
  }

  function updateCountryLabels() {
    countryLabels.selectAll("text").text((d) => countryName(d.id));
  }

  function renderCopy() {
    renderCompassLegend();
    renderCityListingsLegend();
    renderCityTable();
    renderScaleBar();
    updateMapCityLabels();
    updateCountryLabels();

    const meta = document.querySelector(".page-footer");
    if (meta) {
      const site =
        `<a href="https://witold1.github.io" target="_blank" rel="noopener">witold1.github.io</a>`;
      const krisha =
        `<a href="https://krisha.kz" target="_blank" rel="noopener">Krisha.kz</a>`;
      const ec =
        `<a href="https://europeancorrespondent.com/en/r/lifes-cheaper-in-the-east" target="_blank" rel="noopener">The European Correspondent</a>`;
      const repo =
        `<a href="https://github.com/Witold1/east-west-property-price" target="_blank" rel="noopener">github.com/Witold1/east-west-property-price</a>`;
      const totalListings = d3.sum(liveCities, (c) => c.n_listings || 0);
      meta.innerHTML =
        `<p>${t("footerAuthor", { site })}</p>` +
        `<p>${t("footerSources", {
          krisha,
          ec,
          rate: KZT_PER_USD,
          n: formatNumber(totalListings),
        })}</p>` +
        `<p>${t("footerSourceCode", { repo })}</p>`;
    }

    const lede = document.querySelector(".lede");
    if (lede) lede.textContent = t("lede");

  }

  for (const item of cityMarks) {
    const { marker, city, cx, cy, ox, oy, live, name, side, radius } = item;
    const dx = ox - cx;
    const dy = oy - cy;
    const shift = Math.hypot(dx, dy);
    const g = citiesLayer
      .append("g")
      .attr("class", live ? "city city--live" : "city city--placeholder")
      .attr("data-city-id", marker.id)
      .attr("transform", `translate(${cx},${cy})`);

    if (shift > 4) {
      const leader = g.append("line").attr("class", "city-leader");
      const anchor = g.append("circle").attr("class", "city-anchor").attr("r", 2.4);
      syncLeader(leader, anchor, dx, dy, radius);
    }

    const rose = g.append("g").attr("transform", `translate(${dx},${dy})`);

    if (live) {
      const wedges = drawRose(rose, city, radius);
      const tipHtml = (d) =>
        `<strong>${cityName(city.id, city.city)}, ${directionLabel(d.direction)}</strong><br>` +
        `${t("tooltipVsMean", { pct: formatPct(d.pct_vs_city_mean) })}<br>` +
        `${t("tooltipPrices", {
          mean: formatMoney(d.mean_price_per_m2),
          median: formatMoney(d.median_price_per_m2),
          n: d.n,
        })}`;

      if (tooltip.canHover) {
        wedges
          .on("mousemove", (event, d) => {
            wedges.classed("is-active", (x) => x.sector === d.sector);
            tooltip.show(event, tipHtml(d), `${city.id}:${d.sector}`);
          })
          .on("mouseleave", () => {
            wedges.classed("is-active", false);
            tooltip.hide();
          });
      } else {
        wedges.on("click", (event, d) => {
          event.stopPropagation();
          const on = tooltip.toggle(event, tipHtml(d), `${city.id}:${d.sector}`);
          wedges.classed("is-active", on ? (x) => x.sector === d.sector : false);
        });
      }
    } else {
      drawRosePlaceholder(rose, radius);
      g.style("cursor", "default");
      if (tooltip.canHover) {
        g.on("mousemove", (event) => {
          tooltip.show(
            event,
            `<strong>${cityName(marker.id, marker.name)}</strong><br>${t("tooltipSoon")}`,
            marker.id
          );
        }).on("mouseleave", () => tooltip.hide());
      } else {
        g.on("click", (event) => {
          event.stopPropagation();
          tooltip.toggle(
            event,
            `<strong>${cityName(marker.id, marker.name)}</strong><br>${t("tooltipSoon")}`,
            marker.id
          );
        });
      }
    }

    const label = rose
      .append("text")
      .attr("class", `city-label city-label--${side}`)
      .attr("font-size", labelSize)
      .text(name);
    if (side === "left") {
      label
        .attr("x", -(radius + labelGap))
        .attr("y", 0)
        .attr("dy", "0.35em")
        .attr("text-anchor", "end");
    } else if (side === "below") {
      label
        .attr("y", radius + labelGap)
        .attr("dy", "0.7em")
        .attr("text-anchor", "middle");
    } else {
      label
        .attr("y", -(radius + labelGap))
        .attr("dy", "-0.15em")
        .attr("text-anchor", "middle");
    }
  }

  function bindSegmented(selector, onPick) {
    document.querySelectorAll(selector).forEach((btn) => {
      btn.addEventListener("click", () => {
        const group = btn.closest(".segmented");
        group.querySelectorAll("button").forEach((b) => {
          const on = b === btn;
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        onPick(btn);
        renderCopy();
      });
    });
  }

  document.querySelector('[data-cycle="currency"]')?.addEventListener("click", () => {
    currency = currency === "USD" ? "KZT" : "USD";
    syncUnitButtons();
    renderCopy();
  });
  document.querySelector('[data-cycle="area"]')?.addEventListener("click", () => {
    areaUnit = areaUnit === "m2" ? "sqft" : "m2";
    syncUnitButtons();
    applyStaticI18n();
    renderCopy();
  });
  bindSegmented('.segmented[data-i18n-aria="ariaLanguage"] button', (btn) => {
    lang = btn.dataset.lang || "en";
    localStorage.setItem("viz-lang", lang);
    if (lang === "en") {
      currency = "USD";
      areaUnit = "m2";
      syncUnitButtons();
    }
    applyStaticI18n();
    if (activeStudyId) openStudyModal(activeStudyId);
  });
  bindSegmented('.segmented[data-i18n-aria="ariaMapMode"] button', (btn) => {
    const next = btn.dataset.map === "region" ? "region" : "context";
    if (next === mapMode) return;
    mapMode = next;
    localStorage.setItem("viz-map-mode", mapMode);
    location.reload();
  });

  document.querySelectorAll("[data-export]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const run = btn.dataset.export === "png" ? exportMapPng : exportMapSvg;
      btn.disabled = true;
      Promise.resolve(run())
        .catch((err) => console.error(err))
        .finally(() => {
          btn.disabled = false;
        });
    });
  });

  renderCopy();
}

main().catch((err) => {
  console.error(err);
  document.querySelector(".stage").insertAdjacentHTML(
    "beforeend",
    `<p class="load-error"><strong>Couldn’t load data.</strong> Serve the project over HTTP and open <code>/viz/</code>. If Karaganda is missing, run the scrape + process scripts first.</p>`
  );
});
