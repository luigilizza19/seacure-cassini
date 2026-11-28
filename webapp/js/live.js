// Navi dell'AIS finlandese in tempo reale (Digitraffic, Fintraffic).
// Il browser interroga direttamente l'API: Digitraffic permette le chiamate da altri siti (CORS).
// Digitraffic non conserva lo storico: la traccia di ogni nave è quella vista da quando la pagina è aperta.

import { mappa, pannelloLivelli, voceLegenda } from "./mappa.js";
import * as ais from "./ais.js";
import { sezioneStorico } from "./storico.js";
import { listeDi, livelloDi, sezioneRischio } from "./rischio.js";

const API = "https://meri.digitraffic.fi/api/ais/v1";
const INTESTAZIONI = { "Digitraffic-User": "SeaCure-webapp" };
const OGNI = 30_000;                 // ms tra due interrogazioni delle posizioni
const ANAGRAFICA_OGNI = 15 * 60_000; // ms tra due aggiornamenti di nomi, tipi e dimensioni
const MARGINE = 60_000;              // ms: si richiedono le posizioni dall'ultima interrogazione meno questo margine
const SBIADITA_MIN = 15;             // minuti senza posizioni nuove: la nave si vede sbiadita
const NASCOSTA_MIN = 60;             // minuti senza posizioni nuove: la nave non si mostra più
const FERMA_NODI = 0.5;              // sotto questa velocità la nave è un punto, sopra una freccia
const MAX_STORIA = 500;              // posizioni tenute in memoria per nave

// mmsi -> { pos: proprietà dell'ultima posizione + lat, lon; storia: [[lat, lon, ms, sog]]; marker }
export const navi = new Map();
let anagrafica = new Map();
let ultimaRichiesta = null;
let ultimaAnagrafica = 0;
let elStato = null;

const livello = L.layerGroup().addTo(mappa);
const traccia = L.polyline([], { color: "#0b6e99", weight: 2, opacity: 0.8 });
mappa.attributionControl.addAttribution("AIS &copy; Fintraffic / Digitraffic, CC BY 4.0");

async function chiedi(percorso, parametri = {}) {
  const url = new URL(API + percorso);
  for (const [k, v] of Object.entries(parametri)) url.searchParams.set(k, v);
  const r = await fetch(url, { headers: INTESTAZIONI });
  if (!r.ok) throw new Error(`${percorso}: HTTP ${r.status}`);
  return r.json();
}

async function aggiornaAnagrafica() {
  const elenco = await chiedi("/vessels");
  anagrafica = new Map(elenco.map((v) => [v.mmsi, v]));
  ultimaAnagrafica = Date.now();
}

function minutiDa(ms) {
  return (Date.now() - ms) / 60_000;
}

function nome(mmsi) {
  return ais.pulisci(anagrafica.get(mmsi)?.name) || `MMSI ${mmsi}`;
}

// Freccia orientata secondo la prua (o la rotta) per le navi in moto, punto per quelle ferme;
// colore secondo il livello di rischio (notebook 04)
function aspetto(mmsi, pos) {
  const v = ais.velocita(pos.sog);
  const dir = ais.prua(pos.heading) ?? ais.rotta(pos.cog);
  const inMoto = v != null && v >= FERMA_NODI && dir != null;
  const sbiadita = minutiDa(pos.timestampExternal) > SBIADITA_MIN;
  return { inMoto, dir: inMoto ? Math.round(dir) : 0, sbiadita, rischio: livelloDi(mmsi), lista: listeDi(mmsi).length > 0 };
}

function icona({ inMoto, dir, sbiadita, rischio, lista }) {
  // Contorno viola per le navi nelle liste di sanzioni o della flotta ombra
  const classi = `nave ${inMoto ? "in-moto" : "ferma"}${sbiadita ? " sbiadita" : ""} rischio-${rischio}${lista ? " sanzionata" : ""}`;
  // Le navi a rischio alto e medio sono più grandi, per vederle subito; quelle in lista un po' di più, per il contorno
  const k = (rischio === "high" ? 1.6 : rischio === "medium" ? 1.3 : 1) * (lista ? 1.25 : 1);
  const [l, a] = inMoto ? [12 * k, 16 * k] : [8 * k, 8 * k];
  const html = inMoto
    ? `<svg viewBox="0 0 12 16" width="${l}" height="${a}" style="transform: rotate(${dir}deg)"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg>`
    : `<svg viewBox="0 0 8 8" width="${l}" height="${a}"><circle cx="4" cy="4" r="3"/></svg>`;
  return L.divIcon({ className: classi, html, iconSize: [l, a] });
}

