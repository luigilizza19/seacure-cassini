// Cables view, for cable operators: the list of cables, the chosen cable highlighted on the map, the live ships
// near it now, "Who could have cut it" (js/suspects.js) now or at a chosen recorded time, a watch on the cable
// (ships entering and leaving its 3 km band), and one ship isolated with its track and its evidence file.

import { map, showOnly, LAYERS } from "./map.js";
import * as ais from "./ais.js";
import { ships, shipInfo, isLive, isolateShip, showAllShips } from "./live.js";
import { riskOf, LEVEL_NAMES } from "./risk.js";
import { vesselHistory } from "./history.js";
import { cableIndex, cableLines, cableName, focusCable, STYLES } from "./cables.js";
import { rankSuspects, showSuspects, distanceToCable, clearMark, markSuspect } from "./suspects.js";
import { loadTracks, recordedWindows, trackedShips, pointsBetween } from "./tracks.js";

const pageOpened = Date.now();
const NEAR_KM = 3; // "near the cable": the same 3 km of the slowdown rule
const HOUR = 3_600_000;

// AIS types that slow down or stop for work (as in the slowdown rule, notebook 02): sailing, pleasure craft,
// high-speed craft, pilot boats, search and rescue, tugs, port tenders, law enforcement, passenger ships
const WORK_STOPS = (t) => [36, 37, 50, 51, 52, 53, 55].includes(t) || (t >= 40 && t <= 49) || (t >= 60 && t <= 69);

let selected = null;     // { key: name or segment, name, type, operator, km, segments }
let filterText = "";
let mode = "live";       // "live": failure now; "recorded": failure at a chosen recorded time
let recordedTime = null; // ms
let lastRanking = null;  // { results, failureTime }
const recordedLayer = L.layerGroup().addTo(map);
const el = (id) => document.getElementById(id);
const utc = (ms) => new Date(ms).toISOString().slice(11, 16) + " UTC";
const dayUtc = (ms) => new Date(ms).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function riskFor(mmsi) {
  const r = riskOf(mmsi);
  return r ? { score: r.score, text: `SeaCure risk score ${r.score}/100 (${LEVEL_NAMES[r.level]})` } : null;
}

function liveShips() {
  return [...ships].filter(([, s]) => s.marker).map(([mmsi, s]) => {
    const info = shipInfo(mmsi);
    return {
      mmsi,
      name: ais.clean(info.name) || `MMSI ${mmsi}`,
      type: ais.shipType(info.shipType),
      length: ais.length(info),
      points: s.track.map(([lat, lon, ms, sog]) => [ms, lat, lon, sog]),
      risk: riskFor(mmsi),
      // moored (status 5) or of a type that slows down for work: only the passage and its time count, not the stops
      passageOnly: s.pos.navStat === 5 || WORK_STOPS(info.shipType),
      pos: s.pos,
    };
  });
}

// Ships of the recordings with positions from 7 hours before to 1 hour after the failure
function recordedShips(failureTime) {
  return trackedShips().map((mmsi) => {
    const points = pointsBetween(mmsi, failureTime - 7 * HOUR, failureTime + HOUR);
    if (!points.length) return null;
    const h = vesselHistory?.vessels[String(mmsi)] ?? {};
    const type = h.type ?? shipInfo(mmsi).shipType;
    return { mmsi, name: h.name || ais.clean(shipInfo(mmsi).name) || `MMSI ${mmsi}`, type: ais.shipType(type),
      length: h.length ?? null, points, risk: riskFor(mmsi), passageOnly: WORK_STOPS(type) };
  }).filter(Boolean);
}

// ---------- the list ----------

