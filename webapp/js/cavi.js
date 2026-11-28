// Cavi elettrici, cavi dati e condotte sottomarine (OpenStreetMap), preparati da pipeline/cavi.py.

import { mappa, pannelloLivelli, voceLegenda } from "./mappa.js";

export const STILI = {
  power: { colore: "#e67e22", nome: "Power cable" },
  telecom: { colore: "#8e44ad", nome: "Telecom cable" },
  pipeline: { colore: "#424949", nome: "Pipeline", tratteggio: "6 4" },
};

// Su canvas, con tolleranza: le linee sottili si possono "prendere" col mouse anche senza centrarle.
// Lo usano anche le celle delle interferenze GNSS: sullo stesso canvas, sotto i cavi, restano cliccabili entrambi
// (un canvas sopra l'altro prenderebbe tutti i clic).
export const disegno = L.canvas({ padding: 0.5, tolerance: 6 });

function stile(f) {
  const s = STILI[f.properties.tipo] ?? STILI.telecom;
  return { color: s.colore, weight: 2, opacity: 0.85, dashArray: s.tratteggio ?? null, renderer: disegno };
}

function etichetta(p) {
  const s = STILI[p.tipo] ?? STILI.telecom;
  const nome = p.nome || `Unnamed ${s.nome.toLowerCase()}`;
  return `<strong>${nome}</strong><br>${s.nome}${p.operatore ? ` · ${p.operatore}` : ""}`;
}

let dati = null;

// Linee di un tratto in [lat, lon]
function lineeDi(f) {
  const g = f.geometry;
  const parti = g.type === "LineString" ? [g.coordinates] : g.coordinates;
  return parti.map((l) => l.map(([lon, lat]) => [lat, lon]));
}

export const nomeCavo = (p) => p.nome || `Unnamed ${(STILI[p.tipo] ?? STILI.telecom).nome.toLowerCase()}`;

// Tutte le linee di un cavo: per nome (un cavo lungo è fatto di più tratti), oppure il solo tratto se non ha nome
export function lineeCavo(nomeOTratto) {
  if (typeof nomeOTratto !== "string") return lineeDi(nomeOTratto);
  return (dati?.features ?? []).filter((f) => f.properties.nome === nomeOTratto).flatMap(lineeDi);
}

export async function caricaCavi() {
  const r = await fetch("dati/cavi.geojson");
  if (!r.ok) throw new Error(`cavi.geojson: HTTP ${r.status}`);
  dati = await r.json();

  const livello = L.geoJSON(dati, {
    style: stile,
    onEachFeature: (f, linea) => {
      linea.bindTooltip(etichetta(f.properties), { sticky: true });
      linea.on("mouseover", () => linea.setStyle({ weight: 4 }));
      linea.on("mouseout", () => linea.setStyle({ weight: 2 }));
      // Clic su un cavo: js/taglio.js propone "Cable cut? Who could have cut it"
      linea.on("click", (e) => document.dispatchEvent(new CustomEvent("cavo-cliccato", { detail: { tratto: f, latlng: e.latlng } })));
    },
  }).addTo(mappa);
  livello.bringToBack();

  pannelloLivelli.addOverlay(livello, "Cables and pipelines");
  mappa.attributionControl.addAttribution("Cables &copy; OpenStreetMap contributors (ODbL)");
  voceLegenda(
    Object.values(STILI)
      .map((s) => `<div><svg width="18" height="8"><line x1="0" y1="4" x2="18" y2="4" stroke="${s.colore}" stroke-width="2.5" ${s.tratteggio ? `stroke-dasharray="${s.tratteggio}"` : ""}/></svg> ${s.nome}</div>`)
      .join("")
  );
  return livello;
}
