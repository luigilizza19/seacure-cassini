// Sentinel-1 passes (prepared by pipeline/03_sentinel1.ipynb): for each radar image, the AIS ships confirmed
// by the radar, the dark ships (seen by the radar without AIS) and the AIS ships not seen.

import { map, layersControl, legendItem } from "./map.js";
import * as ais from "./ais.js";
import { when } from "./history.js";

export let passes = [];

// The radar image sits above the basemap but below cables and ships; the detections above the recorded events
map.createPane("radar").style.zIndex = 350;
map.createPane("detections").style.zIndex = 595;

const layer = L.layerGroup();      // boxes of all passes + the chosen pass
const chosen = L.layerGroup().addTo(layer);
let chosenId = null;

const RADAR_STYLE = {
  matched: { color: "#1e8449", name: "Radar + AIS: position confirmed" },
  dark: { color: "#c0392b", name: "Radar only: dark vessel" },
  weak: { color: "#e67e22", name: "Weak radar echo (to check)", dashArray: "3 3" },
};

const STATUSES = {
  processed: ["Processed", "processed"],
  expected: ["Expected", "expected"],
};

function status(p) {
  return STATUSES[p.status] ?? ["Acquired, image not published yet", "acquired"];
}

function bounds(p) {
  const [w, s, e, n] = p.bbox;
  return [[s, w], [n, e]];
}

function describeShip(v) {
  const parts = [ais.shipType(v.type), v.length ? `${v.length} m` : null, v.sog != null ? `${v.sog} kn` : null];
  return parts.filter(Boolean).join(" · ");
}

function counts(p) {
  const r = p.counts?.radar ?? {};
  const a = p.counts?.ais ?? {};
  const notSeen = (a["not seen"] ?? 0) + (a["not seen (small)"] ?? 0);
  return { confirmed: a.confirmed ?? 0, dark: r.dark ?? 0, weak: r.weak ?? 0, notSeen, small: a["not seen (small)"] ?? 0 };
}

function drawChosen(p) {
  chosen.clearLayers();
  chosenId = p.id;
  if (p.footprint) {
    L.geoJSON(p.footprint, { pane: "radar", interactive: false, style: { color: "#566573", weight: 1, dashArray: "4 4", fillOpacity: 0.03 } }).addTo(chosen);
  }
  L.imageOverlay(p.image, bounds(p), { pane: "radar", opacity: 0.9 }).addTo(chosen);

  // AIS ships at the image time: a light blue dot (the confirmed ones also have the green radar circle)
  for (const v of p.ais) {
    const text = `<strong>${v.name || `MMSI ${v.mmsi}`}</strong><br>${describeShip(v)}<br>AIS position at image time: ${
      v.status === "confirmed" ? "confirmed by the radar" : v.status === "not seen (small)" ? "not seen by the radar (small vessel)" : "NOT seen by the radar"}`;
    L.circleMarker([v.lat, v.lon], { pane: "detections", radius: 3, color: "#fff", weight: 1, fillColor: "#2e86c1", fillOpacity: 1 })
      .bindTooltip(text, { direction: "top" })
      .addTo(chosen);
  }
  // Objects seen by the radar
  for (const r of p.radar) {
    const s = RADAR_STYLE[r.status];
    const text = r.status === "matched"
      ? `<strong>${r.name || `MMSI ${r.mmsi}`}</strong><br>Radar echo matched with its AIS position (${r.dist_m} m apart)`
      : `<strong>${s.name}</strong><br>No AIS vessel within 600 m`;
    L.circleMarker([r.lat, r.lon], { pane: "detections", radius: 9, color: s.color, weight: 2, fill: false, dashArray: s.dashArray ?? null })
      .bindTooltip(`${text}<br>Peak ${r.peak_db} dB · ${r.px} pixels (10 m)`, { direction: "top" })
      .addTo(chosen);
  }
  document.querySelectorAll(".pass").forEach((el) => el.classList.toggle("active", el.dataset.id === p.id));
}