function renderList() {
  const box = el("cable-list");
  if (!box) return;
  const text = filterText.toLowerCase();
  const all = cableIndex().filter((c) => !text || c.name.toLowerCase().includes(text) || (c.operator ?? "").toLowerCase().includes(text));
  const groups = [["telecom", "Telecom cables"], ["power", "Power cables"], ["pipeline", "Pipelines"]];
  box.innerHTML = groups.map(([type, title]) => {
    const items = all.filter((c) => c.type === type);
    if (!items.length) return "";
    return `<div class="cable-group"><h4>${title}</h4><ul class="cable-list">${items.map((c) => `
      <li data-name="${c.name.replace(/"/g, "&quot;")}" tabindex="0" class="${selected?.key === c.name ? "selected" : ""}">
        <span class="swatch" style="background:${STYLES[c.type].colour}"></span>${c.name}${watched.has(c.name) ? ' <span class="watch-tag">watched</span>' : ""}
        <span class="km">${c.km.toLocaleString("en-GB")} km</span>
      </li>`).join("")}</ul></div>`;
  }).join("") || `<p class="empty">No cable matches “${filterText}”.</p>`;
  box.querySelectorAll("li[data-name]").forEach((li) => {
    const go = () => selectCable(li.dataset.name);
    li.addEventListener("click", go);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  });
}

// ---------- the chosen cable ----------

function nearShips() {
  const lines = cableLines(selected.key);
  return liveShips()
    .map((v) => ({ ...v, d: distanceToCable(lines, v.pos.lat, v.pos.lon) }))
    .filter((v) => v.d <= NEAR_KM)
    .sort((a, b) => (b.risk?.score ?? 0) - (a.risk?.score ?? 0) || a.d - b.d);
}

function timeControls() {
  const windows = recordedWindows();
  return `<div class="time-mode" role="group" aria-label="Failure time">
      <span>Failure time:</span>
      <button type="button" data-mode="live" aria-pressed="${mode === "live"}">Now (live)</button>
      <button type="button" data-mode="recorded" aria-pressed="${mode === "recorded"}">Recorded time</button>
    </div>
    <div id="recorded-time" class="recorded-time" ${mode === "recorded" ? "" : "hidden"}>
      ${windows.length ? `<select id="rec-window" aria-label="Recording window">${windows.map((w, i) => `<option value="${i}">${dayUtc(Date.parse(w.start))} ${utc(Date.parse(w.start))}–${utc(Date.parse(w.end))} · ${w.vessels} vessels</option>`).join("")}</select>
      <div class="rec-row"><input id="rec-slider" type="range" step="120000" aria-label="Failure time"><span id="rec-label" class="clock"></span></div>
      <p class="muted small">Tracks recorded around the Sentinel-1 passes, one position every 2 minutes. The ranking looks at the 6 hours before the failure.</p>`
      : `<p class="muted small">Loading the recorded tracks…</p>`}
    </div>`;
}

function renderDetail() {
  const box = el("cable-detail");
  if (!selected) { box.innerHTML = ""; return; }
  const s = STYLES[selected.type] ?? STYLES.telecom;
  const near = nearShips();
  const named = typeof selected.key === "string";
  box.innerHTML = `<div class="cable-card">
      <h3>${selected.name}</h3>
      <p class="muted small">${s.name}${selected.operator ? ` · ${selected.operator}` : ""}${selected.km ? ` · ${selected.km.toLocaleString("en-GB")} km` : ""}${
        selected.segments > 1 ? ` · ${selected.segments} segments in OpenStreetMap` : ""}</p>
      ${named ? `<div id="watch-box">${watchHtml(selected.key)}</div>` : ""}
      <p class="near"><strong>${near.length}</strong> live vessel${near.length === 1 ? "" : "s"} within ${NEAR_KM} km of the cable now${near.length ? ":" : "."}</p>
      ${near.length ? `<ul class="ranking">${near.slice(0, 6).map((v) => `
        <li data-mmsi="${v.mmsi}" tabindex="0">
          <span class="score ${riskOf(v.mmsi)?.level ?? "none"}">${riskOf(v.mmsi)?.score ?? 0}</span>
          <div class="ranking-text"><strong>${v.name}</strong><div class="muted">${[v.type, v.length ? `${v.length} m` : null, `${(v.d * 1000).toFixed(0)} m from the cable`].filter(Boolean).join(" · ")}</div></div>
        </li>`).join("")}</ul>${near.length > 6 ? `<p class="muted small">…and ${near.length - 6} more.</p>` : ""}` : ""}
      <div id="isolation-bar" class="isolation-bar" hidden></div>
      ${timeControls()}
      <div class="buttons">
        <button type="button" class="show primary" id="cut-now">${mode === "live" ? "Cable cut now? Who could have done it" : "Who could have cut it at this time?"}</button>
        <button type="button" class="show" id="cable-all">All cables</button>
      </div>
      <div id="cable-suspects"></div>
    </div>`;
  box.querySelectorAll(".ranking li[data-mmsi]").forEach((li) => {
    const go = () => isolate(Number(li.dataset.mmsi));
    li.addEventListener("click", go);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  });
  box.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  wireRecordedControls();
  el("watch-toggle")?.addEventListener("click", () => toggleWatch(selected.key));
  el("cut-now").addEventListener("click", whoCut);
  el("cable-all").addEventListener("click", () => selectCable(null));
}

