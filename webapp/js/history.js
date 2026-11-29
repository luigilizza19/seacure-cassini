// Vessel history from the AIS recordings (prepared by pipeline/02_vessel_history.ipynb):
// spoofing episodes, periods without AIS (dark ship), slowdowns over a cable and fishing over a cable,
// each with its status (closed if the ship later went back to normal, otherwise open).

import { map, layersControl, legendItem, LAYERS } from "./map.js";
import * as ais from "./ais.js";
// risk.js imports this module in turn: that is fine, because riskSection is only used on click, once modules are loaded
import { riskSection } from "./risk.js";

export let vesselHistory = null; // { generated, windows, rules, data_end, vessels: { mmsi: record } }

// Event markers sit below the live ships but above the cables
map.createPane("events").style.zIndex = 590;

const SYMBOLS = {
  spoofing: `<svg viewBox="0 0 14 14" width="14" height="14"><path d="M2 2 L12 12 M12 2 L2 12" stroke="#c0392b" stroke-width="3" stroke-linecap="round"/></svg>`,
  dark: `<svg viewBox="0 0 14 14" width="14" height="14"><circle cx="7" cy="7" r="5" fill="#fff" stroke="#17202a" stroke-width="2.5"/><path d="M3.5 10.5 L10.5 3.5" stroke="#17202a" stroke-width="2"/></svg>`,
  slowdown: `<svg viewBox="0 0 14 14" width="14" height="14"><path d="M7 1 L13 7 L7 13 L1 7 Z" fill="#e67e22" stroke="#fff" stroke-width="1.2"/></svg>`,
  fishing: `<svg viewBox="0 0 14 14" width="14" height="14"><rect x="2" y="2" width="10" height="10" rx="2" fill="#148f77" stroke="#fff" stroke-width="1.2"/></svg>`,
};

function symbol(kind) {
  return L.divIcon({ className: "event", html: SYMBOLS[kind], iconSize: [14, 14] });
}

