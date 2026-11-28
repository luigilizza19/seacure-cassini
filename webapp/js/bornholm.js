// Esempio di Bornholm (preparato da pipeline/05_bornholm.ipynb): la notte vera del 15/11/2026 rigiocata,
// con la "nave A" che rallenta sopra C-Lion 1 (rallentamento simulato), e il controllo radar delle 05:15.

import { mappa, pannelloLivelli } from "./mappa.js";
import * as ais from "./ais.js";
import { lineeCavo } from "./cavi.js";
import { classificaSospetti, mostraSospetti } from "./sospetti.js";

let dati = null;
let t = 0;               // secondi dall'inizio della finestra (03:00 UTC)
let durata = 0;
let velocita = 300;      // secondi di notte per ogni secondo vero: 2 ore in 24 secondi
let inCorso = false;
let ultimoFrame = null;
let fermatoAllAllarme = false;

const livello = L.layerGroup();
const segniIncroci = L.layerGroup().addTo(livello);
const radar = L.layerGroup();
const navi = [];         // { dati, marker, freccia }
let naveA = null;
let tracciaA = null;
let allarmeA = null;
let cerchioAllarme = null;
let incrociMostrati = 0;

const el = (id) => document.getElementById(id);

function orario(secondi) {
  const d = new Date(Date.parse(dati.inizio) + secondi * 1000);
  return d.toISOString().slice(11, 19) + " UTC";
}

// Posizione di una nave all'istante s, interpolando tra due campioni (null se la nave non c'è)
function posizione(traccia, s) {
  if (s < traccia[0][0] || s > traccia.at(-1)[0] + 60) return null;
  let lo = 0;
  let hi = traccia.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (traccia[m][0] <= s) lo = m; else hi = m;
  }
  const a = traccia[lo];
  const b = traccia[hi];
  if (s <= a[0] || b[0] - a[0] > 120 || hi === lo) return { lat: a[1], lon: a[2], sog: a[3], cog: a[4] };
  const f = (s - a[0]) / (b[0] - a[0]);
  return { lat: a[1] + f * (b[1] - a[1]), lon: a[2] + f * (b[2] - a[2]), sog: a[3], cog: a[4] };
}

function icona(classe, scala = 1) {
  const l = 12 * scala;
  const a = 16 * scala;
  return L.divIcon({
    className: `nave in-moto ${classe}`,
    html: `<svg viewBox="0 0 12 16" width="${l}" height="${a}"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg>`,
    iconSize: [l, a],
  });
}

function creaNave(n, classe, scala, testo) {
  const marker = L.marker([0, 0], { icon: icona(classe, scala), keyboard: false, pane: "rilevamenti" })
    .bindTooltip(testo, { direction: "top", offset: [0, -8] });
  return { dati: n, marker, visibile: false };
}

function descrizione(n) {
  const parti = [ais.tipoNaveTesto(n.tipo), n.lunghezza ? `${n.lunghezza} m` : null].filter(Boolean).join(" · ");
  return `<strong>${n.nome || `MMSI ${n.mmsi}`}</strong><br>${parti}${n.liste ? `<br><span class="in-lista">On lists: ${n.liste}</span>` : ""}`;
}

function aggiornaNave(v, s) {
  const p = posizione(v.dati.traccia, s);
  if (!p) {
    if (v.visibile) { livello.removeLayer(v.marker); v.visibile = false; }
    return;
  }
  v.marker.setLatLng([p.lat, p.lon]);
  if (!v.visibile) { livello.addLayer(v.marker); v.visibile = true; }
  const svg = v.marker.getElement()?.querySelector("svg");
  if (svg && p.cog != null) svg.style.transform = `rotate(${p.cog}deg)`;
}

function disegna() {
  for (const v of navi) aggiornaNave(v, t);
  aggiornaNave(naveA, t);

  // Traccia della nave A dopo l'incrocio con il cavo
  const dopo = dati.nave_a.traccia.filter((x) => x[0] >= dati.nave_a.s_incrocio - 60 && x[0] <= t).map((x) => [x[1], x[2]]);
  tracciaA.setLatLngs(dopo);

  // Incroci di cavi già avvenuti: puntini viola
  const elenco = dati.incroci.elenco;
  const finora = elenco.filter((x) => x.s <= t).length;
  if (finora !== incrociMostrati) {
    segniIncroci.clearLayers();
    for (const x of elenco.filter((y) => y.s <= t)) {
      L.circleMarker([x.lat, x.lon], { pane: "rilevamenti", radius: 3, color: "#8e44ad", weight: 1, fillOpacity: 0.7 })
        .bindTooltip(`${x.nome || x.mmsi} crossed ${x.cavo}`).addTo(segniIncroci);
    }
    incrociMostrati = finora;
  }

  // Allarme della nave A
  const scattato = t >= allarmeA.s;
  el("bh-allarme").hidden = !scattato;
  if (scattato && !mappa.hasLayer(cerchioAllarme) && mappa.hasLayer(livello)) cerchioAllarme.addTo(livello);
  if (!scattato) livello.removeLayer(cerchioAllarme);
  if (scattato && inCorso && !fermatoAllAllarme) {
    fermatoAllAllarme = true;
    pausa(); // il replay si ferma sull'allarme: si riparte con Play
  }

  el("bh-ora").textContent = orario(t);
  el("bh-cursore").value = String(Math.round(t));
  el("bh-incroci").textContent = String(finora);
  el("bh-allarmi").textContent = scattato ? "1 (Vessel A)" : "0";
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
  mappa.removeLayer(radar);
  inCorso = true;
  ultimoFrame = null;
  el("bh-play").textContent = "Pause";
  requestAnimationFrame(frame);
}

