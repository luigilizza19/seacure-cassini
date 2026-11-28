// Mappa live: clic su un cavo → "Cable cut? Who could have cut it". Classifica le navi live passate vicino al cavo
// (js/sospetti.js) con le posizioni viste da quando la pagina è aperta e il punteggio della scala di rischio.

import { mappa } from "./mappa.js";
import * as ais from "./ais.js";
import { navi, infoNave, eLive, apriNave } from "./live.js";
import { rischioDi, NOMI_LIVELLO } from "./rischio.js";
import { lineeCavo, nomeCavo, STILI } from "./cavi.js";
import { classificaSospetti, mostraSospetti } from "./sospetti.js";

const aperturaPagina = Date.now();

// Tipi AIS che rallentano o si fermano per mestiere (come nella regola del rallentamento, notebook 02): vela, diporto,
// alta velocità, pilotine, soccorso, rimorchiatori, servizio porto, forze dell'ordine, passeggeri
const PER_MESTIERE = (t) => [36, 37, 50, 51, 52, 53, 55].includes(t) || (t >= 40 && t <= 49) || (t >= 60 && t <= 69);

function naviLive() {
  return [...navi].map(([mmsi, n]) => {
    const info = infoNave(mmsi);
    const r = rischioDi(mmsi);
    return {
      mmsi,
      nome: ais.pulisci(info.name) || `MMSI ${mmsi}`,
      tipo: ais.tipoNave(info.shipType),
      lunghezza: ais.lunghezza(info),
      punti: n.storia.map(([lat, lon, ms, sog]) => [ms, lat, lon, sog]),
      rischio: r ? { punteggio: r.punteggio, testo: `SeaCure risk score ${r.punteggio}/100 (${NOMI_LIVELLO[r.livello]})` } : null,
      // ormeggiata (stato 5) o di un tipo che rallenta per mestiere: contano solo il passaggio e l'ora, non le soste
      soloPassaggio: n.pos.navStat === 5 || PER_MESTIERE(info.shipType),
    };
  });
}

function classifica(contenitore, tratto, popup) {
  const p = tratto.properties;
  const nome = nomeCavo(p);
  // un cavo con nome è fatto di più tratti: si usano tutti; senza nome, il tratto cliccato
  const linee = p.nome ? lineeCavo(p.nome) : lineeCavo(tratto);
  const oraGuasto = Date.now();
  const risultati = classificaSospetti({ linee, oraGuasto, navi: naviLive() });
  const minuti = Math.round((oraGuasto - aperturaPagina) / 60_000);
  mostraSospetti(contenitore, risultati, {
    cavo: nome, oraGuasto,
    // nave sulla mappa live: si apre la sua scheda; altrimenti il segno nel punto più vicino al cavo
    apri: (mmsi) => (eLive(mmsi) ? (apriNave(mmsi), true) : false),
    nota: `Live: tracks seen since this page was opened (${minuti} min ago) plus each vessel's last position. Click a vessel to find it.`,
  });
  // Il popup è cresciuto: si ricalcola e la mappa si sposta perché si veda tutto
  popup.update();
}

export function avviaTaglio() {
  document.addEventListener("cavo-cliccato", ({ detail: { tratto, latlng } }) => {
    const p = tratto.properties;
    const box = document.createElement("div");
    box.className = "scheda-nave";
    box.innerHTML = `<h3>${nomeCavo(p)}</h3>
      <p class="piccolo tenue">${(STILI[p.tipo] ?? STILI.telecom).nome}${p.km ? ` · ${p.km} km` : ""}</p>
      <button type="button" class="mostra">Cable cut now? Who could have done it</button>
      <div class="risultato-taglio"></div>`;
    const popup = L.popup({ maxWidth: 360, maxHeight: 380, className: "popup-taglio" }).setLatLng(latlng).setContent(box);
    box.querySelector("button").addEventListener("click", (e) => {
      // Il pulsante si nasconde, non si toglie: se sparisse dal documento durante il clic, Leaflet non capirebbe
      // più che il clic viene dal popup, lo tratterebbe come un clic sulla mappa e chiuderebbe il popup
      L.DomEvent.stopPropagation(e);
      e.currentTarget.hidden = true;
      classifica(box.querySelector(".risultato-taglio"), tratto, popup);
    });
    popup.openOn(mappa);
  });
}
