// "GNSS receiver" layer: for each live ship, the position receiver it declares in its AIS
// (GPS only, GPS + GLONASS, Galileo...). It is the only Galileo-related data AIS carries.
// It shows how many ships could not notice spoofing: only a Galileo receiver can check the authentication
// of the Galileo signal (OSNMA). The layer starts off and is switched on from the layers panel.

import { map, layersControl, legendItem } from "./map.js";
import * as ais from "./ais.js";
import { ships, shipInfo } from "./live.js";

const GROUPS = {
  galileo: { colour: "#1e8449", name: "Galileo", radius: 12, weight: 3.5 },
  "gps-glonass": { colour: "#2e86c1", name: "GPS + GLONASS" },
  gps: { colour: "#566573", name: "GPS only" },
  internal: { colour: "#aab7b8", name: "Internal GNSS (systems not stated)" },
  undeclared: { colour: "#d5dbdb", name: "Not declared" },
};

// The rings sit just below the ship arrows, on canvas (hundreds of ships)
map.createPane("receivers").style.zIndex = 580;
const renderer = L.canvas({ pane: "receivers" });
const layer = L.layerGroup();
const counts = {};

function redraw() {
  Object.keys(GROUPS).forEach((g) => { counts[g] = 0; });
  const visible = map.hasLayer(layer);
  if (visible) layer.clearLayers();
  for (const [mmsi, s] of ships) {
    if (!s.marker) continue; // only the ships shown on the live map
    const group = ais.receiverGroup(shipInfo(mmsi).posType);
    counts[group]++;
    if (!visible) continue;
    const g = GROUPS[group];
    L.circleMarker(s.marker.getLatLng(), {
      renderer, pane: "receivers", radius: g.radius ?? 8, color: g.colour, weight: g.weight ?? 2,
      fill: false, interactive: false,
    }).addTo(layer);
  }
  for (const [group, n] of Object.entries(counts)) {
    const el = document.getElementById(`receiver-count-${group}`);
    if (el) el.textContent = String(n);
  }
}

export function startReceivers() {
  layersControl.addOverlay(layer, "GNSS receiver declared in AIS");
  legendItem(`<div class="subtitle">GNSS receiver declared in AIS (layer)</div>
    ${Object.entries(GROUPS).map(([key, g]) => `<div><svg width="18" height="14"><circle cx="9" cy="7" r="5" fill="none" stroke="${g.colour}" stroke-width="${key === "galileo" ? 3 : 2}"/></svg>
      ${g.name}: <strong id="receiver-count-${key}">0</strong></div>`).join("")}
    <div class="note">Only a Galileo receiver can check Galileo OSNMA signal authentication.</div>`);
  document.addEventListener("live-updated", redraw);
  map.on("overlayadd", (e) => { if (e.layer === layer) redraw(); });
}