export function when(iso) {
  return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function shipName(mmsi, record) {
  return record?.name || `MMSI ${mmsi}`;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// Status of the event: closed (the ship went back to normal) or open (we do not know how it ended)
function status(e) {
  return e.closed ? ` <span class="event-status closed">closed ${when(e.closed_at)}</span>`
    : ` <span class="event-status open">open</span>`;
}

// One descriptive line per event
function describeSpoofing(e) {
  const reasons = [e.impossible_speed && `speed up to ${Math.round(e.v_max)} kn`, e.jump && "position jumps",
    e.on_land && "reported on land"].filter(Boolean).join(", ");
  return `${when(e.start)}: ${plural(e.positions, "false position")}${e.km ? `, up to ${Math.round(e.km)} km away` : ""} (${reasons})`;
}

function describeDark(e) {
  return `${when(e.start)}: AIS silent for ${e.minutes} min while sailing at ${e.v_before} kn; reappeared ${e.km} km away`;
}

function describeSlowdown(e) {
  return `${when(e.time)}: from ${e.v_before} to ${e.v_after} kn, ${e.cable_dist_m} m from ${e.cable}`;
}

function describeFishing(e) {
  return `${when(e.start)}: fishing for ${e.minutes} min within ${e.cable_dist_m} m of ${e.cable}`;
}

// "History" section of a ship's card (also used by live ships)
export function historySection(mmsi) {
  if (!vesselHistory) return "";
  const s = vesselHistory.vessels[String(mmsi)];
  if (!s || !s.minutes_observed) {
    return `<div class="history"><h4>Recorded history</h4><p class="muted">Not seen in our recordings.</p></div>`;
  }
  const observed = s.minutes_observed >= 90 ? `${(s.minutes_observed / 60).toFixed(1)} h` : `${s.minutes_observed} min`;
  const blocks = [
    ["spoofing", "Spoofing (false positions)", describeSpoofing],
    ["dark", "Dark periods (AIS off)", describeDark],
    ["slowdowns", "Slowdowns over cables", describeSlowdown],
    ["fishing", "Fishing over cables (operational risk)", describeFishing],
  ]
    .filter(([key]) => s[key]?.length)
    .map(([key, title, describe]) => `<div class="group ${key}"><strong>${title}: ${s[key].length}</strong>
      <ul>${s[key].slice(0, 4).map((e) => `<li>${describe(e)}${status(e)}</li>`).join("")}${s[key].length > 4 ? `<li>…and ${s[key].length - 4} more</li>` : ""}</ul></div>`)
    .join("");
  return `<div class="history"><h4>Recorded history</h4>
    <p class="muted">Observed for ${observed} in our recordings.</p>
    ${blocks || `<p class="none-found">No anomalies recorded.</p>`}</div>`;
}

function eventCard(mmsi) {
  const s = vesselHistory.vessels[String(mmsi)];
  const details = [s.type && ais.shipType(s.type), s.length && `${s.length} m`, s.imo && `IMO ${s.imo}`]
    .filter(Boolean).join(" · ");
  return `<div class="ship-card"><h3>${shipName(mmsi, s)}</h3><p class="muted">MMSI ${mmsi}${details ? ` · ${details}` : ""}</p>${riskSection(mmsi)}${historySection(mmsi)}</div>`;
}

function drawEvents() {
  const layer = L.layerGroup();
  const count = { spoofing: 0, dark: 0, slowdown: 0, fishing: 0 };
  for (const [mmsi, s] of Object.entries(vesselHistory.vessels)) {
    const name = shipName(mmsi, s);
    const add = (latlng, kind, text) => {
      L.marker(latlng, { icon: symbol(kind), pane: "events", keyboard: false })
        .bindTooltip(`<strong>${name}</strong><br>${text}`, { direction: "top", offset: [0, -6] })
        .bindPopup(() => eventCard(mmsi), { maxWidth: 320 })
        .addTo(layer);
      count[kind]++;
    };
    for (const e of s.spoofing ?? []) {
      if (e.km > 1) {
        L.polyline([[e.lat_true, e.lon_true], [e.lat_false, e.lon_false]],
          { color: "#c0392b", weight: 1, opacity: 0.35, dashArray: "4 4", pane: "events", interactive: false }).addTo(layer);
      }
      add([e.lat_false, e.lon_false], "spoofing", describeSpoofing(e));
    }
    for (const e of s.dark ?? []) {
      L.polyline([[e.lat_start, e.lon_start], [e.lat_end, e.lon_end]],
        { color: "#17202a", weight: 1.5, opacity: 0.6, dashArray: "2 4", pane: "events", interactive: false }).addTo(layer);
      add([e.lat_start, e.lon_start], "dark", describeDark(e));
    }
    for (const e of s.slowdowns ?? []) {
      add([e.lat, e.lon], "slowdown", describeSlowdown(e));
    }
    for (const e of s.fishing ?? []) {
      add([e.lat, e.lon], "fishing", describeFishing(e));
    }
  }
  return { layer, count };
}

function summary(count) {
  const w = vesselHistory.windows;
  const hours = w.reduce((total, x) => total + x.minutes, 0) / 60;
  const ships = (key) => Object.values(vesselHistory.vessels).filter((s) => s[key]?.length).length;
  const days = `${when(w[0].start).split(",")[0]} – ${when(w[w.length - 1].end).split(",")[0]}`;
  document.getElementById("history-summary").innerHTML = `
    <h3>Recorded history</h3>
    <p class="muted">${hours.toFixed(1)} h of Finnish AIS recorded in ${w.length} windows (${days}).</p>
    <ul class="counts">
      <li><span class="symbol">${SYMBOLS.spoofing}</span> ${plural(count.spoofing, "spoofing episode")} (${plural(ships("spoofing"), "vessel")})</li>
      <li><span class="symbol">${SYMBOLS.dark}</span> ${plural(count.dark, "dark period")} (${plural(ships("dark"), "vessel")})</li>
      <li><span class="symbol">${SYMBOLS.slowdown}</span> ${plural(count.slowdown, "slowdown")} over cables (${plural(ships("slowdowns"), "vessel")})</li>
      <li><span class="symbol">${SYMBOLS.fishing}</span> ${plural(count.fishing, "fishing event")} over cables (${plural(ships("fishing"), "vessel")})</li>
    </ul>`;
}

export async function loadHistory() {
  const r = await fetch("data/vessel_history.json");
  if (!r.ok) throw new Error(`vessel_history.json: HTTP ${r.status}`);
  vesselHistory = await r.json();
  const { layer, count } = drawEvents();
  layer.addTo(map);
  layersControl.addOverlay(layer, LAYERS.events);
  legendItem(`<div><span class="symbol">${SYMBOLS.spoofing}</span> Spoofing: false position</div>
    <div><span class="symbol">${SYMBOLS.dark}</span> Dark: AIS switched off</div>
    <div><span class="symbol">${SYMBOLS.slowdown}</span> Slowdown over a cable</div>
    <div><span class="symbol">${SYMBOLS.fishing}</span> Fishing over a cable</div>`);
  summary(count);
  document.dispatchEvent(new CustomEvent("history-loaded"));
}
