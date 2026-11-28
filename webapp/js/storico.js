// Storico delle navi dalle registrazioni AIS (preparato da pipeline/02_storico_navi.ipynb):
// episodi di spoofing, periodi senza AIS (nave buia), rallentamenti sopra un cavo e pesca sopra un cavo,
// ognuno con il suo stato (chiuso se poi la nave è tornata alla normalità, altrimenti aperto).

import { mappa, pannelloLivelli, voceLegenda } from "./mappa.js";
import * as ais from "./ais.js";
// rischio.js importa a sua volta questo modulo: va bene, perché sezioneRischio si usa solo al clic, a moduli caricati
import { sezioneRischio } from "./rischio.js";

export let storico = null; // { generato, finestre, regole, navi: { mmsi: scheda } }

// Le righe degli eventi stanno sotto le navi live ma sopra i cavi
mappa.createPane("eventi").style.zIndex = 590;

const SIMBOLI = {
  spoofing: `<svg viewBox="0 0 14 14" width="14" height="14"><path d="M2 2 L12 12 M12 2 L2 12" stroke="#c0392b" stroke-width="3" stroke-linecap="round"/></svg>`,
  buio: `<svg viewBox="0 0 14 14" width="14" height="14"><circle cx="7" cy="7" r="5" fill="#fff" stroke="#17202a" stroke-width="2.5"/><path d="M3.5 10.5 L10.5 3.5" stroke="#17202a" stroke-width="2"/></svg>`,
  rallentamento: `<svg viewBox="0 0 14 14" width="14" height="14"><path d="M7 1 L13 7 L7 13 L1 7 Z" fill="#e67e22" stroke="#fff" stroke-width="1.2"/></svg>`,
  pesca: `<svg viewBox="0 0 14 14" width="14" height="14"><rect x="2" y="2" width="10" height="10" rx="2" fill="#148f77" stroke="#fff" stroke-width="1.2"/></svg>`,
};

function simbolo(tipo) {
  return L.divIcon({ className: "evento", html: SIMBOLI[tipo], iconSize: [14, 14] });
}

