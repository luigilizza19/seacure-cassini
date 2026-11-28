// Livello "GNSS interference": zone dove è più probabile il disturbo (jamming) o la falsificazione (spoofing) del
// segnale GNSS, stimate dall'evoluzione nel tempo dei messaggi AIS di ogni nave (notebook 06).
// Le registrazioni danno le finestre passate e una vista complessiva; la parte live applica le stesse regole,
// con le stesse soglie, alle navi della mappa da quando la pagina è aperta.

import { mappa, pannelloLivelli, voceLegenda } from "./mappa.js";
import { navi } from "./live.js";
import { disegno } from "./cavi.js";

const MINUTO = 60_000;
const LIVE_MIN = 60; // la vista live guarda gli ultimi 60 minuti

let dati = null;            // interferenze.json
let vista = "complessiva";  // "complessiva", "live" oppure l'indice di una finestra
let animazione = null;
let controllo = null;
const aperturaPagina = Date.now();

// Le celle stanno sullo stesso canvas dei cavi, sotto di loro (bringToBack), e sotto le navi
const livello = L.layerGroup();

// Classi di probabilità (il fondo, la quota media di navi colpite, è circa il 3%)
const CLASSI = [
  { da: 0.2, colore: "#922b21", nome: "20% or more" },
  { da: 0.12, colore: "#e74c3c", nome: "12–20%" },
  { da: 0.06, colore: "#f39c12", nome: "6–12%" },
  { da: 0, colore: "#f7dc6f", nome: "below 6%" },
];
const colore = (p) => CLASSI.find((c) => p >= c.da).colore;

const numero = (x) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const percento = (p) => `${Math.round(p * 100)}%`;

function quando(iso) {
  return new Date(iso).toLocaleString("en-GB", {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
  });
}
const finoA = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

// ---------- parte live: le stesse regole del notebook 06, nave per nave ----------

const memoria = new Map();      // mmsi -> { pos, buona: {lat, lon, ms}, tot, ko, falsa, congelata }
const eventiLive = [];          // { mmsi, ms, tipo, cella }
const osservate = new Map();    // cella -> Map(mmsi -> ms dell'ultima posizione buona in moto)
let celleNote = new Set();      // celle di mare viste nelle registrazioni: fuori da queste la posizione non conta

const nd = (sog) => sog == null || sog >= 102.2;
const inMoto = (p, r) => !nd(p.sog) && p.sog >= r.in_moto_nodi && p.sog <= r.vel_impossibile_nodi;
const gnssKo = (p, r) => r.timestamp_ko.includes(p.timestamp) || (p.heading < 360 && (nd(p.sog) || p.cog >= 360));

function chiaveCella(lon, lat) {
  const [cl, ca] = dati.cella;
  return `${(Math.floor(lon / cl) * cl).toFixed(2)}|${(Math.floor(lat / ca) * ca).toFixed(3)}`;
}

function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function seguiNavi() {
  const r = dati.regole;
  // Si tiene solo l'ultima ora: eventi e navi viste più vecchi non servono più
  const da = Date.now() - LIVE_MIN * MINUTO;
  while (eventiLive.length && eventiLive[0].ms < da) eventiLive.shift();
  for (const viste of osservate.values()) for (const [mmsi, ms] of viste) if (ms < da) viste.delete(mmsi);
  for (const [mmsi, n] of navi) {
    const p = n.pos;
    const m = memoria.get(mmsi);
    if (!m) {
      memoria.set(mmsi, { pos: p, buona: null, tot: 1, ko: gnssKo(p, r) ? 1 : 0, falsa: false, congelata: false });
      continue;
    }
    const prec = m.pos;
    if (p.timestampExternal <= prec.timestampExternal) continue; // nessuna posizione nuova
    const dt = (p.timestampExternal - prec.timestampExternal) / 1000;
    const d = km(prec, p);
    const ko = gnssKo(p, r);
    m.tot++;
    if (ko) m.ko++;
    const sempreKo = m.tot >= 10 && m.ko / m.tot >= r.sempre_ko;
    const falsa = (!nd(p.sog) && p.sog > r.vel_impossibile_nodi) || (d > r.salto_km && d / 1.852 / (dt / 3600) > r.salto_nodi);
    const congelata = d === 0 && inMoto(p, r) && inMoto(prec, r) && dt >= 60;
    const perso = ko && !gnssKo(prec, r) && inMoto(prec, r) && dt <= 1800 && !sempreKo;

    // Evento: inizio di una serie di messaggi anomali, messo nell'ultima posizione buona (al massimo 60 min prima)
    const nuovi = [["lost_fix", perso], ["false_position", falsa && !m.falsa], ["frozen_position", congelata && !m.congelata]];
    for (const [tipo, si] of nuovi) {
      if (si && m.buona && p.timestampExternal - m.buona.ms <= r.prima_max_min * MINUTO) {
        eventiLive.push({ mmsi, ms: p.timestampExternal, tipo, cella: chiaveCella(m.buona.lon, m.buona.lat) });
      }
    }
    m.falsa = falsa;
    m.congelata = congelata;

    const cella = chiaveCella(p.lon, p.lat);
    if (!ko && !falsa && !congelata && celleNote.has(cella)) {
      m.buona = { lat: p.lat, lon: p.lon, ms: p.timestampExternal };
      if (inMoto(p, r)) {
        if (!osservate.has(cella)) osservate.set(cella, new Map());
        osservate.get(cella).set(mmsi, p.timestampExternal);
      }
    }
    m.pos = p;
  }
}

