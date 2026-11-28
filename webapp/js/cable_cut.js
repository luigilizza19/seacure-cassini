// Live map: click on a cable → "Cable cut? Who could have cut it". Ranks the live ships that passed near the cable
// (js/suspects.js) with the positions seen since the page was opened and the score of the risk scale.

import { map } from "./map.js";
import * as ais from "./ais.js";
import { ships, shipInfo, isLive, openShip } from "./live.js";
import { riskOf, LEVEL_NAMES } from "./risk.js";
import { cableLines, cableName, STYLES } from "./cables.js";
import { rankSuspects, showSuspects } from "./suspects.js";

const pageOpened = Date.now();

// AIS types that slow down or stop for work (as in the slowdown rule, notebook 02): sailing, pleasure craft,
// high-speed craft, pilot boats, search and rescue, tugs, port tenders, law enforcement, passenger ships
const WORK_STOPS = (t) => [36, 37, 50, 51, 52, 53, 55].includes(t) || (t >= 40 && t <= 49) || (t >= 60 && t <= 69);

function liveShips() {
  return [...ships].map(([mmsi, s]) => {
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
    };
  });
}

function rank(container, segment, popup) {
  const p = segment.properties;
  const name = cableName(p);
  // a named cable is made of several segments: all are used; without a name, the clicked segment
  const lines = p.name ? cableLines(p.name) : cableLines(segment);
  const failureTime = Date.now();
  const results = rankSuspects({ lines, failureTime, ships: liveShips() });
  const minutes = Math.round((failureTime - pageOpened) / 60_000);
  showSuspects(container, results, {
    cable: name, failureTime,
    // ship on the live map: its card opens; otherwise the mark at the point closest to the cable
    open: (mmsi) => (isLive(mmsi) ? (openShip(mmsi), true) : false),
    note: `Live: tracks seen since this page was opened (${minutes} min ago) plus each vessel's last position. Click a vessel to find it.`,
  });
  // The popup has grown: recompute it and the map pans so that everything is visible
  popup.update();
}

export function startCableCut() {
  document.addEventListener("cable-clicked", ({ detail: { segment, latlng } }) => {
    const p = segment.properties;
    const box = document.createElement("div");
    box.className = "ship-card";
    box.innerHTML = `<h3>${cableName(p)}</h3>
      <p class="small muted">${(STYLES[p.type] ?? STYLES.telecom).name}${p.km ? ` · ${p.km} km` : ""}</p>
      <button type="button" class="show">Cable cut now? Who could have done it</button>
      <div class="cut-result"></div>`;
    const popup = L.popup({ maxWidth: 360, maxHeight: 380, className: "cut-popup" }).setLatLng(latlng).setContent(box);
    box.querySelector("button").addEventListener("click", (e) => {
      // The button is hidden, not removed: if it left the document during the click, Leaflet would no longer
      // understand that the click comes from the popup, would treat it as a click on the map and close the popup
      L.DomEvent.stopPropagation(e);
      e.currentTarget.hidden = true;
      rank(box.querySelector(".cut-result"), segment, popup);
    });
    popup.openOn(map);
  });
}
