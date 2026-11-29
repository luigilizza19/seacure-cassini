// Cables view, for cable operators: the list of cables, the chosen cable highlighted on the map, the live ships
// near it now and, if it fails, "Who could have cut it" (js/suspects.js). Clicking a ship isolates it on the map
// with its track (positions seen since the page was opened).

import { map } from "./map.js";
import * as ais from "./ais.js";
import { ships, shipInfo, isLive, isolateShip, showAllShips } from "./live.js";
import { riskOf, LEVEL_NAMES } from "./risk.js";
import { cableIndex, cableLines, cableName, focusCable, STYLES } from "./cables.js";
import { rankSuspects, showSuspects, distanceToCable, clearMark } from "./suspects.js";

const pageOpened = Date.now();
const NEAR_KM = 3; // "near the cable": the same 3 km of the slowdown rule

// AIS types that slow down or stop for work (as in the slowdown rule, notebook 02): sailing, pleasure craft,
// high-speed craft, pilot boats, search and rescue, tugs, port tenders, law enforcement, passenger ships
const WORK_STOPS = (t) => [36, 37, 50, 51, 52, 53, 55].includes(t) || (t >= 40 && t <= 49) || (t >= 60 && t <= 69);

let selected = null;     // { key: name or segment, name, type, operator, km, segments }
let filterText = "";
const el = (id) => document.getElementById(id);

function liveShips() {
  return [...ships].filter(([, s]) => s.marker).map(([mmsi, s]) => {
    const info = shipInfo(mmsi);
    const r = riskOf(mmsi);
    return {
      mmsi,
      name: ais.clean(info.name) || `MMSI ${mmsi}`,
      type: ais.shipType(info.shipType),
      length: ais.length(info),
      points: s.track.map(([lat, lon, ms, sog]) => [ms, lat, lon, sog]),
      risk: r ? { score: r.score, text: `SeaCure risk score ${r.score}/100 (${LEVEL_NAMES[r.level]})` } : null,
      // moored (status 5) or of a type that slows down for work: only the passage and its time count, not the stops
      passageOnly: s.pos.navStat === 5 || WORK_STOPS(info.shipType),
      pos: s.pos,
    };
  });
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
        <span class="swatch" style="background:${STYLES[c.type].colour}"></span>${c.name}<span class="km">${c.km.toLocaleString("en-GB")} km</span>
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

function renderDetail() {
  const box = el("cable-detail");
  if (!selected) { box.innerHTML = ""; return; }
  const s = STYLES[selected.type] ?? STYLES.telecom;
  const near = nearShips();
  box.innerHTML = `<div class="cable-card">
      <h3>${selected.name}</h3>
      <p class="muted small">${s.name}${selected.operator ? ` · ${selected.operator}` : ""}${selected.km ? ` · ${selected.km.toLocaleString("en-GB")} km` : ""}${
        selected.segments > 1 ? ` · ${selected.segments} segments in OpenStreetMap` : ""}</p>
      <p class="near"><strong>${near.length}</strong> live vessel${near.length === 1 ? "" : "s"} within ${NEAR_KM} km of the cable now${near.length ? ":" : "."}</p>
      ${near.length ? `<ul class="ranking">${near.slice(0, 8).map((v) => `
        <li data-mmsi="${v.mmsi}" tabindex="0">
          <span class="score ${riskOf(v.mmsi)?.level ?? "none"}">${riskOf(v.mmsi)?.score ?? 0}</span>
          <div class="ranking-text"><strong>${v.name}</strong><div class="muted">${[v.type, v.length ? `${v.length} m` : null, `${(v.d * 1000).toFixed(0)} m from the cable`].filter(Boolean).join(" · ")}</div></div>
        </li>`).join("")}</ul>${near.length > 8 ? `<p class="muted small">…and ${near.length - 8} more.</p>` : ""}` : ""}
      <div id="isolation-bar" class="isolation-bar" hidden></div>
      <div class="buttons">
        <button type="button" class="show" id="cut-now">Cable cut now? Who could have done it</button>
        <button type="button" class="show" id="cable-all">All cables</button>
      </div>
      <div id="cable-suspects"></div>
    </div>`;
  box.querySelectorAll("li[data-mmsi]").forEach((li) => {
    const go = () => isolate(Number(li.dataset.mmsi));
    li.addEventListener("click", go);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  });
  el("cut-now").addEventListener("click", whoCut);
  el("cable-all").addEventListener("click", () => selectCable(null));
}

function whoCut() {
  const failureTime = Date.now();
  const results = rankSuspects({ lines: cableLines(selected.key), failureTime, ships: liveShips() });
  const minutes = Math.round((failureTime - pageOpened) / 60_000);
  showSuspects(el("cable-suspects"), results, {
    cable: selected.name, failureTime,
    open: (mmsi) => (isLive(mmsi) ? isolate(mmsi) : false),
    note: `Live: tracks seen since this page was opened (${minutes} min ago) plus each vessel's last position. `
      + "Click a vessel to isolate it on the map with its track.",
  });
}

// Shows only one ship with its track; the bar in the panel brings all the ships back
function isolate(mmsi) {
  const info = isolateShip(mmsi);
  if (!info) return false;
  const bar = el("isolation-bar");
  if (bar) {
    bar.hidden = false;
    bar.innerHTML = `<span>Showing only <strong>${info.name}</strong> · track: ${info.positions} position${info.positions === 1 ? "" : "s"}${
      info.since ? ` since ${info.since}` : ""} (seen since this page was opened)</span>
      <button type="button" class="show" id="show-all">Show all vessels</button>`;
    el("show-all").addEventListener("click", () => {
      showAllShips();
      bar.hidden = true;
      const b = focusCable(selected.key);
      if (b) map.fitBounds(b, { padding: [30, 30] });
    });
    bar.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  return true;
}

// Selects a cable by name, or a single segment (an unnamed cable clicked on the map); null goes back to the list
export function selectCable(key) {
  showAllShips();
  clearMark();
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
}

// Called by app.js when the view opens and when it is left
export function openCablesView() {
  if (selected) {
    const b = focusCable(selected.key);
    renderDetail();
    if (b) map.fitBounds(b, { padding: [30, 30], maxZoom: 10 });
  }
}

export function closeCablesView() {
  showAllShips();
  clearMark();
  focusCable(null);
}

export function startCablesView() {
  el("cable-search").addEventListener("input", (e) => {
    filterText = e.target.value.trim();
    renderList();
  });
  document.addEventListener("cables-loaded", renderList);
  renderList();
}
