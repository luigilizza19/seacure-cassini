// Passaggi di Sentinel-1 (preparati da pipeline/03_sentinel1.ipynb): per ogni immagine radar, le navi AIS
// confermate dal radar, le navi buie (viste dal radar senza AIS) e le navi AIS non viste.

import { mappa, pannelloLivelli, voceLegenda } from "./mappa.js";
import * as ais from "./ais.js";
import { quando } from "./storico.js";

export let passaggi = [];

// L'immagine radar sta sopra il fondo ma sotto cavi e navi; i rilevamenti sopra gli eventi registrati
mappa.createPane("radar").style.zIndex = 350;
mappa.createPane("rilevamenti").style.zIndex = 595;

const livello = L.layerGroup();      // riquadri di tutti i passaggi + il passaggio scelto
const scelto = L.layerGroup().addTo(livello);
let idScelto = null;

const STILE_RADAR = {
  matched: { color: "#1e8449", nome: "Radar + AIS: position confirmed" },
  dark: { color: "#c0392b", nome: "Radar only: dark vessel" },
  weak: { color: "#e67e22", nome: "Weak radar echo (to check)", dashArray: "3 3" },
};

const STATI = {
  processed: ["Processed", "elaborato"],
  expected: ["Expected", "atteso"],
};

function stato(p) {
  return STATI[p.stato] ?? ["Acquired, image not published yet", "acquisito"];
}

function limiti(p) {
  const [o, s, e, n] = p.riquadro;
  return [[s, o], [n, e]];
}

function descriviNave(n) {
  const parti = [ais.tipoNave(n.tipo), n.lunghezza ? `${n.lunghezza} m` : null, n.sog != null ? `${n.sog} kn` : null];
  return parti.filter(Boolean).join(" · ");
}

function conteggi(p) {
  const r = p.conteggi?.radar ?? {};
  const a = p.conteggi?.ais ?? {};
  const nonViste = (a["not seen"] ?? 0) + (a["not seen (small)"] ?? 0);
  return { confermate: a.confirmed ?? 0, buie: r.dark ?? 0, deboli: r.weak ?? 0, nonViste, piccole: a["not seen (small)"] ?? 0 };
}

function disegnaScelto(p) {
  scelto.clearLayers();
  idScelto = p.id;
  if (p.impronta) {
    L.geoJSON(p.impronta, { pane: "radar", interactive: false, style: { color: "#566573", weight: 1, dashArray: "4 4", fillOpacity: 0.03 } }).addTo(scelto);
  }
  L.imageOverlay(p.immagine, limiti(p), { pane: "radar", opacity: 0.9 }).addTo(scelto);

  // Navi AIS nell'istante dell'immagine: punto azzurro (le confermate hanno anche il cerchio verde del radar)
  for (const n of p.ais) {
    const testo = `<strong>${n.nome || `MMSI ${n.mmsi}`}</strong><br>${descriviNave(n)}<br>AIS position at image time: ${
      n.stato === "confirmed" ? "confirmed by the radar" : n.stato === "not seen (small)" ? "not seen by the radar (small vessel)" : "NOT seen by the radar"}`;
    L.circleMarker([n.lat, n.lon], { pane: "rilevamenti", radius: 3, color: "#fff", weight: 1, fillColor: "#2e86c1", fillOpacity: 1 })
      .bindTooltip(testo, { direction: "top" })
      .addTo(scelto);
  }
  // Oggetti visti dal radar
  for (const r of p.radar) {
    const s = STILE_RADAR[r.stato];
    const testo = r.stato === "matched"
      ? `<strong>${r.nome || `MMSI ${r.mmsi}`}</strong><br>Radar echo matched with its AIS position (${r.dist_m} m apart)`
      : `<strong>${s.nome}</strong><br>No AIS vessel within 600 m`;
    L.circleMarker([r.lat, r.lon], { pane: "rilevamenti", radius: 9, color: s.color, weight: 2, fill: false, dashArray: s.dashArray ?? null })
      .bindTooltip(`${testo}<br>Peak ${r.picco_db} dB · ${r.px} pixels (10 m)`, { direction: "top" })
      .addTo(scelto);
  }
  document.querySelectorAll(".passaggio").forEach((el) => el.classList.toggle("attivo", el.dataset.id === p.id));
}

