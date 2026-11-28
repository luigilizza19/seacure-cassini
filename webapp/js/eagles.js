// Caso Eagle S (preparato da pipeline/07_eagle_s.ipynb): la traccia AIS vera del 25/12/2024 rigiocata con le regole
// di SeaCure. Alle 10:26 UTC si guasta Estlink 2; la nave lo incrocia in un buco della traccia, poi resta lenta per
// tutto il giorno (ancora trascinata, secondo le indagini). Alla fine: "Who could have cut Estlink 2?".

import { mappa, pannelloLivelli, nascondiLivelli, ripristinaLivelli } from "./mappa.js";
import { lineeCavo, STILI } from "./cavi.js";
import { classificaSospetti, mostraSospetti } from "./sospetti.js";

// Livelli di oggi nelle stesse acque: si spengono durante il caso e si riaccendono all'uscita
const LIVELLI_DI_OGGI = ["Live AIS vessels (Finland)", "Recorded events (history)", "GNSS interference (estimated)",
  "GNSS receiver declared in AIS", "Sentinel-1 radar passes"];

let dati = null;
let t = 0;
let durata = 0;
let velocita = 1800;     // 21 ore in circa 40 secondi
let inCorso = false;
let ultimoFrame = null;
let fermatoAllAllarme = false;
let spenti = [];

const livello = L.layerGroup();
const segni = L.layerGroup().addTo(livello);
let nave = null;
let pieno = null;        // traccia percorsa (tratti con posizioni)
let buco = null;         // traccia percorsa dentro i buchi (tratteggiata)
let cerchioAllarme = null;
let segnoGuasto = null;
let incrociMostrati = -1;

const el = (id) => document.getElementById(id);
const t0 = () => Date.parse(dati.inizio);
const orario = (s) => new Date(t0() + s * 1000).toISOString().slice(11, 16) + " UTC";

// Posizione all'istante s: interpolata anche nei buchi (allora è una stima)
function posizione(s) {
  const tr = dati.traccia;
  if (s <= tr[0][0]) return { lat: tr[0][1], lon: tr[0][2], sog: tr[0][3], cog: tr[0][4], stima: false };
  let i = tr.findIndex((p) => p[0] > s);
  if (i < 0) i = tr.length - 1;
  const a = tr[i - 1];
  const b = tr[i];
  const f = Math.min(1, (s - a[0]) / (b[0] - a[0] || 1));
  const stima = b[0] - a[0] > 15 * 60;
  return { lat: a[1] + f * (b[1] - a[1]), lon: a[2] + f * (b[2] - a[2]), sog: stima ? null : a[3], cog: a[4], stima };
}

function icona(stima) {
  return L.divIcon({
    className: `nave in-moto nave-a${stima ? " sbiadita" : ""}`,
    html: `<svg viewBox="0 0 12 16" width="20" height="27"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg>`,
    iconSize: [20, 27],
  });
}

function disegna() {
  const p = posizione(t);
  nave.setLatLng([p.lat, p.lon]);
  nave.setIcon(icona(p.stima));
  const svg = nave.getElement()?.querySelector("svg");
  if (svg && p.cog != null) svg.style.transform = `rotate(${p.cog}deg)`;

  // Traccia percorsa: tratti normali pieni, tratti nei buchi tratteggiati
  const tr = dati.traccia;
  const pieni = [];
  const buchi = [];
  for (let i = 1; i < tr.length && tr[i - 1][0] <= t; i++) {
    const a = tr[i - 1];
    const b = tr[i][0] <= t ? tr[i] : [t, p.lat, p.lon];
    (tr[i][0] - a[0] > 15 * 60 ? buchi : pieni).push([[a[1], a[2]], [b[1], b[2]]]);
  }
  pieno.setLatLngs(pieni);
  buco.setLatLngs(buchi);

  // Incroci con cavi e condotte già avvenuti
  const finora = dati.incroci.filter((x) => x.s <= t);
  if (finora.length !== incrociMostrati) {
    segni.clearLayers();
    for (const x of finora) {
      L.circleMarker([x.lat, x.lon], { pane: "rilevamenti", radius: 4, color: "#fff", weight: 1, fillColor: (STILI[x.tipo] ?? STILI.telecom).colore, fillOpacity: 1 })
        .bindTooltip(`Crossed <strong>${x.cavo}</strong> at ${orario(x.s)}${x.nel_buco ? " (estimated: gap in the track)" : ""}`)
        .addTo(segni);
    }
    incrociMostrati = finora.length;
  }

  // Guasto di Estlink 2 e allarme di SeaCure
  const g = dati.guasto;
  const guasto = t >= g.s;
  el("es-guasto").hidden = !guasto;
  if (guasto && !livello.hasLayer(segnoGuasto)) segnoGuasto.addTo(livello);
  if (!guasto) livello.removeLayer(segnoGuasto);

  const a = dati.allarme;
  const scattato = t >= a.s;
  el("es-allarme").hidden = !scattato;
  if (scattato && !livello.hasLayer(cerchioAllarme)) cerchioAllarme.addTo(livello);
  if (!scattato) livello.removeLayer(cerchioAllarme);
  if (scattato && inCorso && !fermatoAllAllarme) {
    fermatoAllAllarme = true;
    pausa(); // il replay si ferma sull'allarme: si riparte con Play
  }

  el("es-ora").textContent = orario(t);
  el("es-cursore").value = String(Math.round(t));
  el("es-velocita-nave").textContent = p.sog == null ? "–" : p.sog.toFixed(1);
  el("es-incroci").textContent = String(finora.length);
  el("es-allarmi").textContent = scattato ? "1" : "0";
}

