// "GNSS interference" layer: areas where jamming or spoofing of the GNSS signal is most likely, estimated from how
// each ship's AIS messages change over time (notebook 06).
// The recordings give the past windows and an overall view; the live part applies the same rules, with the same
// thresholds, to the ships on the map since the page was opened.

import { map, layersControl, legendItem } from "./map.js";
import { ships } from "./live.js";
import { renderer } from "./cables.js";

const MINUTE = 60_000;
const LIVE_MIN = 60; // the live view looks at the last 60 minutes

let data = null;            // gnss_interference.json
let view = "overall";       // "overall", "live" or the index of a window
let animation = null;
let control = null;
const pageOpened = Date.now();

// The cells sit on the same canvas as the cables, below them (bringToBack), and below the ships
const layer = L.layerGroup();

// Probability classes (the background, the mean share of ships hit, is about 3–4%)
const CLASSES = [
  { from: 0.2, colour: "#922b21", name: "20% or more" },
  { from: 0.12, colour: "#e74c3c", name: "12–20%" },
  { from: 0.06, colour: "#f39c12", name: "6–12%" },
  { from: 0, colour: "#f7dc6f", name: "below 6%" },
];
const colour = (p) => CLASSES.find((c) => p >= c.from).colour;

const number = (x) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const percent = (p) => `${Math.round(p * 100)}%`;

function when(iso) {
  return new Date(iso).toLocaleString("en-GB", {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
  });
}
const until = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

// ---------- live part: the same rules as notebook 06, ship by ship ----------

const memory = new Map();       // mmsi -> { pos, good: {lat, lon, ms}, total, bad, falsePos, frozen }
const liveEvents = [];          // { mmsi, ms, kind, cell }
const observed = new Map();     // cell -> Map(mmsi -> ms of the last good position while moving)
let knownCells = new Set();     // sea cells seen in the recordings: outside these the position does not count

const na = (sog) => sog == null || sog >= 102.2;
const moving = (p, r) => !na(p.sog) && p.sog >= r.moving_kn && p.sog <= r.impossible_speed_kn;
const gnssBad = (p, r) => r.timestamp_bad.includes(p.timestamp) || (p.heading < 360 && (na(p.sog) || p.cog >= 360));

function cellKey(lon, lat) {
  const [cl, ca] = data.cell;
  return `${(Math.floor(lon / cl) * cl).toFixed(2)}|${(Math.floor(lat / ca) * ca).toFixed(3)}`;
}

function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function followShips() {
  const r = data.rules;
  // Only the last hour is kept: older events and observations are no longer needed
  const since = Date.now() - LIVE_MIN * MINUTE;
  while (liveEvents.length && liveEvents[0].ms < since) liveEvents.shift();
  for (const seen of observed.values()) for (const [mmsi, ms] of seen) if (ms < since) seen.delete(mmsi);
  for (const [mmsi, s] of ships) {
    const p = s.pos;
    const m = memory.get(mmsi);
    if (!m) {
      memory.set(mmsi, { pos: p, good: null, total: 1, bad: gnssBad(p, r) ? 1 : 0, falsePos: false, frozen: false });
      continue;
    }
    const prev = m.pos;
    if (p.timestampExternal <= prev.timestampExternal) continue; // no new position
    const dt = (p.timestampExternal - prev.timestampExternal) / 1000;
    const d = km(prev, p);
    const bad = gnssBad(p, r);
    m.total++;
    if (bad) m.bad++;
    const alwaysBad = m.total >= 10 && m.bad / m.total >= r.always_bad;
    const falsePos = (!na(p.sog) && p.sog > r.impossible_speed_kn) || (d > r.jump_km && d / 1.852 / (dt / 3600) > r.jump_kn);
    const frozen = d === 0 && moving(p, r) && moving(prev, r) && dt >= 60;
    const lost = bad && !gnssBad(prev, r) && moving(prev, r) && dt <= 1800 && !alwaysBad;

    // Event: start of a run of anomalous messages, placed at the last good position (at most 60 min earlier)
    const fresh = [["lost_fix", lost], ["false_position", falsePos && !m.falsePos], ["frozen_position", frozen && !m.frozen]];
    for (const [kind, yes] of fresh) {
      if (yes && m.good && p.timestampExternal - m.good.ms <= r.last_good_max_min * MINUTE) {
        liveEvents.push({ mmsi, ms: p.timestampExternal, kind, cell: cellKey(m.good.lon, m.good.lat) });
      }
    }
    m.falsePos = falsePos;
    m.frozen = frozen;

    const cell = cellKey(p.lon, p.lat);
    if (!bad && !falsePos && !frozen && knownCells.has(cell)) {
      m.good = { lat: p.lat, lon: p.lon, ms: p.timestampExternal };
      if (moving(p, r)) {
        if (!observed.has(cell)) observed.set(cell, new Map());
        observed.get(cell).set(mmsi, p.timestampExternal);
      }
    }
    m.pos = p;
  }
}

