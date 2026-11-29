// Sentinel-1 passes (prepared by pipeline/03_sentinel1.ipynb). The view opens on the featured pass: the latest with a
// dark vessel (seen by the radar without AIS), or else the latest processed. Below it, the record of every pass we
// processed: each one can be shown on the map with its radar image. For each dark vessel: the nearest AIS ship at the
// image time, the nearest cable and a close-up at the radar's full resolution.

import { map, layersControl, legendItem, LAYERS } from "./map.js";
import * as ais from "./ais.js";

export let passes = [];
let featured = null;
let shown = null;

// The radar image sits above the basemap but below cables and ships; the detections above the recorded events
map.createPane("radar").style.zIndex = 350;
map.createPane("detections").style.zIndex = 595;

const layer = L.layerGroup();          // boxes of all passes + the pass on show
const boxes = L.layerGroup().addTo(layer);
const image = L.layerGroup().addTo(layer);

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
const processed = () => passes.filter((p) => p.status === "processed").sort((a, b) => a.time.localeCompare(b.time));

function drawBoxes() {
  boxes.clearLayers();
  for (const p of processed()) {
    const dark = darkOf(p).length;
    L.rectangle(bounds(p), { pane: "radar", color: dark ? "#c0392b" : "#1f4e79", weight: p === shown ? 2.5 : 1.5,
      dashArray: p === shown ? null : "5 4", fill: true, fillOpacity: 0, fillColor: "#fff" })
      .bindTooltip(`<strong>Sentinel-1, ${day(p.time)} ${utc(p.time).slice(0, 5)} UTC</strong><br>${p.area}<br>${
        dark ? `${dark} dark vessel${dark === 1 ? "" : "s"}` : "No dark vessel"}${p === shown ? "" : "<br>Click to show the radar image"}`, { sticky: true })
      .on("click", () => showPass(p.id, true))
      .addTo(boxes);
  }
}