function frame(adesso) {
  if (!inCorso) return;
  if (ultimoFrame != null) t = Math.min(durata, t + ((adesso - ultimoFrame) / 1000) * velocita);
  ultimoFrame = adesso;
  disegna();
  if (t >= durata) { pausa(); return; }
  requestAnimationFrame(frame);
}

function avvia() {
  if (t >= durata) { t = 0; fermatoAllAllarme = false; }
  if (!mappa.hasLayer(livello)) livello.addTo(mappa);
  inCorso = true;
  ultimoFrame = null;
  el("es-play").textContent = "Pause";
  requestAnimationFrame(frame);
}

function pausa() {
  inCorso = false;
  el("es-play").textContent = t >= durata ? "Replay" : "Play";
}

function chiHaTagliato() {
  pausa();
  const g = dati.guasto;
  const punti = dati.traccia.map(([s, lat, lon, sog]) => [t0() + s * 1000, lat, lon, sog]);
  const risultati = classificaSospetti({
    linee: lineeCavo(g.cavo),
    oraGuasto: Date.parse(g.ora),
    navi: [{ mmsi: null, nome: dati.nave.nome, tipo: dati.nave.tipo, punti, rischio: null }],
  });
  mostraSospetti(el("es-sospetti"), risultati, {
    cavo: g.cavo, oraGuasto: Date.parse(g.ora),
    nota: "For 25 Dec 2024 we only have this vessel's track, so the list has one name. With the live Finnish AIS SeaCure ranks "
      + "every vessel that passed: try it by clicking any cable on the live map, or in the Bornholm example.",
  });
}

function pannello() {
  const a = dati.allarme;
  const g = dati.guasto;
  const ek = dati.incroci.find((x) => x.cavo === g.cavo);
  const r = dati.rallentamento;
  const dopo = dati.incroci.filter((x) => x.s > g.s && x.s <= r.a && x.cavo !== g.cavo);
  const clion = dati.incroci.find((x) => x.cavo === "C-Lion 1");
  const b = dati.buchi.find((x) => x.da <= ek.s && x.a >= ek.s);
  el("scheda-eagles").innerHTML = `
    <h2>Eagle S case</h2>
    <p class="vuoto">25 December 2024, Gulf of Finland. At 12:26 Finnish time (10:26 UTC) the <strong>Estlink 2</strong> power cable
      failed; ${g.altri}. Finland detained the tanker <strong>Eagle S</strong> (IMO ${dati.nave.imo}, ${dati.nave.bandiera}),
      <strong>suspected</strong> of dragging its anchor: police found a drag mark of about 100 km. Its real AIS track of that day,
      replayed with SeaCure's rules.</p>
    <div class="lettore">
      <div class="comandi">
        <button id="es-play" class="principale">Play</button>
        <span id="es-ora" class="ora">${orario(0)}</span>
        <select id="es-velocita" aria-label="Replay speed">
          <option value="600">×600</option><option value="1800" selected>×1800</option><option value="3600">×3600</option>
        </select>
      </div>
      <input id="es-cursore" class="cursore-replay" type="range" min="0" max="${durata}" step="30" value="0" aria-label="Time">
      <div class="contatori">
        <div><span id="es-velocita-nave" class="numero">–</span> kn</div>
        <div><span id="es-incroci" class="numero">0</span> cable crossings</div>
        <div><span id="es-allarmi" class="numero">0</span> alarms</div>
      </div>
    </div>
    <div id="es-guasto" class="allarme guasto" hidden>
      <strong>${orario(g.s)} · ${g.cavo} fails</strong><br>
      The track has no position from ${orario(b.da)} to ${orario(b.a)} (dashed). In that gap the ship crossed ${g.cavo}
      between ${orario(ek.s_presto ?? ek.s)} (had it kept its speed) and ${orario(ek.s)} (at constant speed).
    </div>
    <div id="es-allarme" class="allarme" hidden>
      <strong>ALERT ${orario(a.s)} · EAGLE S</strong><br>
      Slowed from ${a.v_prima} to ${a.v_dopo} kn, ${a.d_cavo_m} m from ${a.cavo}, right after crossing ${g.cavo}.
      <div class="nota-sim">The alert comes ${Math.round((a.s - g.s) / 60)} minutes after the failure only because of the
        ${b.minuti}-minute hole in this track. With the live Finnish AIS (a position every 30 seconds in our recorder)
        the slowdown would show as it happens.</div>
    </div>
    <ol class="atti">
      <li><strong>Morning:</strong> normal transit at about ${r.v_crociera} kn, crossing ${dati.incroci.filter((x) => x.s < b.da).map((x) => x.cavo).join(" and ")}
        with no alarm. An early slowdown near the Russian coast is far from any cable: no alarm either.</li>
      <li><strong>${orario(b.da)}–${orario(b.a)}:</strong> gap in the track. ${g.cavo} fails at ${orario(g.s)}; in this gap the ship crosses it, between ${orario(ek.s_presto ?? ek.s)} and ${orario(ek.s)}.</li>
      <li><strong>${orario(a.s)}:</strong> SeaCure alert. For the rest of the day the ship never gets back to ${r.v_crociera} kn
        (about ${r.v_mediana} kn when under way) and crosses ${dopo.length} more cables and pipelines${clion ? `, C-Lion 1 at ${orario(clion.s)}` : ""}:
        the signature of a dragged anchor.</li>
      <li><button id="es-chi" class="mostra">Who could have cut ${g.cavo}?</button><div id="es-sospetti"></div></li>
    </ol>
    <p class="tenue piccolo">Today Eagle S is on these lists: ${dati.nave.liste_oggi}. The replay uses only what SeaCure could see that day.
      Facts: <a href="${dati.fonti[0]}" target="_blank" rel="noopener">Fingrid</a>,
      <a href="${dati.fonti[1]}" target="_blank" rel="noopener">Finnish police via ERR</a>. A suspicion of the investigators, not a court ruling.</p>`;

  el("es-play").addEventListener("click", () => (inCorso ? pausa() : avvia()));
  el("es-velocita").addEventListener("change", (e) => { velocita = Number(e.target.value); });
  el("es-cursore").addEventListener("input", (e) => {
    t = Number(e.target.value);
    fermatoAllAllarme = t >= dati.allarme.s;
    if (!mappa.hasLayer(livello)) livello.addTo(mappa);
    disegna();
  });
  el("es-chi").addEventListener("click", chiHaTagliato);
}