function scheda(p) {
  const [etichetta, classe] = stato(p);
  const ora = p.istante ?? p.previsto;
  let corpo = "";
  if (p.stato === "processed") {
    const c = conteggi(p);
    corpo = `<ul class="esiti">
        <li><span class="pallino" style="border-color:${STILE_RADAR.matched.color}"></span> ${c.confermate} AIS position${c.confermate === 1 ? "" : "s"} confirmed by the radar</li>
        <li><span class="pallino" style="border-color:${STILE_RADAR.dark.color}"></span> ${c.buie} dark vessel${c.buie === 1 ? "" : "s"} (radar only)</li>
        <li><span class="pallino pieno"></span> ${c.nonViste} AIS vessel${c.nonViste === 1 ? "" : "s"} not seen by the radar${c.piccole ? ` (${c.piccole} small)` : ""}</li>
        ${c.deboli ? `<li><span class="pallino" style="border-color:${STILE_RADAR.weak.color};border-style:dashed"></span> ${c.deboli} weak echo${c.deboli === 1 ? "" : "es"} to check</li>` : ""}
      </ul>
      <p class="tenue">Sentinel-${p.satellite.split("-")[1].toUpperCase()}, ${p.direzione} orbit ${p.orbita}; Doppler correction ${p.correzione_doppler}</p>
      <button class="mostra" data-id="${p.id}">Show on map</button>`;
  } else if (p.stato === "expected") {
    corpo = `<p class="tenue">Image usually available about 1–2 hours after the pass.</p>`;
  } else {
    corpo = `<p class="tenue">The satellite has passed; waiting for the image to be published.</p>`;
  }
  return `<div class="passaggio" data-id="${p.id}">
      <div class="testa"><strong>${quando(ora)}</strong><span class="etichetta ${classe}">${etichetta}</span></div>
      <div class="zona">${p.zona}</div>
      ${corpo}
    </div>`;
}

function elenco() {
  const el = document.getElementById("elenco-passaggi");
  const ordinati = [...passaggi].sort((a, b) => (a.istante ?? a.previsto).localeCompare(b.istante ?? b.previsto));
  el.innerHTML = ordinati.map(scheda).join("");
  el.querySelectorAll("button.mostra").forEach((b) => b.addEventListener("click", () => {
    const p = passaggi.find((x) => x.id === b.dataset.id);
    if (!mappa.hasLayer(livello)) livello.addTo(mappa);
    disegnaScelto(p);
    mappa.fitBounds(limiti(p), { padding: [20, 20] });
  }));
}

export async function caricaPassaggi() {
  const r = await fetch("dati/passaggi.json");
  if (!r.ok) throw new Error(`passaggi.json: HTTP ${r.status}`);
  passaggi = (await r.json()).passaggi;

  // Riquadri dei ritagli: pieni quelli elaborati, tratteggiati quelli attesi
  for (const p of passaggi) {
    const fatto = p.stato === "processed";
    L.rectangle(limiti(p), { pane: "radar", color: fatto ? "#1f4e79" : "#7f8c8d", weight: fatto ? 2 : 1.5, dashArray: fatto ? null : "6 4", fill: false })
      .bindTooltip(`<strong>Sentinel-1, ${quando(p.istante ?? p.previsto)}</strong><br>${p.zona}<br>${stato(p)[0]}`, { sticky: true })
      .addTo(livello);
  }
  livello.addTo(mappa);
  pannelloLivelli.addOverlay(livello, "Sentinel-1 radar passes");
  voceLegenda(Object.values(STILE_RADAR)
    .map((s) => `<div><svg width="18" height="14"><circle cx="9" cy="7" r="5" fill="none" stroke="${s.color}" stroke-width="2" ${s.dashArray ? 'stroke-dasharray="2 2"' : ""}/></svg> ${s.nome}</div>`)
    .join("") + `<div><svg width="18" height="14"><circle cx="9" cy="7" r="3" fill="#2e86c1" stroke="#fff"/></svg> AIS position at image time</div>`);

  elenco();
  // All'apertura si mostra l'ultimo passaggio elaborato (senza spostare la mappa)
  const ultimo = passaggi.filter((p) => p.stato === "processed").at(-1);
  if (ultimo) disegnaScelto(ultimo);
}
