// Live Finnish AIS ships (Digitraffic, Fintraffic).
// The browser queries the API directly: Digitraffic allows calls from other sites (CORS).
// Digitraffic keeps no history: the track of each ship is what has been seen since the page was opened.

import { map, layersControl, legendItem, LAYERS } from "./map.js";
import * as ais from "./ais.js";
import { historySection } from "./history.js";
import { listsOf, levelOf, riskSection } from "./risk.js";

const API = "https://meri.digitraffic.fi/api/ais/v1";
const HEADERS = { "Digitraffic-User": "SeaCure-webapp" };
const EVERY = 30_000;                // ms between two position queries
const VESSELS_EVERY = 15 * 60_000;   // ms between two updates of names, types and dimensions
const MARGIN = 60_000;               // ms: positions are asked from the last query minus this margin
const FADED_MIN = 15;                // minutes with no new position: the ship is shown faded
const HIDDEN_MIN = 60;               // minutes with no new position: the ship is no longer shown
const STOPPED_KN = 0.5;              // below this speed the ship is a dot, above an arrow
const MAX_TRACK = 500;               // positions kept in memory per ship

// mmsi -> { pos: properties of the last position + lat, lon; track: [[lat, lon, ms, sog]]; marker }
export const ships = new Map();
let vessels = new Map();
let lastQuery = null;
let lastVessels = 0;
let statusEl = null;

const layer = L.layerGroup().addTo(map);
const trackLine = L.polyline([], { color: "#0b6e99", weight: 3, opacity: 0.85 });
let isolated = null;                 // mmsi of the only ship shown (Cables view), or null
map.attributionControl.addAttribution("AIS &copy; Fintraffic / Digitraffic, CC BY 4.0");

async function ask(path, params = {}) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

async function updateVessels() {
  const list = await ask("/vessels");
  vessels = new Map(list.map((v) => [v.mmsi, v]));
  lastVessels = Date.now();
}

function minutesSince(ms) {
  return (Date.now() - ms) / 60_000;
}

function name(mmsi) {
  return ais.clean(vessels.get(mmsi)?.name) || `MMSI ${mmsi}`;
}

// Arrow oriented by heading (or course) for moving ships, dot for stationary ones;
// colour by risk level (notebook 04)
function look(mmsi, pos) {
  const v = ais.speed(pos.sog);
  const dir = ais.heading(pos.heading) ?? ais.course(pos.cog);
  const moving = v != null && v >= STOPPED_KN && dir != null;
  const faded = minutesSince(pos.timestampExternal) > FADED_MIN;
  return { moving, dir: moving ? Math.round(dir) : 0, faded, risk: levelOf(mmsi), listed: listsOf(mmsi).length > 0 };
}

function icon({ moving, dir, faded, risk, listed }) {
  // Purple outline for ships on sanctions or shadow-fleet lists
  const classes = `ship ${moving ? "moving" : "stationary"}${faded ? " faded" : ""} risk-${risk}${listed ? " listed" : ""}`;
  // High and medium risk ships are larger, to be seen at once; listed ones a bit more, for the outline
  const k = (risk === "high" ? 1.6 : risk === "medium" ? 1.3 : 1) * (listed ? 1.25 : 1);
  const [w, h] = moving ? [12 * k, 16 * k] : [8 * k, 8 * k];
  const html = moving
    ? `<svg viewBox="0 0 12 16" width="${w}" height="${h}" style="transform: rotate(${dir}deg)"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg>`
    : `<svg viewBox="0 0 8 8" width="${w}" height="${h}"><circle cx="4" cy="4" r="3"/></svg>`;
  return L.divIcon({ className: classes, html, iconSize: [w, h] });
}