// Cells of the live view (same format as the file: lon, lat, n, k, per kind, p)
function liveCells() {
  const since = Date.now() - LIVE_MIN * MINUTE;
  const count = new Map();
  for (const [cell, seen] of observed) {
    const n = [...seen.values()].filter((ms) => ms >= since).length;
    if (n) count.set(cell, { n, hit: new Map() });
  }
  for (const e of liveEvents) {
    if (e.ms < since) continue;
    if (!count.has(e.cell)) count.set(e.cell, { n: 0, hit: new Map() });
    const h = count.get(e.cell).hit;
    if (!h.has(e.mmsi)) h.set(e.mmsi, new Set());
    h.get(e.mmsi).add(e.kind);
  }
  return [...count].map(([cell, { n, hit }]) => {
    const [lon, lat] = cell.split("|").map(Number);
    const k = hit.size;
    const ofKind = (t) => [...hit.values()].filter((s) => s.has(t)).length;
    const nn = Math.max(n, k);
    return [lon, lat, nn, k, ofKind("lost_fix"), ofKind("false_position"), ofKind("frozen_position"), probability(k, nn)];
  });
}

const probability = (k, n) => (k + data.background * data.background_strength) / (n + data.background_strength);

// ---------- drawing ----------

function viewCells() {
  if (view === "live") return liveCells();
  if (view === "overall") return data.overall;
  return data.windows[view].cells;
}

function card([lon, lat, n, k, lost, falsePos, frozen, p]) {
  const [cl, ca] = data.cell;
  return `<div class="ship-card"><h3>GNSS interference (estimated)</h3>
    <p class="small">${lon.toFixed(2)}–${(lon + cl).toFixed(2)}°E, ${lat.toFixed(2)}–${(lat + ca).toFixed(2)}°N · ${viewLabel()}</p>
    <table>
      <tr><th>Probability</th><td><strong>${percent(p)}</strong> (sea average ${percent(data.background)})</td></tr>
      <tr><th>Moving vessels seen</th><td>${number(n)}</td></tr>
      <tr><th>…with GNSS anomalies</th><td>${number(k)}</td></tr>
      <tr><th>Lost GNSS fix</th><td>${number(lost)}</td></tr>
      <tr><th>False position (spoofing)</th><td>${number(falsePos)}</td></tr>
      <tr><th>Frozen position</th><td>${number(frozen)}</td></tr>
    </table>
    <p class="small muted">${view === "overall" ? "Recordings combined: each window weighs half as much every 48 hours. " : ""}Estimated from how each vessel's AIS messages change over time; not a direct GNSS measurement.</p>
  </div>`;
}

function redraw() {
  if (!data || !map.hasLayer(layer)) return;
  layer.clearLayers();
  const [cl, ca] = data.cell;
  for (const c of viewCells()) {
    const [lon, lat, , k, , , , p] = c;
    const hit = k > 0;
    L.rectangle([[lat, lon], [lat + ca, lon + cl]], {
      renderer, stroke: hit, weight: 1, color: "#ffffff",
      fillColor: hit ? colour(p) : "#909497", fillOpacity: hit ? 0.55 : 0.1,
    }).bindPopup(() => card(c), { maxWidth: 300 }).addTo(layer).bringToBack();
  }
  updateControl();
}