function ora(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function riga(etichetta, valore) {
  return valore == null || valore === "" ? "" : `<tr><th>${etichetta}</th><td>${valore}</td></tr>`;
}

function scheda(mmsi) {
  const n = navi.get(mmsi);
  const p = n.pos;
  const info = anagrafica.get(mmsi) || {};
  const v = ais.velocita(p.sog);
  const c = ais.rotta(p.cog);
  const l = ais.lunghezza(info);
  const min = Math.round(minutiDa(p.timestampExternal));
  return `<div class="scheda-nave">
    <h3>${nome(mmsi)}</h3>
    ${sezioneRischio(mmsi)}
    <table>
      ${riga("MMSI", mmsi)}
      ${riga("IMO", info.imo || null)}
      ${riga("Type", ais.tipoNave(info.shipType))}
      ${riga("Length", l ? `${l} m` : null)}
      ${riga("Status", ais.statoNav(p.navStat))}
      ${riga("Speed", v != null ? `${v.toFixed(1)} kn` : "not available")}
      ${riga("Course", c != null ? `${Math.round(c)}°` : null)}
      ${riga("Destination", ais.pulisci(info.destination) || null)}
      ${riga("Position receiver", ais.ricevitore(info.posType))}
      ${riga("GNSS status", ais.statoGnss(p.timestamp))}
      ${riga("Last position", `${ora(p.timestampExternal)} (${min < 1 ? "just now" : `${min} min ago`})`)}
      ${riga("Seen this session", `${n.storia.length} position${n.storia.length === 1 ? "" : "s"}`)}
    </table>
    ${sezioneStorico(mmsi)}
  </div>`;
}

function aggiungi(f) {
  const mmsi = f.mmsi ?? f.properties.mmsi;
  if (!ais.eNave(mmsi)) return;
  const [lon, lat] = f.geometry.coordinates;
  const pos = { ...f.properties, lat, lon };
  let n = navi.get(mmsi);
  if (!n) {
    n = { pos, storia: [], marker: null, chiave: "" };
    navi.set(mmsi, n);
  } else if (pos.timestampExternal <= n.pos.timestampExternal) {
    return; // posizione già vista o più vecchia
  }
  n.pos = pos;
  n.storia.push([lat, lon, pos.timestampExternal, pos.sog]);
  if (n.storia.length > MAX_STORIA) n.storia.shift();
}

// Allinea i marker sulla mappa alle ultime posizioni; ritorna il numero di navi mostrate
function disegna() {
  let mostrate = 0;
  for (const [mmsi, n] of navi) {
    const visibile = minutiDa(n.pos.timestampExternal) <= NASCOSTA_MIN;
    if (!visibile) {
      if (n.marker) {
        livello.removeLayer(n.marker);
        n.marker = null;
      }
      continue;
    }
    mostrate++;
    const a = aspetto(mmsi, n.pos);
    const chiave = `${a.inMoto}|${a.dir}|${a.sbiadita}|${a.rischio}|${a.lista}`;
    if (!n.marker) {
      // Le navi a rischio stanno sopra le altre
      const sopra = { high: 1000, medium: 500, low: 100 }[a.rischio] ?? 0;
      n.marker = L.marker([n.pos.lat, n.pos.lon], { icon: icona(a), keyboard: false, zIndexOffset: sopra })
        .bindTooltip(() => nome(mmsi), { direction: "top", offset: [0, -6] })
        .bindPopup(() => scheda(mmsi), { maxWidth: 320 })
        .on("popupopen", () => mostraTraccia(mmsi))
        .on("popupclose", () => traccia.remove());
      livello.addLayer(n.marker);
    } else {
      n.marker.setLatLng([n.pos.lat, n.pos.lon]);
      if (chiave !== n.chiave) {
        n.marker.setIcon(icona(a));
        n.marker.setZIndexOffset({ high: 1000, medium: 500, low: 100 }[a.rischio] ?? 0);
      }
    }
    n.chiave = chiave;
  }
  return mostrate;
}

// Ridisegna subito tutte le navi (per esempio quando arrivano i punteggi di rischio)
export function ridisegna() {
  disegna();
}

// Dati statici della nave (anagrafica Digitraffic): nome, tipo, dimensioni, ricevitore dichiarato...
export function infoNave(mmsi) {
  return anagrafica.get(mmsi) ?? {};
}

// La nave è sulla mappa live in questo momento?
export function eLive(mmsi) {
  return Boolean(navi.get(mmsi)?.marker);
}

// Centra la mappa su una nave live e apre la sua scheda
export function apriNave(mmsi) {
  const n = navi.get(mmsi);
  if (!n?.marker) return;
  if (!mappa.hasLayer(livello)) livello.addTo(mappa);
  mappa.setView(n.marker.getLatLng(), Math.max(mappa.getZoom(), 9));
  n.marker.openPopup();
}

function mostraTraccia(mmsi) {
  traccia.setLatLngs(navi.get(mmsi).storia.map(([lat, lon]) => [lat, lon])).addTo(mappa);
}

function stato(testo, classe) {
  elStato.textContent = testo;
  elStato.className = `stato ${classe}`;
}

async function giro() {
  if (document.hidden) return; // scheda del browser in secondo piano: niente richieste
  try {
    if (Date.now() - ultimaAnagrafica > ANAGRAFICA_OGNI) await aggiornaAnagrafica();
    const inizio = Date.now();
    // La prima volta tutte le ultime posizioni (anche di ore fa), poi solo quelle nuove
    const parametri = ultimaRichiesta ? { from: ultimaRichiesta - MARGINE } : {};
    const dati = await chiedi("/locations", parametri);
    ultimaRichiesta = inizio;
    dati.features.forEach(aggiungi);
    const mostrate = disegna();
    stato(`Live AIS · ${mostrate} vessels · updated ${ora(Date.now())}`, "attivo");
    document.dispatchEvent(new CustomEvent("live-aggiornato"));
  } catch (errore) {
    console.error("AIS live:", errore);
    stato("Live AIS: connection lost, retrying…", "errore");
  }
}

function legenda() {
  voceLegenda(`<div><span class="nave in-moto"><svg viewBox="0 0 12 16" width="10" height="13"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg></span> Moving vessel</div>
    <div><span class="nave ferma"><svg viewBox="0 0 8 8" width="8" height="8"><circle cx="4" cy="4" r="3"/></svg></span> Stationary vessel</div>
    <div class="nota">Faded: no update for ${SBIADITA_MIN}+ min</div>`);
}

export function avviaLive(elemento) {
  elStato = elemento;
  stato("Live AIS: connecting…", "");
  pannelloLivelli.addOverlay(livello, "Live AIS vessels (Finland)");
  legenda();
  giro();
  setInterval(giro, OGNI);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) giro(); // tornati sulla scheda: aggiornamento subito
  });
}