function draw(p) {
  image.clearLayers();
  if (p.footprint) {
    L.geoJSON(p.footprint, { pane: "radar", interactive: false, style: { color: "#566573", weight: 1, dashArray: "4 4", fillOpacity: 0.03 } }).addTo(image);
  }
  L.imageOverlay(p.image, bounds(p), { pane: "radar", opacity: 0.92 }).addTo(image);

  // AIS ships at the image time: a light blue dot (the confirmed ones also have the green radar circle)
  for (const v of p.ais) {
    const text = `<strong>${v.name || `MMSI ${v.mmsi}`}</strong><br>${describeShip(v)}<br>AIS position at image time: ${
      v.status === "confirmed" ? "confirmed by the radar" : v.status === "not seen (small)" ? "not seen by the radar (small vessel)" : "NOT seen by the radar"}`;
    L.circleMarker([v.lat, v.lon], { pane: "detections", radius: 4, color: "#fff", weight: 1, fillColor: "#2e86c1", fillOpacity: 1 })
      .bindTooltip(text, { direction: "top" })
      .addTo(image);
  }
  // Objects seen by the radar; the dark vessels stand out
  for (const r of p.radar) {
    const s = RADAR_STYLE[r.status];
    if (r.status === "dark") {
      // Close-up at the radar's full resolution: on the 28 m image the ship is only a couple of pixels
      if (r.chip) {
        const [cw, cs, ce, cn] = r.chip_bbox;
        L.imageOverlay(r.chip, [[cs, cw], [cn, ce]], { pane: "radar", opacity: 1 }).addTo(image);
        L.rectangle([[cs, cw], [cn, ce]], { pane: "radar", color: "#c0392b", weight: 1, opacity: 0.6, fill: false, interactive: false }).addTo(image);
      }
      if (r.nearest_ais_km) {
        L.circle([r.lat, r.lon], { pane: "detections", radius: r.nearest_ais_km * 1000, color: "#c0392b", weight: 1.5,
          dashArray: "6 6", fillColor: "#c0392b", fillOpacity: 0.05, interactive: true })
          .bindTooltip(`No AIS vessel within ${r.nearest_ais_km} km at ${utc(p.time)}`, { sticky: true, className: "radius-label" })
          .addTo(image);
      }
      // Two rings and no filled dot: zooming in, the radar echo itself stays visible in the middle
      L.circleMarker([r.lat, r.lon], { pane: "detections", radius: 20, color: "#c0392b", weight: 3, fill: false, className: "pulse" }).addTo(image);
      L.circleMarker([r.lat, r.lon], { pane: "detections", radius: 9, color: "#c0392b", weight: 2.5, fill: false })
        .bindTooltip("DARK VESSEL · radar echo, no AIS", { permanent: true, direction: "top", offset: [0, -18], className: "dark-label" })
        .addTo(image);
      continue;
    }
    const text = r.status === "matched"
      ? `<strong>${r.name || `MMSI ${r.mmsi}`}</strong><br>Radar echo matched with its AIS position (${r.dist_m} m apart)`
      : `<strong>${s.name}</strong><br>No AIS vessel within 600 m`;
    L.circleMarker([r.lat, r.lon], { pane: "detections", radius: 10, color: s.color, weight: 2.5, fill: false, dashArray: s.dashArray ?? null })
      .bindTooltip(`${text}<br>Peak ${r.peak_db} dB · ${r.px} pixels (10 m)`, { direction: "top" })
      .addTo(image);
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
        <button class="show" data-act="whole" data-id="${p.id}">Whole radar image</button>
      </div>
      <div class="note">A reason for a check, not an accusation: navy ships, for example, may sail without AIS.</div>
    </div>`;
}

function outcomes(p) {
  const confirmed = p.ais.filter((v) => v.status === "confirmed");
  const notSeen = p.ais.filter((v) => v.status !== "confirmed");
  const weak = p.radar.filter((r) => r.status === "weak").length;
  return `<ul class="outcomes">
      <li><span class="dot" style="border-color:${RADAR_STYLE.matched.color}"></span> ${confirmed.length} AIS position${confirmed.length === 1 ? "" : "s"} confirmed by the radar${
        confirmed.length && confirmed.length <= 3 ? `: ${confirmed.map((v) => `${v.name || v.mmsi} (${describeShip(v)})`).join(", ")}` : ""}</li>
      <li><span class="dot filled"></span> ${notSeen.length} AIS vessel${notSeen.length === 1 ? "" : "s"} not seen by the radar</li>
      ${weak ? `<li><span class="dot" style="border-color:${RADAR_STYLE.weak.color};border-style:dashed"></span> ${weak} weak echo${weak === 1 ? "" : "es"} to check</li>` : ""}
    </ul>`;
}

function card(p) {
  const dark = darkOf(p);
  const on = p === shown;
  return `<div class="pass${on ? " active" : ""}" data-id="${p.id}">
      <div class="head"><strong>${day(p.time)}, ${utc(p.time).slice(0, 5)} UTC</strong>${dark.length
        ? `<span class="label dark">${dark.length} dark vessel${dark.length === 1 ? "" : "s"}</span>` : `<span class="label processed">No dark vessel</span>`}</div>
      <div class="area">${p.area} · Sentinel-${p.satellite.split("-")[1].toUpperCase()}, ${p.direction} orbit ${p.orbit}</div>
      ${dark.map((r) => darkBox(p, r)).join("")}
      ${outcomes(p)}
      ${on ? "" : `<button class="show" data-act="show" data-id="${p.id}">Show on map</button>`}
    </div>`;
}

function list() {
  const el = document.getElementById("pass-list");
  const record = processed().reverse();
  const coming = passes.filter((p) => p.status !== "processed");
  const ships = record.reduce((n, p) => n + p.ais.length, 0);
  const dark = record.reduce((n, p) => n + darkOf(p).length, 0);
  el.innerHTML = `
    <p class="record-summary"><strong>Record:</strong> ${record.length} pass${record.length === 1 ? "" : "es"} processed this weekend,
      ${ships} AIS vessels checked by the radar, ${dark} dark vessel${dark === 1 ? "" : "s"} found.</p>
    ${featured ? card(featured) : `<p class="empty">No processed pass yet.</p>`}
    ${record.filter((p) => p !== featured).map(card).join("")}
    ${coming.length ? `<div class="monitored"><strong>Next:</strong> ${coming.map((p) => `${day(p.time ?? p.expected)} ${utc(p.time ?? p.expected).slice(0, 5)} UTC (${p.area})`).join("; ")}.</div>` : ""}`;
  el.querySelectorAll("button[data-act]").forEach((b) => b.addEventListener("click", () => {
    if (!map.hasLayer(layer)) layer.addTo(map);
    if (b.dataset.act === "zoom") map.flyTo([Number(b.dataset.lat), Number(b.dataset.lon)], 14, { duration: 1.2 });
    else showPass(b.dataset.id, true);
  }));
}

// Shows a pass on the map (radar image and detections) and, with fit, moves the map to it
export function showPass(id, fit = false) {
  const p = passes.find((x) => x.id === id);
  if (!p || p.status !== "processed") return;
  shown = p;
  draw(p);
  drawBoxes();
  list();
  if (!map.hasLayer(layer)) layer.addTo(map);
  if (fit) focusPass();
  document.dispatchEvent(new CustomEvent("view-state"));
}

export const shownPassId = () => shown?.id ?? null;

// The featured pass and its dark vessels, for the alert of the Overview
export function featuredPass() {
  return featured ? { pass: featured, dark: darkOf(featured) } : null;
}

// The pass on show in view: the radar crop and, for a dark vessel, its AIS-free circle and the nearest cable
export function focusPass() {
  if (!shown) return;
  const view = L.latLngBounds(bounds(shown));
  for (const d of darkOf(shown)) {
    if (d.nearest_ais_km) view.extend(L.latLng(d.lat, d.lon).toBounds(d.nearest_ais_km * 2000));
  }
  map.fitBounds(view, { padding: [20, 20], animate: false });
}

export async function loadPasses() {
  const r = await fetch("data/passes.json");
  if (!r.ok) throw new Error(`passes.json: HTTP ${r.status}`);
  passes = (await r.json()).passes;
  const done = processed();
  featured = done.filter((p) => darkOf(p).length).at(-1) ?? done.at(-1) ?? null;
  shown = featured;
  if (shown) draw(shown);
  drawBoxes();
  layersControl.addOverlay(layer, LAYERS.passes);
  legendItem(Object.values(RADAR_STYLE)
    .map((s) => `<div><svg width="18" height="14"><circle cx="9" cy="7" r="5" fill="none" stroke="${s.color}" stroke-width="2" ${s.dashArray ? 'stroke-dasharray="2 2"' : ""}/></svg> ${s.name}</div>`)
    .join("") + `<div><svg width="18" height="14"><circle cx="9" cy="7" r="3" fill="#2e86c1" stroke="#fff"/></svg> AIS position at image time</div>`);
  list();
  document.dispatchEvent(new CustomEvent("passes-loaded"));
}