function wireRecordedControls() {
  const select = el("rec-window");
  const slider = el("rec-slider");
  if (!select || !slider) return;
  const windows = recordedWindows();
  const setWindow = (i, keepTime = false) => {
    const w = windows[i];
    const a = Date.parse(w.start);
    const b = Date.parse(w.end);
    slider.min = String(a);
    slider.max = String(b);
    if (!keepTime || recordedTime == null || recordedTime < a || recordedTime > b) recordedTime = b;
    slider.value = String(recordedTime);
    el("rec-label").textContent = `${dayUtc(recordedTime)} ${utc(recordedTime)}`;
  };
  const current = windows.findIndex((w) => recordedTime != null && recordedTime >= Date.parse(w.start) && recordedTime <= Date.parse(w.end));
  select.value = String(current >= 0 ? current : windows.length - 1);
  setWindow(Number(select.value), true);
  select.addEventListener("change", () => setWindow(Number(select.value)));
  slider.addEventListener("input", () => {
    recordedTime = Number(slider.value);
    el("rec-label").textContent = `${dayUtc(recordedTime)} ${utc(recordedTime)}`;
  });
}

async function setMode(m) {
  mode = m;
  recordedLayer.clearLayers();
  lastRanking = null;
  showAllShips();
  clearMark();
  if (m === "recorded") {
    showOnly([LAYERS.cables]); // the past: today's live ships would only confuse the picture
    renderDetail();
    await loadTracks();
  } else {
    showOnly([LAYERS.live, LAYERS.cables]);
  }
  renderDetail();
}

// ---------- who could have cut it ----------

const TRACK_COLOURS = ["#c0392b", "#d35400", "#b7950b", "#1e8449", "#2874a6", "#7d3c98", "#5d6d7e", "#a04000"];

function whoCut() {
  recordedLayer.clearLayers();
  const failureTime = mode === "live" ? Date.now() : recordedTime;
  if (failureTime == null) return;
  const candidates = mode === "live" ? liveShips() : recordedShips(failureTime);
  const results = rankSuspects({ lines: cableLines(selected.key), failureTime, ships: candidates });
  lastRanking = { results, failureTime };
  if (mode === "recorded") {
    // The tracks of the first ships of the ranking, 6 hours before to 30 minutes after the failure
    results.slice(0, 8).forEach((x, k) => {
      const pts = x.ship.points.filter((p) => p[0] >= failureTime - 6 * HOUR && p[0] <= failureTime + 30 * 60_000);
      L.polyline(pts.map((p) => [p[1], p[2]]), { pane: "detections", color: TRACK_COLOURS[k], weight: 2.5, opacity: 0.75 })
        .bindTooltip(`${k + 1}. ${x.ship.name}`, { sticky: true }).addTo(recordedLayer);
    });
    // The map frames where the first ships passed closest to the cable
    const near = results.slice(0, 8).map((x) => x.point);
    if (near.length) map.fitBounds(L.latLngBounds(near).pad(0.6), { maxZoom: 10 });
  }
  const minutes = Math.round((Date.now() - pageOpened) / 60_000);
  showSuspects(el("cable-suspects"), results, {
    cable: selected.name, failureTime,
    open: (mmsi) => (mode === "recorded" ? isolateRecorded(mmsi) : isLive(mmsi) ? isolate(mmsi) : false),
    note: mode === "live"
      ? `Live: tracks seen since this page was opened (${minutes} min ago) plus each vessel's last position. Click a vessel to isolate it with its track.`
      : "Recorded tracks, one position every 2 minutes. Coloured lines: the first ships of the ranking. Click a vessel to follow its track.",
  });
  document.dispatchEvent(new CustomEvent("view-state"));
}

