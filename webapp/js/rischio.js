// Punteggio di rischio di ogni nave (preparato da pipeline/04_punteggio_rischio.ipynb): colori delle navi
// live, sezione "Risk score" nella scheda della nave e classifica nella scheda "Risk ranking".

import { mappa, voceLegenda } from "./mappa.js";
import * as ais from "./ais.js";
import { storico } from "./storico.js";

let rischio = null; // { livelli, pesi, navi: { mmsi: { nome, tipo, lunghezza, punteggio, livello, motivi } } }
let filtro = "tutte";
// Azioni sulle navi live, collegate da app.js (così questo modulo non dipende da live.js)
let azioni = { eLive: () => false, apri: () => {} };

export const NOMI_LIVELLO = { high: "High", medium: "Medium", low: "Low", none: "No signal" };
const INDICATORI = {
  slowdown: "Slowdown over cable",
  spoofing: "Spoofing",
  dark: "AIS off",
  fishing: "Fishing over cable (operational risk)",
  radar: "Sentinel-1",
  lists: "Sanctions lists",
};
const STATI = { closed: "closed", open: "open", "partly closed": "partly closed" };

// Età di un evento in parole: "6 h ago", "3 days ago"
function eta(ore) {
  return ore < 48 ? `${ore} h ago` : `${Math.round(ore / 24)} days ago`;
}

// Riga di un motivo: punti di oggi, punti pieni se il tempo li ha fatti calare, stato ed età
function rigaMotivo(m) {
  const segno = m.punti > 0 ? "+" : "";
  const calo = m.punti !== m.punti_pieni ? ` <span class="pieni">of ${m.punti_pieni > 0 ? "+" : ""}${m.punti_pieni}</span>` : "";
  const stato = m.stato === "status" ? "context" : m.stato === "observation" ? eta(m.eta_ore)
    : `${STATI[m.stato] ?? m.stato}, ${eta(m.eta_ore)}`;
  return `<li><span class="punti">${segno}${m.punti}</span>${calo} ${INDICATORI[m.indicatore] ?? m.indicatore}: ${m.testo}
    <span class="stato-evento ${m.stato.replace(" ", "-")}">${stato}</span></li>`;
}

export function rischioDi(mmsi) {
  return rischio?.navi[String(mmsi)] ?? null;
}

export function livelloDi(mmsi) {
  return rischioDi(mmsi)?.livello ?? "none";
}

// Liste di sanzioni / flotta ombra della nave (vuoto se non è in nessuna lista)
export function listeDi(mmsi) {
  return rischioDi(mmsi)?.liste ?? [];
}

export function impostaAzioni(nuove) {
  azioni = { ...azioni, ...nuove };
}

function distintivo(r) {
  return `<span class="punteggio ${r.livello}">${r.punteggio}</span>`;
}

// Sezione per la scheda di una nave
export function sezioneRischio(mmsi) {
  const r = rischioDi(mmsi);
  if (!rischio) return "";
  if (!r) return `<div class="rischio"><p class="tenue">Risk score: 0 (no signal in our data)</p></div>`;
  const pieno = r.punteggio_pieno != null && r.punteggio_pieno !== r.punteggio
    ? `<div class="tenue">Was ${r.punteggio_pieno}: older events and vessels back to normal count less over time.</div>` : "";
  return `<div class="rischio">
    <div class="riga-rischio">${distintivo(r)} <strong>Risk ${r.punteggio}/100 · ${NOMI_LIVELLO[r.livello]}</strong></div>
    ${pieno}
    <ul>${r.motivi.map(rigaMotivo).join("")}</ul>
  </div>`;
}

// Ultimo luogo noto di una nave non live: l'evento registrato più recente
function ultimoLuogo(mmsi) {
  const s = storico?.navi[String(mmsi)];
  if (!s) return null;
  const eventi = [
    ...(s.rallentamenti ?? []).map((e) => [e.ora, e.lat, e.lon]),
    ...(s.buio ?? []).map((e) => [e.fine, e.lat_fine, e.lon_fine]),
    ...(s.spoofing ?? []).map((e) => [e.inizio, e.lat_vera, e.lon_vera]),
  ].sort((a, b) => a[0].localeCompare(b[0]));
  const e = eventi.at(-1);
  return e ? [e[1], e[2]] : null;
}

