// Eagle S case (prepared by pipeline/07_eagle_s.ipynb): the real AIS track of 25/12/2024 replayed with SeaCure's
// rules. At 10:26 UTC Estlink 2 fails; the ship crosses it in a gap of the track, then stays slow for the whole day
// (anchor dragged, according to the investigation). At the end: "Who could have cut Estlink 2?".

import { map, layersControl, hideLayers, restoreLayers } from "./map.js";
import { cableLines, STYLES } from "./cables.js";
import { rankSuspects, showSuspects } from "./suspects.js";

// Today's layers in the same waters: they are hidden during the case and switched back on when leaving it
const TODAYS_LAYERS = ["Live AIS vessels (Finland)", "Recorded events (history)", "GNSS interference (estimated)",
  "GNSS receiver declared in AIS", "Sentinel-1 radar passes"];

let data = null;
let t = 0;
let duration = 0;
let speed = 1800;        // 21 hours in about 40 seconds
let running = false;
let lastFrame = null;
let stoppedAtAlarm = false;
let hidden = [];

const layer = L.layerGroup();
const marks = L.layerGroup().addTo(layer);
let ship = null;
let solid = null;        // track travelled (stretches with positions)
let dashed = null;       // track travelled inside the gaps (dashed)
let alarmCircle = null;
let failureMark = null;
let crossingsShown = -1;

const el = (id) => document.getElementById(id);
const t0 = () => Date.parse(data.start);
const clock = (s) => new Date(t0() + s * 1000).toISOString().slice(11, 16) + " UTC";

// Position at second s: interpolated even inside the gaps (then it is an estimate)
function position(s) {
  const tr = data.track;
  if (s <= tr[0][0]) return { lat: tr[0][1], lon: tr[0][2], sog: tr[0][3], cog: tr[0][4], estimate: false };
  let i = tr.findIndex((p) => p[0] > s);
  if (i < 0) i = tr.length - 1;
  const a = tr[i - 1];
  const b = tr[i];
  const f = Math.min(1, (s - a[0]) / (b[0] - a[0] || 1));
  const estimate = b[0] - a[0] > 15 * 60;
  return { lat: a[1] + f * (b[1] - a[1]), lon: a[2] + f * (b[2] - a[2]), sog: estimate ? null : a[3], cog: a[4], estimate };
}

function icon(estimate) {
  return L.divIcon({
    className: `ship moving vessel-a${estimate ? " faded" : ""}`,
    html: `<svg viewBox="0 0 12 16" width="20" height="27"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg>`,
    iconSize: [20, 27],
  });
}

function draw() {
  const p = position(t);
  ship.setLatLng([p.lat, p.lon]);
  ship.setIcon(icon(p.estimate));
  const svg = ship.getElement()?.querySelector("svg");
  if (svg && p.cog != null) svg.style.transform = `rotate(${p.cog}deg)`;

  // Track travelled: normal stretches solid, stretches inside gaps dashed
  const tr = data.track;
  const solidParts = [];
  const gapParts = [];
  for (let i = 1; i < tr.length && tr[i - 1][0] <= t; i++) {
    const a = tr[i - 1];
    const b = tr[i][0] <= t ? tr[i] : [t, p.lat, p.lon];
    (tr[i][0] - a[0] > 15 * 60 ? gapParts : solidParts).push([[a[1], a[2]], [b[1], b[2]]]);
  }
  solid.setLatLngs(solidParts);
  dashed.setLatLngs(gapParts);

  // Crossings with cables and pipelines that already happened
  const soFar = data.crossings.filter((x) => x.s <= t);
  if (soFar.length !== crossingsShown) {
    marks.clearLayers();
    for (const x of soFar) {
      L.circleMarker([x.lat, x.lon], { pane: "detections", radius: 4, color: "#fff", weight: 1, fillColor: (STYLES[x.type] ?? STYLES.telecom).colour, fillOpacity: 1 })
        .bindTooltip(`Crossed <strong>${x.cable}</strong> at ${clock(x.s)}${x.in_gap ? " (estimated: gap in the track)" : ""}`)
        .addTo(marks);
    }
    crossingsShown = soFar.length;
  }

  // Estlink 2 failure and SeaCure alarm
  const f = data.failure;
  const failed = t >= f.s;
  el("es-failure").hidden = !failed;
  if (failed && !layer.hasLayer(failureMark)) failureMark.addTo(layer);
  if (!failed) layer.removeLayer(failureMark);

  const a = data.alarm;
  const fired = t >= a.s;
  el("es-alarm").hidden = !fired;
  if (fired && !layer.hasLayer(alarmCircle)) alarmCircle.addTo(layer);
  if (!fired) layer.removeLayer(alarmCircle);
  if (fired && running && !stoppedAtAlarm) {
    stoppedAtAlarm = true;
    pause(); // the replay stops at the alarm: Play starts it again
  }

  el("es-clock").textContent = clock(t);
  el("es-slider").value = String(Math.round(t));
  el("es-ship-speed").textContent = p.sog == null ? "–" : p.sog.toFixed(1);
  el("es-crossings").textContent = String(soFar.length);
  el("es-alarms").textContent = fired ? "1" : "0";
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
  running = true;
  lastFrame = null;
  el("es-play").textContent = "Pause";
  requestAnimationFrame(frame);
}