export function quando(iso) {
  return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function nomeNave(mmsi, scheda) {
  return scheda?.nome || `MMSI ${mmsi}`;
}

function plurale(n, parola) {
  return `${n} ${parola}${n === 1 ? "" : "s"}`;
}

// Stato dell'evento: chiuso (la nave è tornata alla normalità) o aperto (non sappiamo com'è finita)
function stato(e) {
  return e.chiuso ? ` <span class="stato-evento closed">closed ${quando(e.chiuso_alle)}</span>`
    : ` <span class="stato-evento open">open</span>`;
}

// Riga descrittiva di ogni evento
function descriviSpoofing(e) {
  const motivi = [e.velocita_impossibile && `speed up to ${Math.round(e.v_max)} kn`, e.salto && "position jumps",
    e.su_terra && "reported on land"].filter(Boolean).join(", ");
  return `${quando(e.inizio)}: ${plurale(e.posizioni, "false position")}${e.km ? `, up to ${Math.round(e.km)} km away` : ""} (${motivi})`;
}

function descriviBuio(e) {
  return `${quando(e.inizio)}: AIS silent for ${e.minuti} min while sailing at ${e.v_prima} kn; reappeared ${e.km} km away`;
}

function descriviRallentamento(e) {
  return `${quando(e.ora)}: from ${e.v_prima} to ${e.v_dopo} kn, ${e.d_cavo_m} m from ${e.cavo}`;
}

function descriviPesca(e) {
  return `${quando(e.inizio)}: fishing for ${e.minuti} min within ${e.d_cavo_m} m of ${e.cavo}`;
}

// Sezione "storico" per la scheda di una nave (usata anche dalle navi live)
export function sezioneStorico(mmsi) {
  if (!storico) return "";
  const s = storico.navi[String(mmsi)];
  if (!s || !s.minuti_osservati) {
    return `<div class="storico"><h4>Recorded history</h4><p class="tenue">Not seen in our recordings.</p></div>`;
  }
  const ore = s.minuti_osservati >= 90 ? `${(s.minuti_osservati / 60).toFixed(1)} h` : `${s.minuti_osservati} min`;
  const blocchi = [
    ["spoofing", "Spoofing (false positions)", descriviSpoofing],
    ["buio", "Dark periods (AIS off)", descriviBuio],
    ["rallentamenti", "Slowdowns over cables", descriviRallentamento],
    ["pesca", "Fishing over cables (operational risk)", descriviPesca],
  ]
    .filter(([chiave]) => s[chiave]?.length)
    .map(([chiave, titolo, descrivi]) => `<div class="gruppo ${chiave}"><strong>${titolo}: ${s[chiave].length}</strong>
      <ul>${s[chiave].slice(0, 4).map((e) => `<li>${descrivi(e)}${stato(e)}</li>`).join("")}${s[chiave].length > 4 ? `<li>…and ${s[chiave].length - 4} more</li>` : ""}</ul></div>`)
    .join("");
  return `<div class="storico"><h4>Recorded history</h4>
    <p class="tenue">Observed for ${ore} in our recordings.</p>
    ${blocchi || `<p class="nessuna">No anomalies recorded.</p>`}</div>`;
}

function schedaEvento(mmsi) {
  const s = storico.navi[String(mmsi)];
  const righe = [s.tipo && ais.tipoNave(s.tipo), s.lunghezza && `${s.lunghezza} m`, s.imo && `IMO ${s.imo}`]
    .filter(Boolean).join(" · ");
  return `<div class="scheda-nave"><h3>${nomeNave(mmsi, s)}</h3><p class="tenue">MMSI ${mmsi}${righe ? ` · ${righe}` : ""}</p>${sezioneRischio(mmsi)}${sezioneStorico(mmsi)}</div>`;
}

function disegnaEventi() {
  const livello = L.layerGroup();
  const conta = { spoofing: 0, buio: 0, rallentamento: 0, pesca: 0 };
  for (const [mmsi, s] of Object.entries(storico.navi)) {
    const nome = nomeNave(mmsi, s);
    const aggiungi = (latlng, tipo, testo) => {
      L.marker(latlng, { icon: simbolo(tipo), pane: "eventi", keyboard: false })
        .bindTooltip(`<strong>${nome}</strong><br>${testo}`, { direction: "top", offset: [0, -6] })
        .bindPopup(() => schedaEvento(mmsi), { maxWidth: 320 })
        .addTo(livello);
      conta[tipo]++;
    };
    for (const e of s.spoofing ?? []) {
      if (e.km > 1) {
        L.polyline([[e.lat_vera, e.lon_vera], [e.lat_falsa, e.lon_falsa]],
          { color: "#c0392b", weight: 1, opacity: 0.35, dashArray: "4 4", pane: "eventi", interactive: false }).addTo(livello);
      }
      aggiungi([e.lat_falsa, e.lon_falsa], "spoofing", descriviSpoofing(e));
    }
    for (const e of s.buio ?? []) {
      L.polyline([[e.lat_inizio, e.lon_inizio], [e.lat_fine, e.lon_fine]],
        { color: "#17202a", weight: 1.5, opacity: 0.6, dashArray: "2 4", pane: "eventi", interactive: false }).addTo(livello);
      aggiungi([e.lat_inizio, e.lon_inizio], "buio", descriviBuio(e));
    }
    for (const e of s.rallentamenti ?? []) {
      aggiungi([e.lat, e.lon], "rallentamento", descriviRallentamento(e));
    }
    for (const e of s.pesca ?? []) {
      aggiungi([e.lat, e.lon], "pesca", descriviPesca(e));
    }
  }
  return { livello, conta };
}

function riepilogo(conta) {
  const f = storico.finestre;
  const ore = f.reduce((somma, x) => somma + x.minuti, 0) / 60;
  const navi = (chiave) => Object.values(storico.navi).filter((s) => s[chiave]?.length).length;
  const giorni = `${quando(f[0].inizio).split(",")[0]} – ${quando(f[f.length - 1].fine).split(",")[0]}`;
  document.getElementById("riepilogo-storico").innerHTML = `
    <h3>Recorded history</h3>
    <p class="tenue">${ore.toFixed(1)} h of Finnish AIS recorded in ${f.length} windows (${giorni}).</p>
    <ul class="conteggi">
      <li><span class="simbolo">${SIMBOLI.spoofing}</span> ${plurale(conta.spoofing, "spoofing episode")} (${plurale(navi("spoofing"), "vessel")})</li>
      <li><span class="simbolo">${SIMBOLI.buio}</span> ${plurale(conta.buio, "dark period")} (${plurale(navi("buio"), "vessel")})</li>
      <li><span class="simbolo">${SIMBOLI.rallentamento}</span> ${plurale(conta.rallentamento, "slowdown")} over cables (${plurale(navi("rallentamenti"), "vessel")})</li>
      <li><span class="simbolo">${SIMBOLI.pesca}</span> ${plurale(conta.pesca, "fishing event")} over cables (${plurale(navi("pesca"), "vessel")})</li>
    </ul>`;
}

export async function caricaStorico() {
  const r = await fetch("dati/storico_navi.json");
  if (!r.ok) throw new Error(`storico_navi.json: HTTP ${r.status}`);
  storico = await r.json();
  const { livello, conta } = disegnaEventi();
  livello.addTo(mappa);
  pannelloLivelli.addOverlay(livello, "Recorded events (history)");
  voceLegenda(`<div><span class="simbolo">${SIMBOLI.spoofing}</span> Spoofing: false position</div>
    <div><span class="simbolo">${SIMBOLI.buio}</span> Dark: AIS switched off</div>
    <div><span class="simbolo">${SIMBOLI.rallentamento}</span> Slowdown over a cable</div>
    <div><span class="simbolo">${SIMBOLI.pesca}</span> Fishing over a cable</div>`);
  riepilogo(conta);
}