function pausa() {
  inCorso = false;
  el("bh-play").textContent = t >= durata ? "Replay" : "Play";
}

function mostraRadar() {
  pausa();
  const r = dati.radar;
  radar.clearLayers();
  const [o, s, e, n] = r.riquadro;
  L.imageOverlay(r.immagine, [[s, o], [n, e]], { pane: "radar", opacity: 0.9 }).addTo(radar);
  for (const a of r.ais) {
    L.circleMarker([a.lat, a.lon], { pane: "rilevamenti", radius: 3, color: "#fff", weight: 1, fillColor: "#2e86c1", fillOpacity: 1 })
      .bindTooltip(`<strong>${a.nome || a.mmsi}</strong><br>${ais.tipoNaveTesto(a.tipo)} · ${a.lunghezza ?? "?"} m · AIS position at image time`)
      .addTo(radar);
  }
  const colori = { matched: "#1e8449", dark: "#c0392b", weak: "#e67e22" };
  for (const d of r.rilevamenti) {
    L.circleMarker([d.lat, d.lon], { pane: "rilevamenti", radius: 9, color: colori[d.stato], weight: 2, fill: false, dashArray: d.stato === "weak" ? "3 3" : null })
      .bindTooltip(d.stato === "matched" ? `<strong>${d.nome}</strong><br>Radar echo matches its AIS position (${d.dist_m} m)` :
        `${d.stato === "dark" ? "Radar only: dark vessel" : "Weak radar echo"}<br>Peak ${d.picco_db} dB · ${d.px} pixels`)
      .addTo(radar);
  }
  mappa.removeLayer(livello);
  radar.addTo(mappa);
  mappa.fitBounds([[s, o], [n, e]], { padding: [20, 20] });
}

function pannello() {
  const a = allarmeA;
  const conferme = dati.radar.ais.filter((x) => x.stato === "confirmed").length;
  const buie = dati.radar.rilevamenti.filter((x) => x.stato === "dark").length;
  const lista = dati.navi.filter((n) => n.liste);
  el("scheda-bornholm").innerHTML = `
    <h2>Bornholm example</h2>
    <p class="vuoto">A real night in the Bornholm strait (15 Nov 2026), from Danish historical AIS. C-Lion 1, the cable cut in
      November 2024, runs right under the shipping lane.</p>
    <div class="lettore">
      <div class="comandi">
        <button id="bh-play" class="principale">Play</button>
        <span id="bh-ora" class="ora">03:00:00 UTC</span>
        <select id="bh-velocita" aria-label="Replay speed">
          <option value="60">×60</option><option value="300" selected>×300</option><option value="900">×900</option>
        </select>
      </div>
      <input id="bh-cursore" type="range" min="0" max="${durata}" step="10" value="0" aria-label="Time">
      <div class="contatori">
        <div><span id="bh-incroci" class="numero">0</span> cable crossings</div>
        <div><span id="bh-allarmi" class="numero">0</span> alarms</div>
      </div>
    </div>
    <div id="bh-allarme" class="allarme" hidden>
      <strong>ALERT ${orario(a.s).slice(0, 5)} UTC · Vessel A</strong><br>
      Slowed from ${a.v_prima} to ${a.v_dopo} kn, ${a.d_cavo_m} m from ${a.cavo}, ${((a.s - dati.nave_a.s_incrocio) / 60).toFixed(1)} min
      after the slowdown began.
      <div class="nota-sim">Simulated: the real ship kept its speed. We replayed its true track ${dati.nave_a.calo_nodi} kn slower after it
        crossed ${dati.nave_a.cavo}, as the Eagle S did while dragging its anchor.</div>
    </div>
    <ol class="atti">
      <li><strong>Normal traffic.</strong> ${dati.incroci.navi} vessels cross cables and pipelines ${dati.incroci.totale} times in two hours, including
        ${lista.map((n) => `<strong>${n.nome}</strong> (${n.liste})`).join(", ") || "no listed vessel"}: steady speed, <strong>no alarm</strong>.
        SeaCure flags behaviour, not reputation.</li>
      <li><strong>Vessel A</strong> (a real ${dati.nave_a.lunghezza} m ${ais.tipoNaveTesto(dati.nave_a.tipo).toLowerCase()} ship) crosses ${dati.nave_a.cavo} at ${orario(dati.nave_a.s_incrocio).slice(0, 5)} UTC
        and slows down: the alarm fires ${((a.s - dati.nave_a.s_incrocio) / 60).toFixed(1)} minutes later.</li>
      <li><strong>Sentinel-1 check, ${orario((Date.parse(dati.radar.istante) - Date.parse(dati.inizio)) / 1000).slice(0, 5)} UTC:</strong>
        ${conferme} of ${dati.radar.ais.length} AIS vessels confirmed by the radar, ${buie} dark vessels.
        <button id="bh-radar" class="mostra">Show radar image</button></li>
      <li><strong>Suppose ${a.cavo} reports a fault at ${orario(sGuasto()).slice(0, 5)} UTC.</strong>
        <button id="bh-chi" class="mostra">Who could have cut ${a.cavo}?</button><div id="bh-sospetti"></div></li>
    </ol>`;

  el("bh-play").addEventListener("click", () => (inCorso ? pausa() : avvia()));
  el("bh-velocita").addEventListener("change", (e) => { velocita = Number(e.target.value); });
  el("bh-cursore").addEventListener("input", (e) => {
    t = Number(e.target.value);
    fermatoAllAllarme = t >= allarmeA.s;
    if (!mappa.hasLayer(livello)) livello.addTo(mappa);
    mappa.removeLayer(radar);
    disegna();
  });
  el("bh-radar").addEventListener("click", mostraRadar);
  el("bh-chi").addEventListener("click", chiHaTagliato);
}