function isolationBar(name, details, mmsi) {
  const bar = el("isolation-bar");
  if (!bar) return;
  bar.hidden = false;
  const failure = lastRanking?.failureTime;
  bar.innerHTML = `<span>Showing only <strong>${name}</strong> · ${details}</span>
    <button type="button" class="show" data-evidence="${mmsi}" ${typeof selected?.key === "string" ? `data-cable="${selected.key.replace(/"/g, "&quot;")}"` : ""} ${
      failure && mode === "recorded" ? `data-failure="${failure}"` : ""}>Evidence file</button>
    <button type="button" class="show" id="show-all">Show all vessels</button>`;
  el("show-all").addEventListener("click", () => {
    showAllShips();
    clearMark();
    if (lastRanking && mode === "recorded") whoCut();
    bar.hidden = true;
    const b = focusCable(selected.key);
    if (b) map.fitBounds(b, { padding: [30, 30] });
  });
  bar.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// Live: shows only one ship with its track; the bar in the panel brings all the ships back
function isolate(mmsi) {
  const info = isolateShip(mmsi);
  if (!info) return false;
  isolationBar(info.name, `track: ${info.positions} position${info.positions === 1 ? "" : "s"}${info.since ? ` since ${info.since}` : ""} (seen since this page was opened)`, mmsi);
  return true;
}

// Recorded: only that ship's recorded track (6 hours before to 1 hour after the failure) and where it passed closest
function isolateRecorded(mmsi) {
  const x = lastRanking?.results.find((r) => r.ship.mmsi === mmsi);
  if (!x) return false;
  recordedLayer.clearLayers();
  const t = lastRanking.failureTime;
  const pts = x.ship.points.filter((p) => p[0] >= t - 6 * HOUR && p[0] <= t + HOUR);
  const line = L.polyline(pts.map((p) => [p[1], p[2]]), { pane: "detections", color: "#c0392b", weight: 3.5, opacity: 0.9 }).addTo(recordedLayer);
  pts.forEach((p) => L.circleMarker([p[1], p[2]], { pane: "detections", radius: 2.5, color: "#c0392b", weight: 1, fillOpacity: 1 })
    .bindTooltip(`${x.ship.name}<br>${dayUtc(p[0])} ${utc(p[0])} · ${p[3] ?? "n/a"} kn`).addTo(recordedLayer));
  markSuspect(x, selected.name);
  map.fitBounds(line.getBounds().pad(0.15), { maxZoom: 11 });
  isolationBar(x.ship.name, `recorded track: ${pts.length} positions, ${utc(pts[0][0])}–${utc(pts.at(-1)[0])} (${dayUtc(t)})`, mmsi);
  return true;
}

// ---------- watch a cable ----------
// Ships entering and leaving the 3 km band of the watched cables, at every round of live positions. The list of
// watched cables is kept in the browser (localStorage), so it survives a reload.

const watched = new Set(JSON.parse(localStorage.getItem("seacure-watched") ?? "[]"));
const watchState = new Map(); // cable -> { since, inside: Map(mmsi -> entered ms), log: [{ ms, kind, name, minutes }] }

function watchHtml(name) {
  if (!watched.has(name)) {
    return `<button type="button" class="show" id="watch-toggle">Watch this cable</button>
      <span class="muted small">See every ship entering and leaving its ${NEAR_KM} km band.</span>`;
  }
  const st = watchState.get(name);
  const log = st?.log ?? [];
  return `<div class="watch-box"><strong>Watching</strong>${st ? ` since ${new Date(st.since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""} ·
      ${st ? st.inside.size : "…"} vessel${st?.inside.size === 1 ? "" : "s"} inside the ${NEAR_KM} km band now
      <button type="button" class="show" id="watch-toggle">Stop watching</button>
      ${log.length ? `<ul class="watch-log">${log.slice(0, 8).map((e) => `<li><span class="clock">${new Date(e.ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        <strong>${e.name}</strong> ${e.kind === "in" ? "entered the band" : `left the band after ${e.minutes} min`}</li>`).join("")}</ul>`
        : `<p class="muted small">No ship has entered or left the band since the watch started.</p>`}</div>`;
}

