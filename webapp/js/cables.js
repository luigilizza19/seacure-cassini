// Subsea power cables, data cables and pipelines (OpenStreetMap), prepared by pipeline/01_cables.ipynb.

import { map, layersControl, legendItem } from "./map.js";

export const STYLES = {
  power: { colour: "#e67e22", name: "Power cable" },
  telecom: { colour: "#8e44ad", name: "Telecom cable" },
  pipeline: { colour: "#424949", name: "Pipeline", dash: "6 4" },
};

// On canvas, with tolerance: thin lines can be "caught" with the mouse even without hitting them exactly.
// The GNSS interference cells use it too: on the same canvas, below the cables, both stay clickable
// (one canvas above the other would take all the clicks).
export const renderer = L.canvas({ padding: 0.5, tolerance: 6 });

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

export async function loadCables() {
  const r = await fetch("data/cables.geojson");
  if (!r.ok) throw new Error(`cables.geojson: HTTP ${r.status}`);
  data = await r.json();

  const layer = L.geoJSON(data, {
    style,
    onEachFeature: (f, line) => {
      line.bindTooltip(label(f.properties), { sticky: true });
      line.on("mouseover", () => line.setStyle({ weight: 4 }));
      line.on("mouseout", () => line.setStyle({ weight: 2 }));
      // Click on a cable: js/cable_cut.js offers "Cable cut? Who could have cut it"
      line.on("click", (e) => document.dispatchEvent(new CustomEvent("cable-clicked", { detail: { segment: f, latlng: e.latlng } })));
    },
  }).addTo(map);
  layer.bringToBack();

  layersControl.addOverlay(layer, "Cables and pipelines");
  map.attributionControl.addAttribution("Cables &copy; OpenStreetMap contributors (ODbL)");
  legendItem(
    Object.values(STYLES)
      .map((s) => `<div><svg width="18" height="8"><line x1="0" y1="4" x2="18" y2="4" stroke="${s.colour}" stroke-width="2.5" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""}/></svg> ${s.name}</div>`)
      .join("")
  );
  return layer;
}