// Celle della vista live (stesso formato del file: lon, lat, n, k, per tipo, p)
function celleLive() {
  const da = Date.now() - LIVE_MIN * MINUTO;
  const conta = new Map();
  for (const [cella, viste] of osservate) {
    const n = [...viste.values()].filter((ms) => ms >= da).length;
    if (n) conta.set(cella, { n, colpite: new Map() });
  }
  for (const e of eventiLive) {
    if (e.ms < da) continue;
    if (!conta.has(e.cella)) conta.set(e.cella, { n: 0, colpite: new Map() });
    const c = conta.get(e.cella).colpite;
    if (!c.has(e.mmsi)) c.set(e.mmsi, new Set());
    c.get(e.mmsi).add(e.tipo);
  }
  return [...conta].map(([cella, { n, colpite }]) => {
    const [lon, lat] = cella.split("|").map(Number);
    const k = colpite.size;
    const tipo = (t) => [...colpite.values()].filter((s) => s.has(t)).length;
    const nn = Math.max(n, k);
    return [lon, lat, nn, k, tipo("lost_fix"), tipo("false_position"), tipo("frozen_position"), probabilita(k, nn)];
  });
}

const probabilita = (k, n) => (k + dati.fondo * dati.forza_fondo) / (n + dati.forza_fondo);

// ---------- disegno ----------

function celleVista() {
  if (vista === "live") return celleLive();
  if (vista === "complessiva") return dati.complessiva;
  return dati.finestre[vista].celle;
}

function scheda([lon, lat, n, k, perso, falsa, congelata, p]) {
  const [cl, ca] = dati.cella;
  return `<div class="scheda-nave"><h3>GNSS interference (estimated)</h3>
    <p class="piccolo">${lon.toFixed(2)}–${(lon + cl).toFixed(2)}°E, ${lat.toFixed(2)}–${(lat + ca).toFixed(2)}°N · ${etichettaVista()}</p>
    <table>
      <tr><th>Probability</th><td><strong>${percento(p)}</strong> (sea average ${percento(dati.fondo)})</td></tr>
      <tr><th>Moving vessels seen</th><td>${numero(n)}</td></tr>
      <tr><th>…with GNSS anomalies</th><td>${numero(k)}</td></tr>
      <tr><th>Lost GNSS fix</th><td>${numero(perso)}</td></tr>
      <tr><th>False position (spoofing)</th><td>${numero(falsa)}</td></tr>
      <tr><th>Frozen position</th><td>${numero(congelata)}</td></tr>
    </table>
    <p class="piccolo tenue">${vista === "complessiva" ? "Recordings combined: each window weighs half as much every 48 hours. " : ""}Estimated from how each vessel's AIS messages change over time; not a direct GNSS measurement.</p>
  </div>`;
}

function ridisegna() {
  if (!dati || !mappa.hasLayer(livello)) return;
  livello.clearLayers();
  const [cl, ca] = dati.cella;
  for (const c of celleVista()) {
    const [lon, lat, , k, , , , p] = c;
    const colpita = k > 0;
    L.rectangle([[lat, lon], [lat + ca, lon + cl]], {
      renderer: disegno, stroke: colpita, weight: 1, color: "#ffffff",
      fillColor: colpita ? colore(p) : "#909497", fillOpacity: colpita ? 0.55 : 0.1,
    }).bindPopup(() => scheda(c), { maxWidth: 300 }).addTo(livello).bringToBack();
  }
  aggiornaControllo();
}