async function carica() {
  const r = await fetch("dati/eagle_s.json");
  if (!r.ok) throw new Error(`eagle_s.json: HTTP ${r.status}`);
  dati = await r.json();
  durata = dati.traccia.at(-1)[0];

  // Il cavo guasto in evidenza
  L.polyline(lineeCavo(dati.guasto.cavo), { color: "#c0392b", weight: 5, opacity: 0.45, interactive: false }).addTo(livello);
  pieno = L.polyline([], { color: "#1f4e79", weight: 3, opacity: 0.85, pane: "rilevamenti" }).addTo(livello);
  buco = L.polyline([], { color: "#1f4e79", weight: 3, opacity: 0.6, dashArray: "4 7", pane: "rilevamenti" }).addTo(livello);
  const ek = dati.incroci.find((x) => x.cavo === dati.guasto.cavo);
  segnoGuasto = L.circleMarker([ek.lat, ek.lon], { pane: "rilevamenti", radius: 16, color: "#c0392b", weight: 3, fill: false, className: "pulsa" })
    .bindTooltip(`<strong>${dati.guasto.cavo} fails at ${orario(dati.guasto.s)}</strong> (Fingrid)`);
  cerchioAllarme = L.circleMarker([dati.allarme.lat, dati.allarme.lon], { pane: "rilevamenti", radius: 20, color: "#c0392b", weight: 3, fill: false, className: "pulsa" })
    .bindTooltip(`<strong>SeaCure alert ${orario(dati.allarme.s)}</strong>`);
  nave = L.marker([0, 0], { icon: icona(false), keyboard: false, pane: "rilevamenti", zIndexOffset: 1000 })
    .bindTooltip(`<strong>EAGLE S</strong><br>Tanker · IMO ${dati.nave.imo}`, { direction: "top", offset: [0, -10] })
    .addTo(livello);

  pannello();
  pannelloLivelli.addOverlay(livello, "Eagle S case (25 Dec 2024)");
  disegna();
}

// Chiamata da app.js quando si apre la scheda "Eagle S case"
export async function apriEagle() {
  if (!dati) await carica();
  spenti = spenti.length ? spenti : nascondiLivelli(LIVELLI_DI_OGGI);
  if (!mappa.hasLayer(livello)) livello.addTo(mappa);
  const [o, s, e, n] = dati.area;
  mappa.fitBounds([[s, o], [n, e]]);
}

// Chiamata da app.js quando si lascia la scheda: il replay si ferma, tornano i livelli di oggi
export function chiudiEagle() {
  if (!dati) return;
  if (inCorso) pausa();
  mappa.removeLayer(livello);
  ripristinaLivelli(spenti);
  spenti = [];
}
