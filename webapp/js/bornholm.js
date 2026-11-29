// Bornholm example (prepared by pipeline/05_bornholm.ipynb): the real night of 15/11/2026 replayed,
// with "Vessel A" slowing down over C-Lion 1 (simulated slowdown), and the radar check at 05:15.

import { map, layersControl } from "./map.js";
import * as ais from "./ais.js";
import { cableLines } from "./cables.js";
import { rankSuspects, showSuspects } from "./suspects.js";

let data = null;
let t = 0;               // seconds from the start of the window (03:00 UTC)
let duration = 0;
let speed = 300;         // seconds of night for every real second: 2 hours in 24 seconds
let running = false;
let lastFrame = null;
let stoppedAtAlarm = false;

const layer = L.layerGroup();
const crossingMarks = L.layerGroup().addTo(layer);
const radar = L.layerGroup();
const ships = [];        // { data, marker, visible }
let vesselA = null;
let trackA = null;
let alarmA = null;
let alarmCircle = null;
let crossingsShown = 0;

const el = (id) => document.getElementById(id);

function clock(seconds) {
  const d = new Date(Date.parse(data.start) + seconds * 1000);
  return d.toISOString().slice(11, 19) + " UTC";
}

// Position of a ship at second s, interpolating between two samples (null if the ship is not there)
function position(track, s) {
  if (s < track[0][0] || s > track.at(-1)[0] + 60) return null;
  let lo = 0;
  let hi = track.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (track[m][0] <= s) lo = m; else hi = m;
  }
  const a = track[lo];
  const b = track[hi];
  if (s <= a[0] || b[0] - a[0] > 120 || hi === lo) return { lat: a[1], lon: a[2], sog: a[3], cog: a[4] };
  const f = (s - a[0]) / (b[0] - a[0]);
  return { lat: a[1] + f * (b[1] - a[1]), lon: a[2] + f * (b[2] - a[2]), sog: a[3], cog: a[4] };
}

function icon(cls, scale = 1) {
  const w = 12 * scale;
  const h = 16 * scale;
  return L.divIcon({
    className: `ship moving ${cls}`,
    html: `<svg viewBox="0 0 12 16" width="${w}" height="${h}"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg>`,
    iconSize: [w, h],
  });
}

function makeShip(v, cls, scale, text) {
  const marker = L.marker([0, 0], { icon: icon(cls, scale), keyboard: false, pane: "detections" })
    .bindTooltip(text, { direction: "top", offset: [0, -8] });
  return { data: v, marker, visible: false };
}

function describe(v) {
  const parts = [ais.shipTypeText(v.type), v.length ? `${v.length} m` : null].filter(Boolean).join(" · ");
  return `<strong>${v.name || `MMSI ${v.mmsi}`}</strong><br>${parts}${v.lists ? `<br><span class="on-list">On lists: ${v.lists}</span>` : ""}`;
}

function updateShip(v, s) {
  const p = position(v.data.track, s);
  if (!p) {
    if (v.visible) { layer.removeLayer(v.marker); v.visible = false; }
    return;
  }
  v.marker.setLatLng([p.lat, p.lon]);
  if (!v.visible) { layer.addLayer(v.marker); v.visible = true; }
  const svg = v.marker.getElement()?.querySelector("svg");
  if (svg && p.cog != null) svg.style.transform = `rotate(${p.cog}deg)`;
}

function draw() {
  for (const v of ships) updateShip(v, t);
  updateShip(vesselA, t);

  // Track of Vessel A after crossing the cable
  const after = data.vessel_a.track.filter((x) => x[0] >= data.vessel_a.s_crossing - 60 && x[0] <= t).map((x) => [x[1], x[2]]);
  trackA.setLatLngs(after);

  // Cable crossings that already happened: purple dots
  const list = data.crossings.list;
  const soFar = list.filter((x) => x.s <= t).length;
  if (soFar !== crossingsShown) {
    crossingMarks.clearLayers();
    for (const x of list.filter((y) => y.s <= t)) {
      L.circleMarker([x.lat, x.lon], { pane: "detections", radius: 3, color: "#8e44ad", weight: 1, fillOpacity: 0.7 })
        .bindTooltip(`${x.name || x.mmsi} crossed ${x.cable}`).addTo(crossingMarks);
    }
    crossingsShown = soFar;
  }

  // Alarm of Vessel A
  const fired = t >= alarmA.s;
  el("bh-alarm").hidden = !fired;
  if (fired && !map.hasLayer(alarmCircle) && map.hasLayer(layer)) alarmCircle.addTo(layer);
  if (!fired) layer.removeLayer(alarmCircle);
  if (fired && running && !stoppedAtAlarm) {
    stoppedAtAlarm = true;
    pause(); // the replay stops at the alarm: Play starts it again
  }

  el("bh-clock").textContent = clock(t);
  el("bh-slider").value = String(Math.round(t));
  el("bh-crossings").textContent = String(soFar);
  el("bh-alarms").textContent = fired ? "1 (Vessel A)" : "0";
}