function toggleWatch(name) {
  if (watched.has(name)) { watched.delete(name); watchState.delete(name); } else watched.add(name);
  localStorage.setItem("seacure-watched", JSON.stringify([...watched]));
  updateWatch();
  renderDetail();
  renderList();
}

function updateWatch() {
  const now = liveShips();
  let total = 0;
  for (const name of watched) {
    const lines = cableLines(name);
    if (!lines.length) continue;
    const inside = new Map();
    for (const v of now) if (distanceToCable(lines, v.pos.lat, v.pos.lon) <= NEAR_KM) inside.set(v.mmsi, v.name);
    let st = watchState.get(name);
    if (!st) {
      st = { since: Date.now(), inside: new Map([...inside.keys()].map((m) => [m, Date.now()])), log: [] };
      watchState.set(name, st);
    } else {
      for (const [m, shipName] of inside) {
        if (!st.inside.has(m)) { st.inside.set(m, Date.now()); st.log.unshift({ ms: Date.now(), kind: "in", name: shipName }); }
      }
      for (const [m, since] of st.inside) {
        if (!inside.has(m)) {
          const v = vesselHistory?.vessels[String(m)]?.name || ais.clean(shipInfo(m).name) || `MMSI ${m}`;
          st.log.unshift({ ms: Date.now(), kind: "out", name: v, minutes: Math.max(1, Math.round((Date.now() - since) / 60_000)) });
          st.inside.delete(m);
        }
      }
      st.log = st.log.slice(0, 50);
    }
    total += st.inside.size;
  }
  // The number of ships inside the watched bands, next to the name of the Cables view
  const tab = document.querySelector('[data-view="cables"]');
  if (tab) tab.dataset.badge = watched.size ? String(total) : "";
  const box = el("watch-box");
  if (box && typeof selected?.key === "string") {
    box.innerHTML = watchHtml(selected.key);
    el("watch-toggle")?.addEventListener("click", () => toggleWatch(selected.key));
  }
}

// ---------- selection, opening and closing ----------

// Selects a cable by name, or a single segment (an unnamed cable clicked on the map); null goes back to the list
export function selectCable(key) {
  showAllShips();
  clearMark();
  recordedLayer.clearLayers();
  lastRanking = null;
  if (key == null) {
    selected = null;
    focusCable(null);
  } else if (typeof key === "string") {
    const c = cableIndex().find((x) => x.name === key);
    selected = { key, name: key, type: c?.type, operator: c?.operator, km: c?.km, segments: c?.segments ?? 1 };
  } else {
    const p = key.properties;
    selected = { key, name: cableName(p), type: p.type, operator: p.operator, km: p.km, segments: 1 };
  }
  if (selected) {
    const b = focusCable(selected.key);
    if (b) map.fitBounds(b, { padding: [30, 30], maxZoom: 10 });
  }
  renderDetail();
  renderList();
  el("view-cables")?.scrollTo({ top: 0, behavior: "smooth" });
  document.dispatchEvent(new CustomEvent("view-state"));
}

export const selectedCableName = () => (typeof selected?.key === "string" ? selected.key : null);

// Called by app.js when the view opens and when it is left
export function openCablesView() {
  if (mode === "recorded") showOnly([LAYERS.cables]);
  if (selected) {
    const b = focusCable(selected.key);
    renderDetail();
    if (b) map.fitBounds(b, { padding: [30, 30], maxZoom: 10 });
  }
}

export function closeCablesView() {
  showAllShips();
  clearMark();
  recordedLayer.clearLayers();
  focusCable(null);
}

export function startCablesView() {
  el("cable-search").addEventListener("input", (e) => {
    filterText = e.target.value.trim();
    renderList();
  });
  document.addEventListener("cables-loaded", () => { renderList(); updateWatch(); });
  document.addEventListener("live-updated", updateWatch);
  loadTracks().then(() => { if (mode === "recorded") renderDetail(); }).catch((e) => console.error("Tracks:", e));
  renderList();
}