function card(p) {
  const [label, cls] = status(p);
  const time = p.time ?? p.expected;
  let body = "";
  if (p.status === "processed") {
    const c = counts(p);
    body = `<ul class="outcomes">
        <li><span class="dot" style="border-color:${RADAR_STYLE.matched.color}"></span> ${c.confirmed} AIS position${c.confirmed === 1 ? "" : "s"} confirmed by the radar</li>
        <li><span class="dot" style="border-color:${RADAR_STYLE.dark.color}"></span> ${c.dark} dark vessel${c.dark === 1 ? "" : "s"} (radar only)</li>
        <li><span class="dot filled"></span> ${c.notSeen} AIS vessel${c.notSeen === 1 ? "" : "s"} not seen by the radar${c.small ? ` (${c.small} small)` : ""}</li>
        ${c.weak ? `<li><span class="dot" style="border-color:${RADAR_STYLE.weak.color};border-style:dashed"></span> ${c.weak} weak echo${c.weak === 1 ? "" : "es"} to check</li>` : ""}
      </ul>
      <p class="muted">Sentinel-${p.satellite.split("-")[1].toUpperCase()}, ${p.direction} orbit ${p.orbit}; Doppler correction ${p.doppler_correction}</p>
      <button class="show" data-id="${p.id}">Show on map</button>`;
  } else if (p.status === "expected") {
    body = `<p class="muted">Image usually available about 1–2 hours after the pass.</p>`;
  } else {
    body = `<p class="muted">The satellite has passed; waiting for the image to be published.</p>`;
  }
  return `<div class="pass" data-id="${p.id}">
      <div class="head"><strong>${when(time)}</strong><span class="label ${cls}">${label}</span></div>
      <div class="area">${p.area}</div>
      ${body}
    </div>`;
}

function list() {
  const el = document.getElementById("pass-list");
  const sorted = [...passes].sort((a, b) => (a.time ?? a.expected).localeCompare(b.time ?? b.expected));
  el.innerHTML = sorted.map(card).join("");
  el.querySelectorAll("button.show").forEach((b) => b.addEventListener("click", () => {
    const p = passes.find((x) => x.id === b.dataset.id);
    if (!map.hasLayer(layer)) layer.addTo(map);
    drawChosen(p);
    map.fitBounds(bounds(p), { padding: [20, 20] });
  }));
}

export async function loadPasses() {
  const r = await fetch("data/passes.json");
  if (!r.ok) throw new Error(`passes.json: HTTP ${r.status}`);
  passes = (await r.json()).passes;

  // Crop boxes: solid for processed passes, dashed for expected ones
  for (const p of passes) {
    const done = p.status === "processed";
    L.rectangle(bounds(p), { pane: "radar", color: done ? "#1f4e79" : "#7f8c8d", weight: done ? 2 : 1.5, dashArray: done ? null : "6 4", fill: false })
      .bindTooltip(`<strong>Sentinel-1, ${when(p.time ?? p.expected)}</strong><br>${p.area}<br>${status(p)[0]}`, { sticky: true })
      .addTo(layer);
  }
  layer.addTo(map);
  layersControl.addOverlay(layer, "Sentinel-1 radar passes");
  legendItem(Object.values(RADAR_STYLE)
    .map((s) => `<div><svg width="18" height="14"><circle cx="9" cy="7" r="5" fill="none" stroke="${s.color}" stroke-width="2" ${s.dashArray ? 'stroke-dasharray="2 2"' : ""}/></svg> ${s.name}</div>`)
    .join("") + `<div><svg width="18" height="14"><circle cx="9" cy="7" r="3" fill="#2e86c1" stroke="#fff"/></svg> AIS position at image time</div>`);

  list();
  // On opening, the latest processed pass is shown (without moving the map)
  const latest = passes.filter((p) => p.status === "processed").at(-1);
  if (latest) drawChosen(latest);
}