function pause() {
  running = false;
  el("es-play").textContent = t >= duration ? "Replay" : "Play";
}

function whoCut() {
  pause();
  const f = data.failure;
  const points = data.track.map(([s, lat, lon, sog]) => [t0() + s * 1000, lat, lon, sog]);
  const results = rankSuspects({
    lines: cableLines(f.cable),
    failureTime: Date.parse(f.time),
    ships: [{ mmsi: null, name: data.vessel.name, type: data.vessel.type, points, risk: null }],
  });
  showSuspects(el("es-suspects"), results, {
    cable: f.cable, failureTime: Date.parse(f.time),
    note: "For 25 Dec 2024 we only have this vessel's track, so the list has one name. With the live Finnish AIS SeaCure ranks "
      + "every vessel that passed: try it by clicking any cable on the live map, or in the Bornholm example.",
  });
}

function panel() {
  const a = data.alarm;
  const f = data.failure;
  const ek = data.crossings.find((x) => x.cable === f.cable);
  const sd = data.slowdown;
  const later = data.crossings.filter((x) => x.s > f.s && x.s <= sd.end && x.cable !== f.cable);
  const clion = data.crossings.find((x) => x.cable === "C-Lion 1");
  const gap = data.gaps.find((x) => x.start <= ek.s && x.end >= ek.s);
  el("tab-eagle-s").innerHTML = `
    <h2>Eagle S case</h2>
    <p class="empty">25 December 2024, Gulf of Finland. At 12:26 Finnish time (10:26 UTC) the <strong>Estlink 2</strong> power cable
      failed; ${f.others}. Finland detained the tanker <strong>Eagle S</strong> (IMO ${data.vessel.imo}, ${data.vessel.flag}),
      <strong>suspected</strong> of dragging its anchor: police found a drag mark of about 100 km. Its real AIS track of that day,
      replayed with SeaCure's rules.</p>
    <div class="player">
      <div class="controls">
        <button id="es-play" class="primary">Play</button>
        <span id="es-clock" class="clock">${clock(0)}</span>
        <select id="es-speed" aria-label="Replay speed">
          <option value="600">×600</option><option value="1800" selected>×1800</option><option value="3600">×3600</option>
        </select>
      </div>
      <input id="es-slider" class="replay-slider" type="range" min="0" max="${duration}" step="30" value="0" aria-label="Time">
      <div class="counters">
        <div><span id="es-ship-speed" class="number">–</span> kn</div>
        <div><span id="es-crossings" class="number">0</span> cable crossings</div>
        <div><span id="es-alarms" class="number">0</span> alarms</div>
      </div>
    </div>
    <div id="es-failure" class="alarm failure" hidden>
      <strong>${clock(f.s)} · ${f.cable} fails</strong><br>
      The track has no position from ${clock(gap.start)} to ${clock(gap.end)} (dashed). In that gap the ship crossed ${f.cable}
      between ${clock(ek.s_early ?? ek.s)} (had it kept its speed) and ${clock(ek.s)} (at constant speed).
    </div>
    <div id="es-alarm" class="alarm" hidden>
      <strong>ALERT ${clock(a.s)} · EAGLE S</strong><br>
      Slowed from ${a.v_before} to ${a.v_after} kn, ${a.cable_dist_m} m from ${a.cable}, right after crossing ${f.cable}.
      <div class="sim-note">The alert comes ${Math.round((a.s - f.s) / 60)} minutes after the failure only because of the
        ${gap.minutes}-minute hole in this track. With the live Finnish AIS (a position every 30 seconds in our recorder)
        the slowdown would show as it happens.</div>
    </div>
    <ol class="acts">
      <li><strong>Morning:</strong> normal transit at about ${sd.v_cruise} kn, crossing ${data.crossings.filter((x) => x.s < gap.start).map((x) => x.cable).join(" and ")}
        with no alarm. An early slowdown near the Russian coast is far from any cable: no alarm either.</li>
      <li><strong>${clock(gap.start)}–${clock(gap.end)}:</strong> gap in the track. ${f.cable} fails at ${clock(f.s)}; in this gap the ship crosses it, between ${clock(ek.s_early ?? ek.s)} and ${clock(ek.s)}.</li>
      <li><strong>${clock(a.s)}:</strong> SeaCure alert. For the rest of the day the ship never gets back to ${sd.v_cruise} kn
        (about ${sd.v_median} kn when under way) and crosses ${later.length} more cables and pipelines${clion ? `, C-Lion 1 at ${clock(clion.s)}` : ""}:
        the signature of a dragged anchor.</li>
      <li><button id="es-who" class="show">Who could have cut ${f.cable}?</button><div id="es-suspects"></div></li>
    </ol>
    <p class="muted small">Today Eagle S is on these lists: ${data.vessel.lists_today}. The replay uses only what SeaCure could see that day.
      Facts: <a href="${data.sources[0]}" target="_blank" rel="noopener">Fingrid</a>,
      <a href="${data.sources[1]}" target="_blank" rel="noopener">Finnish police via ERR</a>. A suspicion of the investigators, not a court ruling.</p>`;

  el("es-play").addEventListener("click", () => (running ? pause() : play()));
  el("es-speed").addEventListener("change", (e) => { speed = Number(e.target.value); });
  el("es-slider").addEventListener("input", (e) => {
    t = Number(e.target.value);
    stoppedAtAlarm = t >= data.alarm.s;
    if (!map.hasLayer(layer)) layer.addTo(map);
    draw();
  });
  el("es-who").addEventListener("click", whoCut);
}