// ---------- controllo del tempo ----------

function etichettaVista() {
  if (vista === "live") {
    const da = new Date(Math.max(aperturaPagina, Date.now() - LIVE_MIN * MINUTO));
    return `Live · since ${da.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (last ${LIVE_MIN} min max)`;
  }
  if (vista === "complessiva") return `All recordings to ${quando(dati.fine_dati)} UTC, recent weigh more`;
  const f = dati.finestre[vista];
  return `${quando(f.inizio)}–${finoA(f.fine)} UTC · ${f.navi} vessels`;
}

function aggiornaControllo() {
  if (!controllo) return;
  controllo.querySelectorAll("[data-vista]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.vista === String(vista))));
  const cursore = controllo.querySelector("input");
  cursore.classList.toggle("spento", typeof vista !== "number");
  if (typeof vista === "number") cursore.value = String(vista);
  controllo.querySelector(".etichetta").textContent = etichettaVista();
  controllo.querySelector(".riproduci").textContent = animazione ? "■" : "▶";
}

function scegli(v) {
  vista = v;
  ridisegna();
}

function fermaAnimazione() {
  clearInterval(animazione);
  animazione = null;
}

// ▶ scorre le finestre in ordine di tempo e finisce sulla vista complessiva
function riproduci() {
  if (animazione) {
    fermaAnimazione();
    aggiornaControllo();
    return;
  }
  let i = 0;
  scegli(0);
  animazione = setInterval(() => {
    i++;
    if (i < dati.finestre.length) scegli(i);
    else {
      fermaAnimazione();
      scegli("complessiva");
    }
  }, 1500);
  aggiornaControllo();
}

const pannelloTempo = L.control({ position: "topright" }); // sotto il pannello dei livelli, lontano dalla legenda
pannelloTempo.onAdd = () => {
  const box = L.DomUtil.create("div", "controllo-interferenze");
  box.innerHTML = `<div class="titoletto">GNSS interference over time</div>
    <div class="viste">
      <button type="button" data-vista="complessiva">All (weighted)</button>
      <button type="button" data-vista="live">Live</button>
    </div>
    <div class="cursore">
      <button type="button" class="riproduci" title="Play the recording windows in order">▶</button>
      <input type="range" min="0" max="${dati.finestre.length - 1}" step="1" aria-label="Recording window">
    </div>
    <div class="etichetta"></div>`;
  box.querySelectorAll("[data-vista]").forEach((b) => b.addEventListener("click", () => {
    fermaAnimazione();
    scegli(b.dataset.vista);
  }));
  box.querySelector("input").addEventListener("input", (e) => {
    fermaAnimazione();
    scegli(Number(e.target.value));
  });
  box.querySelector(".riproduci").addEventListener("click", riproduci);
  L.DomEvent.disableClickPropagation(box);
  L.DomEvent.disableScrollPropagation(box);
  controllo = box;
  return box;
};

export async function caricaInterferenze() {
  const r = await fetch("dati/interferenze.json");
  if (!r.ok) throw new Error(`interferenze.json: HTTP ${r.status}`);
  dati = await r.json();
  celleNote = new Set(dati.complessiva.map(([lon, lat]) => chiaveCella(lon, lat)));

  pannelloLivelli.addOverlay(livello, "GNSS interference (estimated)");
  voceLegenda(`<div class="titoletto">GNSS interference, estimated from AIS (layer)</div>
    ${CLASSI.map((c) => `<div><svg width="18" height="12"><rect x="2" y="1" width="14" height="10" fill="${c.colore}" fill-opacity="0.7"/></svg> ${c.nome}</div>`).join("")}
    <div><svg width="18" height="12"><rect x="2" y="1" width="14" height="10" fill="#909497" fill-opacity="0.25"/></svg> vessels seen, no anomaly</div>
    <div class="nota">Probability that a moving vessel here shows GNSS loss, false or frozen positions.</div>`);

  // Il controllo del tempo compare solo con il livello acceso
  mappa.on("overlayadd", (e) => {
    if (e.layer !== livello) return;
    pannelloTempo.addTo(mappa);
    ridisegna();
  });
  mappa.on("overlayremove", (e) => {
    if (e.layer !== livello) return;
    fermaAnimazione();
    pannelloTempo.remove();
    controllo = null;
  });
  // La parte live segue le navi a ogni giro delle posizioni, anche con il livello spento
  document.addEventListener("live-aggiornato", () => {
    seguiNavi();
    if (vista === "live") ridisegna();
  });
}