function frame(now) {
  if (!running) return;
  if (lastFrame != null) t = Math.min(duration, t + ((now - lastFrame) / 1000) * speed);
  lastFrame = now;
  draw();
  if (t >= duration) { pause(); return; }
  requestAnimationFrame(frame);
}

function play() {
  if (t >= duration) { t = 0; stoppedAtAlarm = false; }
  if (!map.hasLayer(layer)) layer.addTo(map);
  map.removeLayer(radar);
  running = true;
  lastFrame = null;
  el("bh-play").textContent = "Pause";
  requestAnimationFrame(frame);
}

function pause() {
  running = false;
  el("bh-play").textContent = t >= duration ? "Replay" : "Play";
}

function showRadar() {
  pause();
  const r = data.radar;
  radar.clearLayers();
  const [w, s, e, n] = r.bbox;
  L.imageOverlay(r.image, [[s, w], [n, e]], { pane: "radar", opacity: 0.9 }).addTo(radar);
  for (const a of r.ais) {
    L.circleMarker([a.lat, a.lon], { pane: "detections", radius: 3, color: "#fff", weight: 1, fillColor: "#2e86c1", fillOpacity: 1 })
      .bindTooltip(`<strong>${a.name || a.mmsi}</strong><br>${ais.shipTypeText(a.type)} · ${a.length ?? "?"} m · AIS position at image time`)
      .addTo(radar);
  }
  const colours = { matched: "#1e8449", dark: "#c0392b", weak: "#e67e22" };
  for (const d of r.detections) {
    L.circleMarker([d.lat, d.lon], { pane: "detections", radius: 9, color: colours[d.status], weight: 2, fill: false, dashArray: d.status === "weak" ? "3 3" : null })
      .bindTooltip(d.status === "matched" ? `<strong>${d.name}</strong><br>Radar echo matches its AIS position (${d.dist_m} m)` :
        `${d.status === "dark" ? "Radar only: dark vessel" : "Weak radar echo"}<br>Peak ${d.peak_db} dB · ${d.px} pixels`)
      .addTo(radar);
  }
  map.removeLayer(layer);
  radar.addTo(map);
  map.fitBounds([[s, w], [n, e]], { padding: [20, 20] });
}

function panel() {
  const a = alarmA;
  const confirmed = data.radar.ais.filter((x) => x.status === "confirmed").length;
  const dark = data.radar.detections.filter((x) => x.status === "dark").length;
  const listed = data.vessels.filter((v) => v.lists);
  el("case-bornholm").innerHTML = `
    <h2>Bornholm example</h2>
    <p class="empty">A real night in the Bornholm strait (15 Nov 2026), from Danish historical AIS. C-Lion 1, the cable cut in
      November 2024, runs right under the shipping lane.</p>
    <div class="player">
      <div class="controls">
        <button id="bh-play" class="primary">Play</button>
        <span id="bh-clock" class="clock">03:00:00 UTC</span>
        <select id="bh-speed" aria-label="Replay speed">
          <option value="60">×60</option><option value="300" selected>×300</option><option value="900">×900</option>
        </select>
      </div>
      <input id="bh-slider" type="range" min="0" max="${duration}" step="10" value="0" aria-label="Time">
      <div class="counters">
        <div><span id="bh-crossings" class="number">0</span> cable crossings</div>
        <div><span id="bh-alarms" class="number">0</span> alarms</div>
      </div>
    </div>
    <div id="bh-alarm" class="alarm" hidden>
      <strong>ALERT ${clock(a.s).slice(0, 5)} UTC · Vessel A</strong><br>
      Slowed from ${a.v_before} to ${a.v_after} kn, ${a.cable_dist_m} m from ${a.cable}, ${((a.s - data.vessel_a.s_crossing) / 60).toFixed(1)} min
      after the slowdown began.
      <div class="sim-note">Simulated: the real ship kept its speed. We replayed its true track ${data.vessel_a.drop_kn} kn slower after it
        crossed ${data.vessel_a.cable}, as the Eagle S did while dragging its anchor.</div>
    </div>
    <ol class="acts">
      <li><strong>Normal traffic.</strong> ${data.crossings.vessels} vessels cross cables and pipelines ${data.crossings.total} times in two hours, including
        ${listed.map((v) => `<strong>${v.name}</strong> (${v.lists})`).join(", ") || "no listed vessel"}: steady speed, <strong>no alarm</strong>.
        SeaCure flags behaviour, not reputation.</li>
      <li><strong>Vessel A</strong> (a real ${data.vessel_a.length} m ${ais.shipTypeText(data.vessel_a.type).toLowerCase()} ship) crosses ${data.vessel_a.cable} at ${clock(data.vessel_a.s_crossing).slice(0, 5)} UTC
        and slows down: the alarm fires ${((a.s - data.vessel_a.s_crossing) / 60).toFixed(1)} minutes later.</li>
      <li><strong>Sentinel-1 check, ${clock((Date.parse(data.radar.time) - Date.parse(data.start)) / 1000).slice(0, 5)} UTC:</strong>
        ${confirmed} of ${data.radar.ais.length} AIS vessels confirmed by the radar, ${dark} dark vessels.
        <button id="bh-radar" class="show">Show radar image</button></li>
      <li><strong>Suppose ${a.cable} reports a fault at ${clock(sFailure()).slice(0, 5)} UTC.</strong>
        <button id="bh-who" class="show">Who could have cut ${a.cable}?</button><div id="bh-suspects"></div></li>
    </ol>`;

  el("bh-play").addEventListener("click", () => (running ? pause() : play()));
  el("bh-speed").addEventListener("change", (e) => { speed = Number(e.target.value); });
  el("bh-slider").addEventListener("input", (e) => {
    t = Number(e.target.value);
    stoppedAtAlarm = t >= alarmA.s;
    if (!map.hasLayer(layer)) layer.addTo(map);
    map.removeLayer(radar);
    draw();
  });
  el("bh-radar").addEventListener("click", showRadar);
  el("bh-who").addEventListener("click", whoCut);
}

