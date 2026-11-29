// Subsea power cables, data cables and pipelines (OpenStreetMap), prepared by pipeline/01_cables.ipynb.

import { map, layersControl, legendItem, LAYERS } from "./map.js";
import { distanceToCable } from "./suspects.js";

export const STYLES = {
  power: { colour: "#e67e22", name: "Power cable" },
  telecom: { colour: "#8e44ad", name: "Telecom cable" },
  pipeline: { colour: "#424949", name: "Pipeline", dash: "6 4" },
};

// On canvas, with tolerance: thin lines can be "caught" with the mouse even without hitting them exactly.
// The GNSS interference cells use it too: on the same canvas, below the cables, both stay clickable
// (one canvas above the other would take all the clicks).
export const renderer = L.canvas({ padding: 0.5, tolerance: 6 });

// The glow under the selected cable sits in a pane of its own, just below the cables
map.createPane("cable-glow").style.zIndex = 390;

function style(f) {
  const s = STYLES[f.properties.type] ?? STYLES.telecom;
  return { color: s.colour, weight: 2, opacity: 0.85, dashArray: s.dash ?? null, renderer };
}

function label(p) {
  const s = STYLES[p.type] ?? STYLES.telecom;
  const name = p.name || `Unnamed ${s.name.toLowerCase()}`;
  return `<strong>${name}</strong><br>${s.name}${p.operator ? ` · ${p.operator}` : ""}`;
}

let data = null;
let layer = null;
let focused = null;      // name (or segment) of the highlighted cable
const glow = L.layerGroup().addTo(map);

// Lines of a segment in [lat, lon]
function linesOf(f) {
  const g = f.geometry;
  const parts = g.type === "LineString" ? [g.coordinates] : g.coordinates;
  return parts.map((l) => l.map(([lon, lat]) => [lat, lon]));
}

export const cableName = (p) => p.name || `Unnamed ${(STYLES[p.type] ?? STYLES.telecom).name.toLowerCase()}`;

// All the lines of a cable: by name (a long cable is made of several segments), or just the segment if it has no name
export function cableLines(nameOrSegment) {
  if (typeof nameOrSegment !== "string") return linesOf(nameOrSegment);
  return (data?.features ?? []).filter((f) => f.properties.name === nameOrSegment).flatMap(linesOf);
}

// Nearest cable to a point within maxKm: { name, km } or null. Each segment's box (widened by maxKm) skips the far ones
let boxes = null;
export function nearestCable(lat, lon, maxKm) {
  if (!data) return null;
  if (!boxes) {
    boxes = data.features.map((f) => {
      const pts = linesOf(f).flat();
      return { f, lines: linesOf(f), s: Math.min(...pts.map((p) => p[0])), n: Math.max(...pts.map((p) => p[0])),
        w: Math.min(...pts.map((p) => p[1])), e: Math.max(...pts.map((p) => p[1])) };
    });
  }
  const dLat = maxKm / 111;
  const dLon = maxKm / (111 * Math.cos((lat * Math.PI) / 180));
  let best = null;
  for (const b of boxes) {
    if (lat < b.s - dLat || lat > b.n + dLat || lon < b.w - dLon || lon > b.e + dLon) continue;
    const km = distanceToCable(b.lines, lat, lon);
    if (km <= maxKm && (!best || km < best.km)) best = { name: cableName(b.f.properties), km };
  }
  return best;
}

// Named cables, one entry each: name, type, operator, total km, segments
export function cableIndex() {
  const index = new Map();
  for (const f of data?.features ?? []) {
    const p = f.properties;
    if (!p.name) continue;
    const c = index.get(p.name) ?? { name: p.name, type: p.type, operator: p.operator, km: 0, segments: 0 };
    c.km += p.km ?? 0;
    c.segments += 1;
    c.operator = c.operator ?? p.operator;
    index.set(p.name, c);
  }
  return [...index.values()].map((c) => ({ ...c, km: Math.round(c.km) })).sort((a, b) => b.km - a.km);
}

// Highlights one cable (by name, or a single unnamed segment) and dims the others; null shows them all again
export function focusCable(nameOrSegment) {
  focused = nameOrSegment;
  glow.clearLayers();
  if (!layer) return;
  layer.eachLayer((line) => {
    const p = line.feature.properties;
    const mine = nameOrSegment == null || (typeof nameOrSegment === "string" ? p.name === nameOrSegment : line.feature === nameOrSegment);
    line.setStyle({ opacity: mine ? 0.95 : 0.2, weight: mine && nameOrSegment != null ? 3.5 : 2 });
  });
  if (nameOrSegment == null) return;
  const lines = cableLines(nameOrSegment);
  L.polyline(lines, { pane: "cable-glow", color: "#f4d03f", weight: 12, opacity: 0.55, interactive: false }).addTo(glow);
  return L.latLngBounds(lines.flat());
}

export async function loadCables() {
  const r = await fetch("data/cables.geojson");
  if (!r.ok) throw new Error(`cables.geojson: HTTP ${r.status}`);
  data = await r.json();

  layer = L.geoJSON(data, {
    style,
    onEachFeature: (f, line) => {
      line.bindTooltip(label(f.properties), { sticky: true });
      line.on("mouseover", () => line.setStyle({ weight: 4.5 }));
      line.on("mouseout", () => line.setStyle({ weight: focused != null && (f.properties.name === focused || f === focused) ? 3.5 : 2 }));
      // Click on a cable: app.js opens it in the Cables view
      line.on("click", (e) => document.dispatchEvent(new CustomEvent("cable-clicked", { detail: { segment: f, latlng: e.latlng } })));
    },
  }).addTo(map);
  layer.bringToBack();

  layersControl.addOverlay(layer, LAYERS.cables);
  map.attributionControl.addAttribution("Cables &copy; OpenStreetMap contributors (ODbL)");
  legendItem(
    Object.values(STYLES)
      .map((s) => `<div><svg width="18" height="8"><line x1="0" y1="4" x2="18" y2="4" stroke="${s.colour}" stroke-width="2.5" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""}/></svg> ${s.name}</div>`)
      .join("")
  );
  document.dispatchEvent(new CustomEvent("cables-loaded"));
  return layer;
}