// Guasto ipotetico: il minuto dopo l'allarme della nave A
const sGuasto = () => Math.ceil((Date.parse(allarmeA.ora) - Date.parse(dati.inizio)) / 60_000) * 60;

// "Who could have cut C-Lion 1?" con tutte le navi della notte: la scala di rischio qui conta solo le liste
// (+10 sulla scala), perché queste navi danesi non sono nelle nostre registrazioni
function chiHaTagliato() {
  pausa();
  const ms0 = Date.parse(dati.inizio);
  const verso = (n, nome) => ({
    mmsi: n.mmsi, nome, tipo: ais.tipoNaveTesto(n.tipo), lunghezza: n.lunghezza,
    punti: n.traccia.map(([s, lat, lon, sog]) => [ms0 + s * 1000, lat, lon, sog]),
    rischio: n.liste ? { punteggio: 10, testo: `On lists: ${n.liste} (+10 on the risk scale)` } : null,
  });
  const navi = [...dati.navi.map((n) => verso(n, n.nome)), verso(dati.nave_a, `Vessel A (${dati.nave_a.nome}, simulated slowdown)`)];
  const oraGuasto = ms0 + sGuasto() * 1000;
  mostraSospetti(el("bh-sospetti"), classificaSospetti({ linee: lineeCavo(allarmeA.cavo), oraGuasto, navi }), {
    cavo: allarmeA.cavo, oraGuasto,
    nota: "The night starts at 03:00 UTC: only 1 hour 40 minutes of tracks before the fault.",
  });
}

async function carica() {
  const r = await fetch("dati/bornholm.json");
  if (!r.ok) throw new Error(`bornholm.json: HTTP ${r.status}`);
  dati = await r.json();
  durata = (Date.parse(dati.fine) - Date.parse(dati.inizio)) / 1000;
  allarmeA = dati.allarmi.find((x) => x.simulato);

  for (const n of dati.navi) {
    const classe = n.liste ? "in-lista" : "replay";
    navi.push(creaNave(n, classe, n.liste ? 1.4 : 1, descrizione(n)));
  }
  const a = dati.nave_a;
  naveA = creaNave(a, "nave-a", 1.7, `<strong>Vessel A</strong> (simulated slowdown)<br>${ais.tipoNaveTesto(a.tipo)} · ${a.lunghezza} m`);
  naveA.marker.setZIndexOffset(1000);
  tracciaA = L.polyline([], { color: "#c0392b", weight: 3, opacity: 0.8, pane: "rilevamenti" }).addTo(livello);
  cerchioAllarme = L.circleMarker([allarmeA.lat, allarmeA.lon], { pane: "rilevamenti", radius: 18, color: "#c0392b", weight: 3, fill: false, className: "pulsa" });

  pannello();
  pannelloLivelli.addOverlay(livello, "Bornholm replay (15 Nov)");
  pannelloLivelli.addOverlay(radar, "Bornholm Sentinel-1 check");
  disegna();
}

// Chiamata da app.js quando si apre la scheda "Bornholm example": la mappa va sullo stretto
export async function apriBornholm() {
  if (!dati) await carica();
  if (!mappa.hasLayer(livello) && !mappa.hasLayer(radar)) livello.addTo(mappa);
  const [o, s, e, n] = dati.area;
  mappa.fitBounds([[s + 0.1, o + 0.2], [n - 0.05, e - 0.1]]);
}

// Chiamata da app.js quando si lascia la scheda: il replay si ferma
export function chiudiBornholm() {
  if (inCorso) pausa();
}
