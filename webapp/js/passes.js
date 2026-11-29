// Sentinel-1 passes (prepared by pipeline/03_sentinel1.ipynb). The view shows one featured pass: the latest with a
// dark vessel (seen by the radar without AIS), or else the latest processed. The other passes are only listed as
// monitored. For each dark vessel: the nearest AIS ship at the image time and the nearest cable.

import { map, layersControl, legendItem, LAYERS } from "./map.js";
import * as ais from "./ais.js";

export let passes = [];
let featured = null;

// The radar image sits above the basemap but below cables and ships; the detections above the recorded events
map.createPane("radar").style.zIndex = 350;
map.createPane("detections").style.zIndex = 595;

const layer = L.layerGroup();

const RADAR_STYLE = {
  matched: { color: "#1e8449", name: "Radar + AIS: position confirmed" },
  dark: { color: "#c0392b", name: "Radar only: dark vessel" },
  weak: { color: "#e67e22", name: "Weak radar echo (to check)", dashArray: "3 3" },
};

const utc = (iso) => new Date(iso).toISOString().slice(11, 19) + " UTC";
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function bounds(p) {
  const [w, s, e, n] = p.bbox;
  return [[s, w], [n, e]];
}

function describeShip(v) {
  const parts = [ais.shipType(v.type), v.length ? `${v.length} m` : null, v.sog != null ? `${v.sog} kn` : null];
  return parts.filter(Boolean).join(" · ");
}

const darkOf = (p) => (p.radar ?? []).filter((r) => r.status === "dark");

function draw(p) {
  layer.clearLayers();
  if (p.footprint) {
    L.geoJSON(p.footprint, { pane: "radar", interactive: false, style: { color: "#566573", weight: 1, dashArray: "4 4", fillOpacity: 0.03 } }).addTo(layer);
  }
  L.imageOverlay(p.image, bounds(p), { pane: "radar", opacity: 0.92 }).addTo(layer);
  L.rectangle(bounds(p), { pane: "radar", color: "#1f4e79", weight: 2, fill: false, interactive: false }).addTo(layer);

  // AIS ships at the image time: a light blue dot (the confirmed ones also have the green radar circle)
  for (const v of p.ais) {
    const text = `<strong>${v.name || `MMSI ${v.mmsi}`}</strong><br>${describeShip(v)}<br>AIS position at image time: ${
      v.status === "confirmed" ? "confirmed by the radar" : v.status === "not seen (small)" ? "not seen by the radar (small vessel)" : "NOT seen by the radar"}`;
    L.circleMarker([v.lat, v.lon], { pane: "detections", radius: 4, color: "#fff", weight: 1, fillColor: "#2e86c1", fillOpacity: 1 })
      .bindTooltip(text, { direction: "top" })
      .addTo(layer);
  }
  // Objects seen by the radar; the dark vessels stand out
  for (const r of p.radar) {
    const s = RADAR_STYLE[r.status];
    if (r.status === "dark") {
      // Close-up at the radar's full resolution: on the 28 m image the ship is only a couple of pixels
      if (r.chip) {
        const [cw, cs, ce, cn] = r.chip_bbox;
        L.imageOverlay(r.chip, [[cs, cw], [cn, ce]], { pane: "radar", opacity: 1 }).addTo(layer);
        L.rectangle([[cs, cw], [cn, ce]], { pane: "radar", color: "#c0392b", weight: 1, opacity: 0.6, fill: false, interactive: false }).addTo(layer);
      }
      if (r.nearest_ais_km) {
        L.circle([r.lat, r.lon], { pane: "detections", radius: r.nearest_ais_km * 1000, color: "#c0392b", weight: 1.5,
          dashArray: "6 6", fillColor: "#c0392b", fillOpacity: 0.05, interactive: true })
          .bindTooltip(`No AIS vessel within ${r.nearest_ais_km} km at ${utc(p.time)}`, { sticky: true, className: "radius-label" })
          .addTo(layer);
      }
      // Two rings and no filled dot: zooming in, the radar echo itself stays visible in the middle
      L.circleMarker([r.lat, r.lon], { pane: "detections", radius: 20, color: "#c0392b", weight: 3, fill: false, className: "pulse" }).addTo(layer);
      L.circleMarker([r.lat, r.lon], { pane: "detections", radius: 9, color: "#c0392b", weight: 2.5, fill: false })
        .bindTooltip("DARK VESSEL · radar echo, no AIS", { permanent: true, direction: "top", offset: [0, -18], className: "dark-label" })
        .addTo(layer);
      continue;
    }
    const text = r.status === "matched"
      ? `<strong>${r.name || `MMSI ${r.mmsi}`}</strong><br>Radar echo matched with its AIS position (${r.dist_m} m apart)`
      : `<strong>${s.name}</strong><br>No AIS vessel within 600 m`;
    L.circleMarker([r.lat, r.lon], { pane: "detections", radius: 10, color: s.color, weight: 2.5, fill: false, dashArray: s.dashArray ?? null })
      .bindTooltip(`${text}<br>Peak ${r.peak_db} dB · ${r.px} pixels (10 m)`, { direction: "top" })
      .addTo(layer);
  }
}

