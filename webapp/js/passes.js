// Sentinel-1 passes (prepared by pipeline/03_sentinel1.ipynb). The view opens on the featured pass: the latest with a
// dark vessel (seen by the radar without AIS), or else the latest processed. Below it, the record of every pass we
// processed: each one can be shown on the map with its radar image. For each dark vessel: the nearest AIS ship at the
// image time, the nearest cable and a close-up at the radar's full resolution. The timeline also lists the passes of
// every other radar satellite over the same areas (pipeline/09_sar_passes.ipynb, computed from their orbits): their
// images are commercial or governmental, so they are shown as unavailable; a filter picks the provider and the area.

import { map, layersControl, legendItem, LAYERS } from "./map.js";
import * as ais from "./ais.js";

export let passes = [];
let featured = null;
let shown = null;
let sar = null;          // sar_passes.json: passes of all the radar satellites, computed from their orbits
const filter = { provider: "all", area: "all", count: 20 };
const COPERNICUS = "Copernicus (EU)";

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

// Other radars that had the area in range right after the image: with images on demand, how soon a second look
function nextRadars(p) {
  if (!sar) return "";
  const t = Date.parse(p.time);
  const next = sar.passes.filter((x) => x.area === p.area && !x.processed && Date.parse(x.time) > t).slice(0, 4);
  if (!next.length) return "";
  return `<tr><th>Next radars in range</th><td>${next.map((x) => `${x.satellite} +${Math.round((Date.parse(x.time) - t) / 60_000)} min`).join(", ")}
    <div class="note-inline">Commercial images on demand could have looked again within minutes.</div></td></tr>`;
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
        ${nextRadars(p)}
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
      <div class="sat-line"><span class="provider-tag">Copernicus</span> Sentinel-${p.satellite.split("-")[1].toUpperCase()} · open data, processed by SeaCure</div>
      <div class="area">${p.area} · ${p.direction} orbit ${p.orbit}</div>
      ${dark.map((r) => darkBox(p, r)).join("")}
      ${outcomes(p)}
      ${on ? "" : `<button class="show" data-act="show" data-id="${p.id}">Show on map</button>`}
    </div>`;
}

const ACCESS = {
  open: ["Open data", "Not processed by SeaCure: the image may be in the open archive."],
  commercial: ["Commercial", "Imagery only if the satellite was tasked; it needs a licence from the provider."],
  government: ["Government", "Imagery reserved to the operating agency or through an agreement."],
};
const shortProvider = (name) => name.split(/ [·(]/)[0];

// A pass computed from the orbit: when the satellite had the area in range, not an image we have
function sarCard(x) {
  const [label, why] = ACCESS[x.access] ?? ACCESS.commercial;
  const coming = Date.parse(x.time) > Date.now(); // the orbits run a few hours ahead: these passes are predictions
  return `<div class="pass computed${coming ? " upcoming" : ""}">
      <div class="head"><strong>${day(x.time)}, ${utc(x.time).slice(0, 5)} UTC</strong><span>${coming ? '<span class="label upcoming">Upcoming</span> ' : ""}<span class="label ${x.access}">${label}</span></span></div>
      <div class="sat-line"><span class="provider-tag">${shortProvider(x.provider)}</span> ${x.satellite}</div>
      <div class="area">${x.area}</div>
      <div class="muted small">${x.direction} pass · looking ${x.side} · incidence ${x.incidence}° · in range ${x.minutes} min</div>
      <div class="muted small">${coming ? "Predicted from the orbit: the area will be in range. " : ""}${why}</div>
      <button class="show" disabled>Unavailable</button>
    </div>`;
}

function filters() {
  const items = sar?.passes ?? [];
  const providers = [...new Set(items.map((x) => x.provider))];
  const count = (name) => items.filter((x) => x.provider === name && (x.provider !== COPERNICUS || !x.processed)).length
    + (name === COPERNICUS ? processed().length : 0);
  const total = items.filter((x) => !x.processed).length + processed().length;
  providers.sort((a, b) => (a === COPERNICUS ? -1 : b === COPERNICUS ? 1 : count(b) - count(a)));
  const areas = [...new Set([...processed().map((p) => p.area), ...items.map((x) => x.area)])];
  return `<div class="pass-filters">
      <label>Provider <select id="f-provider">
        <option value="all">All providers (${total})</option>
        ${providers.map((n) => `<option value="${n}" ${filter.provider === n ? "selected" : ""}>${n} (${count(n)})</option>`).join("")}
      </select></label>
      <label>Area <select id="f-area">
        <option value="all">Both areas</option>
        ${areas.map((a) => `<option value="${a}" ${filter.area === a ? "selected" : ""}>${a}</option>`).join("")}
      </select></label>
    </div>`;
}

function list() {
  const el = document.getElementById("pass-list");
  const record = processed().reverse();
  const coming = passes.filter((p) => p.status !== "processed");
  const ships = record.reduce((n, p) => n + p.ais.length, 0);
  const dark = record.reduce((n, p) => n + darkOf(p).length, 0);
  const wantProvider = (name) => filter.provider === "all" || filter.provider === name;
  const wantArea = (area) => filter.area === "all" || filter.area === area;
  // The timeline, newest first: our processed Sentinel-1 images and the passes computed for every other radar
  const timeline = [
    ...record.filter((p) => p !== featured && wantProvider(COPERNICUS) && wantArea(p.area)).map((p) => ({ time: p.time, html: () => card(p) })),
    ...(sar?.passes ?? []).filter((x) => !x.processed && wantProvider(x.provider) && wantArea(x.area)).map((x) => ({ time: x.time, html: () => sarCard(x) })),
  ].sort((a, b) => b.time.localeCompare(a.time));
  const showFeatured = featured && wantProvider(COPERNICUS) && wantArea(featured.area);
  el.innerHTML = `
    <p class="record-summary"><strong>Record:</strong> ${record.length} Sentinel-1 image${record.length === 1 ? "" : "s"} processed this weekend,
      ${ships} AIS vessels checked by the radar, ${dark} dark vessel${dark === 1 ? "" : "s"} found.${sar ? ` Over the same areas,
      <strong>${sar.passes.length} passes</strong> of ${sar.satellites} radar satellites, computed from their orbits.` : ""}</p>
    ${sar ? filters() : ""}
    ${showFeatured ? card(featured) : ""}
    ${timeline.length ? `<div class="timeline-title">${timeline.length} pass${timeline.length === 1 ? "" : "es"}, newest first</div>` : ""}
    ${timeline.slice(0, filter.count).map((x) => x.html()).join("")}
    ${timeline.length > filter.count ? `<button type="button" class="show more" id="f-more">Show ${Math.min(20, timeline.length - filter.count)} more of ${timeline.length - filter.count}</button>` : ""}
    ${!showFeatured && !timeline.length ? `<p class="empty">No pass for this filter.</p>` : ""}
    ${coming.length ? `<div class="monitored"><strong>Next:</strong> ${coming.map((p) => `${day(p.time ?? p.expected)} ${utc(p.time ?? p.expected).slice(0, 5)} UTC (${p.area})`).join("; ")}.</div>` : ""}`;
  el.querySelectorAll("button[data-act]").forEach((b) => b.addEventListener("click", () => {
    if (!map.hasLayer(layer)) layer.addTo(map);
    if (b.dataset.act === "zoom") map.flyTo([Number(b.dataset.lat), Number(b.dataset.lon)], 14, { duration: 1.2 });
    else showPass(b.dataset.id, true);
  }));
  el.querySelector("#f-provider")?.addEventListener("change", (e) => { filter.provider = e.target.value; filter.count = 20; list(); });
  el.querySelector("#f-area")?.addEventListener("change", (e) => { filter.area = e.target.value; filter.count = 20; list(); });
  el.querySelector("#f-more")?.addEventListener("click", () => { filter.count += 20; list(); });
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
  // The passes of the other radar satellites: optional, the view works without them
  try {
    const s = await fetch("data/sar_passes.json");
    if (s.ok) { sar = await s.json(); list(); }
  } catch (error) {
    console.error("SAR passes:", error);
  }
}
