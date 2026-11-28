// Livello "GNSS receiver": per ogni nave live, il ricevitore di posizione che dichiara nell'AIS
// (solo GPS, GPS + GLONASS, Galileo...). È l'unico dato su Galileo che l'AIS porta.
// Serve a mostrare quante navi non potrebbero accorgersi di uno spoofing: solo un ricevitore Galileo può
// controllare l'autenticazione del segnale Galileo (OSNMA). Il livello parte spento e si accende dal pannello.

import { mappa, pannelloLivelli, voceLegenda } from "./mappa.js";
import * as ais from "./ais.js";
import { navi, infoNave } from "./live.js";

const GRUPPI = {
  galileo: { colore: "#1e8449", nome: "Galileo", raggio: 12, spessore: 3.5 },
  "gps-glonass": { colore: "#2e86c1", nome: "GPS + GLONASS" },
  gps: { colore: "#566573", nome: "GPS only" },
  interno: { colore: "#aab7b8", nome: "Internal GNSS (systems not stated)" },
  nd: { colore: "#d5dbdb", nome: "Not declared" },
};

// Gli anelli stanno appena sotto le frecce delle navi, su canvas (centinaia di navi)
mappa.createPane("ricevitori").style.zIndex = 580;
const disegno = L.canvas({ pane: "ricevitori" });
const livello = L.layerGroup();
const conteggi = {};

function ridisegna() {
  Object.keys(GRUPPI).forEach((g) => { conteggi[g] = 0; });
  const visibile = mappa.hasLayer(livello);
  if (visibile) livello.clearLayers();
  for (const [mmsi, n] of navi) {
    if (!n.marker) continue; // solo le navi mostrate sulla mappa live
    const gruppo = ais.gruppoRicevitore(infoNave(mmsi).posType);
    conteggi[gruppo]++;
    if (!visibile) continue;
    const g = GRUPPI[gruppo];
    L.circleMarker(n.marker.getLatLng(), {
      renderer: disegno, pane: "ricevitori", radius: g.raggio ?? 8, color: g.colore, weight: g.spessore ?? 2,
      fill: false, interactive: false,
    }).addTo(livello);
  }
  for (const [gruppo, n] of Object.entries(conteggi)) {
    const el = document.getElementById(`conta-ricevitore-${gruppo}`);
    if (el) el.textContent = String(n);
  }
}

export function avviaRicevitori() {
  pannelloLivelli.addOverlay(livello, "GNSS receiver declared in AIS");
  voceLegenda(`<div class="titoletto">GNSS receiver declared in AIS (layer)</div>
    ${Object.entries(GRUPPI).map(([chiave, g]) => `<div><svg width="18" height="14"><circle cx="9" cy="7" r="5" fill="none" stroke="${g.colore}" stroke-width="${chiave === "galileo" ? 3 : 2}"/></svg>
      ${g.nome}: <strong id="conta-ricevitore-${chiave}">0</strong></div>`).join("")}
    <div class="nota">Only a Galileo receiver can check Galileo OSNMA signal authentication.</div>`);
  document.addEventListener("live-aggiornato", ridisegna);
  mappa.on("overlayadd", (e) => { if (e.layer === livello) ridisegna(); });
}