function classifica() {
  const el = document.getElementById("classifica");
  if (!rischio || !el) return;
  const righe = Object.entries(rischio.navi)
    .filter(([, r]) => r.punteggio > 0)
    .filter(([m, r]) => filtro === "tutte" || (filtro === "live" && azioni.eLive(Number(m))) || (filtro === "liste" && r.liste?.length))
    .sort(([, a], [, b]) => b.punteggio - a.punteggio);
  el.innerHTML = righe.length
    ? righe.map(([m, r]) => {
      const live = azioni.eLive(Number(m));
      const dettagli = [ais.tipoNave(r.tipo), r.lunghezza ? `${r.lunghezza} m` : null].filter(Boolean).join(" · ");
      return `<li data-mmsi="${m}" tabindex="0">
          ${distintivo(r)}
          <div class="testo-classifica">
            <div><strong>${r.nome || `MMSI ${m}`}</strong> ${live ? '<span class="live">● live</span>' : ""}${r.liste?.length ? ` <span class="etichetta-lista">${r.liste.join(", ")}</span>` : ""}</div>
            <div class="tenue">${dettagli}</div>
            <div class="motivo">${INDICATORI[r.motivi[0].indicatore] ?? r.motivi[0].indicatore}: ${r.motivi[0].testo}${r.motivi.length > 1 ? ` (+${r.motivi.length - 1} more)` : ""}</div>
            ${r.punteggio_pieno != null && r.punteggio_pieno !== r.punteggio ? `<div class="tenue">Was ${r.punteggio_pieno}; older or closed events count less</div>` : ""}
          </div>
        </li>`;
    }).join("")
    : `<li class="vuoto">${filtro === "liste" ? "No listed vessel." : "No vessel with a risk signal is live right now."}</li>`;
  el.querySelectorAll("li[data-mmsi]").forEach((li) => {
    const vai = () => {
      const m = Number(li.dataset.mmsi);
      if (azioni.eLive(m)) return azioni.apri(m);
      const luogo = ultimoLuogo(m);
      if (luogo) mappa.setView(luogo, 10);
    };
    li.addEventListener("click", vai);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") vai(); });
  });
  const conta = (l) => Object.values(rischio.navi).filter((r) => r.livello === l).length;
  document.getElementById("conteggio-rischio").textContent =
    `${conta("high")} high · ${conta("medium")} medium · ${conta("low")} low`;
  const quando = new Date(rischio.generato).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  document.getElementById("ora-rischio").textContent = `Scores as of ${quando}. Points fade over time: closed events halve after 24 h.`;
}

export async function caricaRischio() {
  const r = await fetch("dati/rischio.json");
  if (!r.ok) throw new Error(`rischio.json: HTTP ${r.status}`);
  rischio = await r.json();

  document.querySelectorAll("[data-filtro]").forEach((b) => b.addEventListener("click", () => {
    filtro = b.dataset.filtro;
    document.querySelectorAll("[data-filtro]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    classifica();
  }));
  document.addEventListener("live-aggiornato", () => { if (filtro === "live") classifica(); });
  classifica();

  voceLegenda(`<div class="titoletto">Live vessels by risk score</div>
    ${["high", "medium", "low"].map((l) => `<div><span class="nave in-moto rischio-${l}"><svg viewBox="0 0 12 16" width="10" height="13"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg></span> ${NOMI_LIVELLO[l]} (${rischio.livelli[l]}+)</div>`).join("")}
    <div><span class="nave in-moto sanzionata"><svg viewBox="0 0 12 16" width="10" height="13"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg></span> Purple outline: sanctions or shadow-fleet lists</div>`);
  mappa.attributionControl.addAttribution("Sanctions lists &copy; OpenSanctions (CC BY-NC 4.0)");
}