function darkBox(p, r) {
  return `<div class="dark-box">
      <h3>Dark vessel: seen by the radar, no AIS</h3>
      <table>
        <tr><th>Image time</th><td>${utc(p.time)}</td></tr>
        <tr><th>Position</th><td>${r.lat.toFixed(3)}° N, ${r.lon.toFixed(3)}° E</td></tr>
        <tr><th>Radar echo</th><td>${r.px} pixels of 10 m, peak ${r.peak_db} dB</td></tr>
        ${r.nearest_ais_km != null ? `<tr><th>Nearest AIS vessel</th><td>${r.nearest_ais_name || `MMSI ${r.nearest_ais_mmsi}`}, ${r.nearest_ais_km} km away at the image time</td></tr>` : ""}
        ${r.nearest_cable ? `<tr><th>Nearest cable</th><td>${r.nearest_cable}, ${r.nearest_cable_km} km</td></tr>` : ""}
      </table>
      <div class="buttons">
        <button class="show" data-act="zoom" data-lat="${r.lat}" data-lon="${r.lon}">Zoom to the dark vessel</button>
        <button class="show" data-act="whole">Whole radar image</button>
      </div>
      <div class="note">A reason for a check, not an accusation: navy ships, for example, may sail without AIS.</div>
    </div>`;
}

function card(p) {
  const dark = darkOf(p);
  const confirmed = p.ais.filter((v) => v.status === "confirmed");
  const notSeen = p.ais.filter((v) => v.status !== "confirmed");
  const weak = p.radar.filter((r) => r.status === "weak").length;
  return `<div class="pass active">
      <div class="head"><strong>${day(p.time)}, ${utc(p.time).slice(0, 5)} UTC</strong><span class="label processed">Processed</span></div>
      <div class="area">${p.area} · Sentinel-${p.satellite.split("-")[1].toUpperCase()}, ${p.direction} orbit ${p.orbit}</div>
      ${dark.map((r) => darkBox(p, r)).join("")}
      <ul class="outcomes">
        <li><span class="dot" style="border-color:${RADAR_STYLE.matched.color}"></span> ${confirmed.length} AIS position${confirmed.length === 1 ? "" : "s"} confirmed by the radar${
          confirmed.length ? `: ${confirmed.map((v) => `${v.name || v.mmsi} (${describeShip(v)})`).join(", ")}` : ""}</li>
        <li><span class="dot filled"></span> ${notSeen.length} AIS vessel${notSeen.length === 1 ? "" : "s"} not seen by the radar</li>
        ${weak ? `<li><span class="dot" style="border-color:${RADAR_STYLE.weak.color};border-style:dashed"></span> ${weak} weak echo${weak === 1 ? "" : "es"} to check</li>` : ""}
      </ul>
    </div>`;
}

function list() {
  const el = document.getElementById("pass-list");
  const others = passes.filter((p) => p !== featured && p.status === "processed");
  const coming = passes.filter((p) => p.status !== "processed");
  el.innerHTML = `${featured ? card(featured) : `<p class="empty">No processed pass yet.</p>`}
    ${others.length ? `<div class="monitored"><strong>Also monitored this weekend:</strong> ${
      others.map((p) => `${day(p.time)} ${utc(p.time).slice(0, 5)} UTC (${p.area})`).join("; ")}. No dark vessel found.</div>` : ""}
    ${coming.length ? `<div class="monitored"><strong>Next:</strong> ${coming.map((p) => `${day(p.time ?? p.expected)} ${utc(p.time ?? p.expected).slice(0, 5)} UTC (${p.area})`).join("; ")}.</div>` : ""}`;
  el.querySelectorAll("button[data-act]").forEach((b) => b.addEventListener("click", () => {
    if (!map.hasLayer(layer)) layer.addTo(map);
    if (b.dataset.act === "zoom") map.flyTo([Number(b.dataset.lat), Number(b.dataset.lon)], 14, { duration: 1.2 });
    else map.fitBounds(bounds(featured), { padding: [20, 20] });
  }));
}

// The featured pass and its dark vessels, for the alert of the Overview
export function featuredPass() {
  return featured ? { pass: featured, dark: darkOf(featured) } : null;
}

// Called when the Satellite passes view opens: the radar crop, the dark vessel with its AIS-free circle and the
// nearest cable all in view
export function focusPass() {
  if (!featured) return;
  const view = L.latLngBounds(bounds(featured));
  for (const d of darkOf(featured)) {
    if (d.nearest_ais_km) view.extend(L.latLng(d.lat, d.lon).toBounds(d.nearest_ais_km * 2000));
  }
  map.fitBounds(view, { padding: [20, 20], animate: false });
}

export async function loadPasses() {
  const r = await fetch("data/passes.json");
  if (!r.ok) throw new Error(`passes.json: HTTP ${r.status}`);
  passes = (await r.json()).passes;
  const processed = passes.filter((p) => p.status === "processed").sort((a, b) => a.time.localeCompare(b.time));
  featured = processed.filter((p) => darkOf(p).length).at(-1) ?? processed.at(-1) ?? null;
  if (featured) draw(featured);
  layersControl.addOverlay(layer, LAYERS.passes);
  legendItem(Object.values(RADAR_STYLE)
    .map((s) => `<div><svg width="18" height="14"><circle cx="9" cy="7" r="5" fill="none" stroke="${s.color}" stroke-width="2" ${s.dashArray ? 'stroke-dasharray="2 2"' : ""}/></svg> ${s.name}</div>`)
    .join("") + `<div><svg width="18" height="14"><circle cx="9" cy="7" r="3" fill="#2e86c1" stroke="#fff"/></svg> AIS position at image time</div>`);
  list();
  document.dispatchEvent(new CustomEvent("passes-loaded"));
}