async function load() {
  const r = await fetch("data/eagle_s.json");
  if (!r.ok) throw new Error(`eagle_s.json: HTTP ${r.status}`);
  data = await r.json();
  duration = data.track.at(-1)[0];

  // The failed cable highlighted
  L.polyline(cableLines(data.failure.cable), { color: "#c0392b", weight: 5, opacity: 0.45, interactive: false }).addTo(layer);
  solid = L.polyline([], { color: "#1f4e79", weight: 3, opacity: 0.85, pane: "detections" }).addTo(layer);
  dashed = L.polyline([], { color: "#1f4e79", weight: 3, opacity: 0.6, dashArray: "4 7", pane: "detections" }).addTo(layer);
  const ek = data.crossings.find((x) => x.cable === data.failure.cable);
  failureMark = L.circleMarker([ek.lat, ek.lon], { pane: "detections", radius: 16, color: "#c0392b", weight: 3, fill: false, className: "pulse" })
    .bindTooltip(`<strong>${data.failure.cable} fails at ${clock(data.failure.s)}</strong> (Fingrid)`);
  alarmCircle = L.circleMarker([data.alarm.lat, data.alarm.lon], { pane: "detections", radius: 20, color: "#c0392b", weight: 3, fill: false, className: "pulse" })
    .bindTooltip(`<strong>SeaCure alert ${clock(data.alarm.s)}</strong>`);
  ship = L.marker([0, 0], { icon: icon(false), keyboard: false, pane: "detections", zIndexOffset: 1000 })
    .bindTooltip(`<strong>EAGLE S</strong><br>Tanker · IMO ${data.vessel.imo}`, { direction: "top", offset: [0, -10] })
    .addTo(layer);

  panel();
  layersControl.addOverlay(layer, "Eagle S case (25 Dec 2024)");
  draw();
}

// Called by app.js when the "Eagle S case" tab opens
export async function openEagleS() {
  if (!data) await load();
  hidden = hidden.length ? hidden : hideLayers(TODAYS_LAYERS);
  if (!map.hasLayer(layer)) layer.addTo(map);
  const [w, s, e, n] = data.area;
  map.fitBounds([[s, w], [n, e]]);
}

// Called by app.js when the tab is left: the replay stops, today's layers come back
export function closeEagleS() {
  if (!data) return;
  if (running) pause();
  map.removeLayer(layer);
  restoreLayers(hidden);
  hidden = [];
}
