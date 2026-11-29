// Live alarms (Overview): the slowdown rule of notebook 02 run in the browser on the live ships, at every round of
// positions. A ship under way (median of at least 5 knots in the previous half hour) that slows down by at least 2
// knots in the last 5 minutes within 3 km of a cable, outside the 1 km coastal band, raises an alarm. As in the
// pipeline: types that slow down for work are excluded, and at most one alarm per ship and per cable every 6 hours.
// Next to them, the latest alarms of the recordings (notebook 02), so the list is not empty when the page opens.

import { map, layersControl, legendItem, LAYERS } from "./map.js";
import * as ais from "./ais.js";
import { ships, shipInfo, openShip, isLive } from "./live.js";
import { vesselHistory } from "./history.js";
import { nearestCable } from "./cables.js";

const MIN = 60_000;
const RULE = { beforeMin: 30, nowMin: 5, movingKn: 5, dropKn: 2, cableKm: 3, repeatH: 6, needMin: 35 };
const EXCLUDED = (t) => [36, 37, 50, 51, 52, 53, 55].includes(t) || (t >= 40 && t <= 49) || (t >= 60 && t <= 69);
const pageOpened = Date.now();

const alarms = [];   // { mmsi, name, ms, vBefore, vAfter, cable, distM, lat, lon }
const layer = L.layerGroup();
let coast = null;    // polygons of the 1 km coastal band: [{ box: [s, w, n, e], rings: [[[lon, lat]]] }]

function median(values) {
  const v = values.filter((x) => x != null && x < 102.2).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

function inRing(lat, lon, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inCoastBand(lat, lon) {
  if (!coast) return false;
  return coast.some((c) => lat >= c.box[0] && lat <= c.box[2] && lon >= c.box[1] && lon <= c.box[3]
    && inRing(lat, lon, c.rings[0]) && !c.rings.slice(1).some((hole) => inRing(lat, lon, hole)));
}

function check(mmsi, s) {
  const tr = s.track; // [lat, lon, ms, sog]
  if (tr.length < 6) return;
  const t1 = tr.at(-1)[2];
  if (t1 - tr[0][2] < RULE.needMin * MIN) return;
  const info = shipInfo(mmsi);
  const type = info.shipType;
  if (EXCLUDED(type) || (type === 30 && (ais.length(info) ?? 0) <= 80)) return;
  const speeds = (a, b) => tr.filter((p) => p[2] > a && p[2] <= b).map((p) => p[3]);
  const before = median(speeds(t1 - (RULE.beforeMin + RULE.nowMin) * MIN, t1 - RULE.nowMin * MIN));
  const now = median(speeds(t1 - RULE.nowMin * MIN, t1));
  if (before == null || now == null || before < RULE.movingKn || now > before - RULE.dropKn) return;
  let best = null;
  for (const p of tr.filter((q) => q[2] > t1 - RULE.nowMin * MIN)) {
    const c = nearestCable(p[0], p[1], RULE.cableKm);
    if (c && (!best || c.km < best.km)) best = { ...c, lat: p[0], lon: p[1] };
  }
  if (!best || inCoastBand(best.lat, best.lon)) return;
  if (alarms.some((a) => a.mmsi === mmsi && a.cable === best.name && t1 - a.ms < RULE.repeatH * 60 * MIN)) return;
  const alarm = { mmsi, name: ais.clean(info.name) || `MMSI ${mmsi}`, ms: t1, vBefore: before, vAfter: now,
    cable: best.name, distM: Math.round(best.km * 1000), lat: best.lat, lon: best.lon };
  alarms.unshift(alarm);
  L.marker([alarm.lat, alarm.lon], {
    pane: "detections",
    icon: L.divIcon({ className: "alarm-marker", html: '<svg viewBox="0 0 20 20" width="22" height="22"><path d="M10 1 L19 10 L10 19 L1 10 Z" fill="#e67e22" stroke="#fff" stroke-width="2"/></svg>', iconSize: [22, 22] }),
  }).bindTooltip(`<strong>LIVE ALARM · ${alarm.name}</strong><br>${describe(alarm)}`, { direction: "top" })
    .on("click", () => openShip(mmsi))
    .addTo(layer);
}

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const describe = (a) => `Slowed from ${a.vBefore.toFixed(1)} to ${a.vAfter.toFixed(1)} kn, ${a.distM} m from ${a.cable}`;

function render() {
  const box = document.getElementById("overview-alarms");
  if (!box) return;
  const recorded = Object.entries(vesselHistory?.vessels ?? {})
    .flatMap(([mmsi, v]) => (v.slowdowns ?? []).map((e) => ({ mmsi: Number(mmsi), name: v.name || `MMSI ${mmsi}`, ...e })))
    .sort((a, b) => b.time.localeCompare(a.time)).slice(0, 3);
  box.innerHTML = `<h2>Live alarms</h2>
    ${alarms.length ? `<ul class="alarm-list">${alarms.slice(0, 6).map((a, k) => `<li data-k="${k}" tabindex="0">
        <span class="alarm-icon">◆</span><div><strong>${a.name}</strong> <span class="clock">${clock(a.ms)}</span><div>${describe(a)}</div></div></li>`).join("")}</ul>`
      : `<p class="muted small">No live alarm. Ships are followed since ${clock(pageOpened)}: the slowdown rule needs ${RULE.needMin} minutes of track.</p>`}
    ${recorded.length ? `<p class="muted small recorded-title">Latest alarms in our recordings:</p><ul class="alarm-list recorded">${recorded.map((e) => `
      <li data-lat="${e.lat}" data-lon="${e.lon}" data-mmsi="${e.mmsi}" tabindex="0"><span class="alarm-icon">◆</span><div><strong>${e.name}</strong>
        <span class="clock">${new Date(e.time).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC</span>
        <div>Slowed from ${e.v_before} to ${e.v_after} kn, ${e.cable_dist_m} m from ${e.cable.startsWith("unnamed") ? `an ${e.cable} cable` : e.cable}</div></div></li>`).join("")}</ul>` : ""}`;
  box.querySelectorAll(".alarm-list:not(.recorded) li").forEach((li) => {
    const a = alarms[Number(li.dataset.k)];
    li.addEventListener("click", () => (isLive(a.mmsi) ? openShip(a.mmsi) : map.setView([a.lat, a.lon], 11)));
  });
  box.querySelectorAll(".alarm-list.recorded li").forEach((li) => li.addEventListener("click", () => {
    const m = Number(li.dataset.mmsi);
    if (isLive(m)) openShip(m); else map.setView([Number(li.dataset.lat), Number(li.dataset.lon)], 11);
  }));
}

export async function startAlarms() {
  layersControl.addOverlay(layer, LAYERS.alarms);
  legendItem(`<div><svg width="18" height="14"><path d="M9 1 L16 7 L9 13 L2 7 Z" fill="#e67e22" stroke="#fff"/></svg> Live alarm: slowdown over a cable</div>`);
  document.addEventListener("live-updated", () => {
    for (const [mmsi, s] of ships) if (s.marker) check(mmsi, s);
    render();
  });
  document.addEventListener("history-loaded", render);
  render();
  const r = await fetch("data/coast_band.geojson");
  if (!r.ok) throw new Error(`coast_band.geojson: HTTP ${r.status}`);
  coast = (await r.json()).features.map((f) => {
    const rings = f.geometry.coordinates;
    const outer = rings[0];
    return { rings, box: [Math.min(...outer.map((p) => p[1])), Math.min(...outer.map((p) => p[0])),
      Math.max(...outer.map((p) => p[1])), Math.max(...outer.map((p) => p[0]))] };
  });
}