// Hypothetical failure: the minute after Vessel A's alarm
const sFailure = () => Math.ceil((Date.parse(alarmA.time) - Date.parse(data.start)) / 60_000) * 60;

// "Who could have cut C-Lion 1?" with all the ships of the night: here the risk scale counts only the lists
// (+10 on the scale), because these Danish ships are not in our recordings
function whoCut() {
  pause();
  const ms0 = Date.parse(data.start);
  const toShip = (v, name) => ({
    mmsi: v.mmsi, name, type: ais.shipTypeText(v.type), length: v.length,
    points: v.track.map(([s, lat, lon, sog]) => [ms0 + s * 1000, lat, lon, sog]),
    risk: v.lists ? { score: 10, text: `On lists: ${v.lists} (+10 on the risk scale)` } : null,
  });
  const all = [...data.vessels.map((v) => toShip(v, v.name)), toShip(data.vessel_a, `Vessel A (${data.vessel_a.name}, simulated slowdown)`)];
  const failureTime = ms0 + sFailure() * 1000;
  showSuspects(el("bh-suspects"), rankSuspects({ lines: cableLines(alarmA.cable), failureTime, ships: all }), {
    cable: alarmA.cable, failureTime,
    note: "The night starts at 03:00 UTC: only 1 hour 40 minutes of tracks before the fault.",
  });
}

async function load() {
  const r = await fetch("data/bornholm.json");
  if (!r.ok) throw new Error(`bornholm.json: HTTP ${r.status}`);
  data = await r.json();
  duration = (Date.parse(data.end) - Date.parse(data.start)) / 1000;
  alarmA = data.alarms.find((x) => x.simulated);

  for (const v of data.vessels) {
    const cls = v.lists ? "on-list" : "replay";
    ships.push(makeShip(v, cls, v.lists ? 1.4 : 1, describe(v)));
  }
  const a = data.vessel_a;
  vesselA = makeShip(a, "vessel-a", 1.7, `<strong>Vessel A</strong> (simulated slowdown)<br>${ais.shipTypeText(a.type)} · ${a.length} m`);
  vesselA.marker.setZIndexOffset(1000);
  trackA = L.polyline([], { color: "#c0392b", weight: 3, opacity: 0.8, pane: "detections" }).addTo(layer);
  alarmCircle = L.circleMarker([alarmA.lat, alarmA.lon], { pane: "detections", radius: 18, color: "#c0392b", weight: 3, fill: false, className: "pulse" });

  panel();
  layersControl.addOverlay(layer, "Bornholm replay (15 Nov)");
  layersControl.addOverlay(radar, "Bornholm Sentinel-1 check");
  draw();
}

// Called by app.js when the Bornholm case opens: the map moves to the strait
export async function openBornholm() {
  if (!data) await load();
  if (!map.hasLayer(layer) && !map.hasLayer(radar)) layer.addTo(map);
  const [w, s, e, n] = data.area;
  map.fitBounds([[s + 0.1, w + 0.2], [n - 0.05, e - 0.1]]);
}

// Called by app.js when the case is left: the replay stops and its layers go away
export function closeBornholm() {
  if (!data) return;
  if (running) pause();
  map.removeLayer(layer);
  map.removeLayer(radar);
}