// ---------- time control ----------

function viewLabel() {
  if (view === "live") {
    const since = new Date(Math.max(pageOpened, Date.now() - LIVE_MIN * MINUTE));
    return `Live · since ${since.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (last ${LIVE_MIN} min max)`;
  }
  if (view === "overall") return `All recordings to ${when(data.data_end)} UTC, recent weigh more`;
  const w = data.windows[view];
  return `${when(w.start)}–${until(w.end)} UTC · ${w.vessels} vessels`;
}

function updateControl() {
  if (!control) return;
  control.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === String(view))));
  const slider = control.querySelector("input");
  slider.classList.toggle("off", typeof view !== "number");
  if (typeof view === "number") slider.value = String(view);
  control.querySelector(".label").textContent = viewLabel();
  control.querySelector(".play").textContent = animation ? "■" : "▶";
}

function choose(v) {
  view = v;
  redraw();
}

function stopAnimation() {
  clearInterval(animation);
  animation = null;
}

// ▶ goes through the windows in time order and ends on the overall view
function playWindows() {
  if (animation) {
    stopAnimation();
    updateControl();
    return;
  }
  let i = 0;
  choose(0);
  animation = setInterval(() => {
    i++;
    if (i < data.windows.length) choose(i);
    else {
      stopAnimation();
      choose("overall");
    }
  }, 1500);
  updateControl();
}

const timePanel = L.control({ position: "topright" }); // below the layers panel, away from the legend
timePanel.onAdd = () => {
  const box = L.DomUtil.create("div", "interference-control");
  box.innerHTML = `<div class="subtitle">GNSS interference over time</div>
    <div class="views">
      <button type="button" data-view="overall">All (weighted)</button>
      <button type="button" data-view="live">Live</button>
    </div>
    <div class="slider">
      <button type="button" class="play" title="Play the recording windows in order">▶</button>
      <input type="range" min="0" max="${data.windows.length - 1}" step="1" aria-label="Recording window">
    </div>
    <div class="label"></div>`;
  box.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => {
    stopAnimation();
    choose(b.dataset.view);
  }));
  box.querySelector("input").addEventListener("input", (e) => {
    stopAnimation();
    choose(Number(e.target.value));
  });
  box.querySelector(".play").addEventListener("click", playWindows);
  L.DomEvent.disableClickPropagation(box);
  L.DomEvent.disableScrollPropagation(box);
  control = box;
  return box;
};

export async function loadInterference() {
  const r = await fetch("data/gnss_interference.json");
  if (!r.ok) throw new Error(`gnss_interference.json: HTTP ${r.status}`);
  data = await r.json();
  knownCells = new Set(data.overall.map(([lon, lat]) => cellKey(lon, lat)));

  layersControl.addOverlay(layer, "GNSS interference (estimated)");
  legendItem(`<div class="subtitle">GNSS interference, estimated from AIS (layer)</div>
    ${CLASSES.map((c) => `<div><svg width="18" height="12"><rect x="2" y="1" width="14" height="10" fill="${c.colour}" fill-opacity="0.7"/></svg> ${c.name}</div>`).join("")}
    <div><svg width="18" height="12"><rect x="2" y="1" width="14" height="10" fill="#909497" fill-opacity="0.25"/></svg> vessels seen, no anomaly</div>
    <div class="note">Probability that a moving vessel here shows GNSS loss, false or frozen positions.</div>`);

  // The time control appears only with the layer on
  map.on("overlayadd", (e) => {
    if (e.layer !== layer) return;
    timePanel.addTo(map);
    redraw();
  });
  map.on("overlayremove", (e) => {
    if (e.layer !== layer) return;
    stopAnimation();
    timePanel.remove();
    control = null;
  });
  // The live part follows the ships at every round of positions, even with the layer off
  document.addEventListener("live-updated", () => {
    followShips();
    if (view === "live") redraw();
  });
}