function clock(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function row(label, value) {
  return value == null || value === "" ? "" : `<tr><th>${label}</th><td>${value}</td></tr>`;
}

function card(mmsi) {
  const s = ships.get(mmsi);
  const p = s.pos;
  const info = vessels.get(mmsi) || {};
  const v = ais.speed(p.sog);
  const c = ais.course(p.cog);
  const l = ais.length(info);
  const min = Math.round(minutesSince(p.timestampExternal));
  return `<div class="ship-card">
    <h3>${name(mmsi)}</h3>
    ${riskSection(mmsi)}
    <table>
      ${row("MMSI", mmsi)}
      ${row("IMO", info.imo || null)}
      ${row("Type", ais.shipType(info.shipType))}
      ${row("Length", l ? `${l} m` : null)}
      ${row("Status", ais.navStatus(p.navStat))}
      ${row("Speed", v != null ? `${v.toFixed(1)} kn` : "not available")}
      ${row("Course", c != null ? `${Math.round(c)}°` : null)}
      ${row("Destination", ais.clean(info.destination) || null)}
      ${row("Position receiver", ais.receiver(info.posType))}
      ${row("GNSS status", ais.gnssStatus(p.timestamp))}
      ${row("Last position", `${clock(p.timestampExternal)} (${min < 1 ? "just now" : `${min} min ago`})`)}
      ${row("Seen this session", `${s.track.length} position${s.track.length === 1 ? "" : "s"}`)}
    </table>
    ${historySection(mmsi)}
    <button type="button" class="show" data-evidence="${mmsi}">Download evidence file</button>
  </div>`;
}

function add(f) {
  const mmsi = f.mmsi ?? f.properties.mmsi;
  if (!ais.isShip(mmsi)) return;
  const [lon, lat] = f.geometry.coordinates;
  const pos = { ...f.properties, lat, lon };
  let s = ships.get(mmsi);
  if (!s) {
    s = { pos, track: [], marker: null, key: "" };
    ships.set(mmsi, s);
  } else if (pos.timestampExternal <= s.pos.timestampExternal) {
    return; // position already seen or older
  }
  s.pos = pos;
  s.track.push([lat, lon, pos.timestampExternal, pos.sog]);
  if (s.track.length > MAX_TRACK) s.track.shift();
}

// Aligns the markers on the map with the latest positions; returns the number of ships shown
function draw() {
  let shown = 0;
  for (const [mmsi, s] of ships) {
    const visible = minutesSince(s.pos.timestampExternal) <= HIDDEN_MIN;
    if (!visible) {
      if (s.marker) {
        layer.removeLayer(s.marker);
        s.marker = null;
      }
      continue;
    }
    shown++;
    const a = look(mmsi, s.pos);
    const onMap = isolated == null || mmsi === isolated;
    const key = `${a.moving}|${a.dir}|${a.faded}|${a.risk}|${a.listed}`;
    if (!s.marker) {
      // Risky ships sit above the others
      const above = { high: 1000, medium: 500, low: 100 }[a.risk] ?? 0;
      s.marker = L.marker([s.pos.lat, s.pos.lon], { icon: icon(a), keyboard: false, zIndexOffset: above })
        .bindTooltip(() => name(mmsi), { direction: "top", offset: [0, -6] })
        .bindPopup(() => card(mmsi), { maxWidth: 320 })
        .on("popupopen", () => showTrack(mmsi))
        .on("popupclose", () => { if (isolated !== mmsi) trackLine.remove(); });
      if (onMap) layer.addLayer(s.marker);
    } else {
      s.marker.setLatLng([s.pos.lat, s.pos.lon]);
      if (key !== s.key) {
        s.marker.setIcon(icon(a));
        s.marker.setZIndexOffset({ high: 1000, medium: 500, low: 100 }[a.risk] ?? 0);
      }
    }
    s.key = key;
    if (onMap && !layer.hasLayer(s.marker)) layer.addLayer(s.marker);
    if (!onMap && layer.hasLayer(s.marker)) layer.removeLayer(s.marker);
  }
  if (isolated != null) showTrack(isolated);
  return shown;
}

// Redraws all ships at once (for example when the risk scores arrive)
export function redraw() {
  draw();
}

// Static data of the ship (Digitraffic): name, type, dimensions, declared receiver...
export function shipInfo(mmsi) {
  return vessels.get(mmsi) ?? {};
}

// Is the ship on the live map right now?
export function isLive(mmsi) {
  return Boolean(ships.get(mmsi)?.marker);
}

// Centres the map on a live ship and opens its card
export function openShip(mmsi) {
  const s = ships.get(mmsi);
  if (!s?.marker) return;
  if (!map.hasLayer(layer)) layer.addTo(map);
  map.setView(s.marker.getLatLng(), Math.max(map.getZoom(), 9));
  s.marker.openPopup();
}

function showTrack(mmsi) {
  trackLine.setLatLngs(ships.get(mmsi).track.map(([lat, lon]) => [lat, lon])).addTo(map);
}

// Shows only one ship with its track (positions seen since the page was opened), and fits the map to it
export function isolateShip(mmsi) {
  const s = ships.get(mmsi);
  if (!s?.marker) return null;
  isolated = mmsi;
  if (!map.hasLayer(layer)) layer.addTo(map);
  draw();
  const points = s.track.map(([lat, lon]) => [lat, lon]);
  if (points.length > 1) map.fitBounds(L.latLngBounds(points).pad(0.3), { maxZoom: 11 });
  else map.setView(s.marker.getLatLng(), Math.max(map.getZoom(), 10));
  s.marker.openPopup();
  return { name: name(mmsi), positions: s.track.length, since: s.track.length ? clock(s.track[0][2]) : null };
}

// Back to all the ships
export function showAllShips() {
  if (isolated == null) return;
  isolated = null;
  trackLine.remove();
  map.closePopup();
  draw();
}

function status(text, cls) {
  statusEl.textContent = text;
  statusEl.className = `status ${cls}`;
}

async function round() {
  if (document.hidden) return; // browser tab in the background: no requests
  try {
    if (Date.now() - lastVessels > VESSELS_EVERY) await updateVessels();
    const started = Date.now();
    // The first time all the latest positions (even hours old), then only the new ones
    const params = lastQuery ? { from: lastQuery - MARGIN } : {};
    const data = await ask("/locations", params);
    lastQuery = started;
    data.features.forEach(add);
    const shown = draw();
    status(`Live AIS · ${shown} vessels · updated ${clock(Date.now())}`, "active");
    document.dispatchEvent(new CustomEvent("live-updated"));
  } catch (error) {
    console.error("Live AIS:", error);
    status("Live AIS: connection lost, retrying…", "error");
  }
}

function legend() {
  legendItem(`<div><span class="ship moving"><svg viewBox="0 0 12 16" width="10" height="13"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg></span> Moving vessel</div>
    <div><span class="ship stationary"><svg viewBox="0 0 8 8" width="8" height="8"><circle cx="4" cy="4" r="3"/></svg></span> Stationary vessel</div>
    <div class="note">Faded: no update for ${FADED_MIN}+ min</div>`);
}

export function startLive(element) {
  statusEl = element;
  status("Live AIS: connecting…", "");
  layersControl.addOverlay(layer, LAYERS.live);
  legend();
  round();
  setInterval(round, EVERY);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) round(); // back on the tab: update at once
  });
}
