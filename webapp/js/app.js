// SeaCure, webapp: punto di partenza.
// Passo 1: mappa di base e pannello con le schede. Passo 2: navi AIS finlandesi in tempo reale.
// Passo 3: cavi e condotte sottomarine. Passo 4: storico delle navi dalle registrazioni.
// Passo 5: passaggi di Sentinel-1, radar contro AIS. Passo 6: punteggio di rischio e classifica.
// In più: ricevitore GNSS dichiarato e zone di interferenza GNSS stimate dall'AIS (notebook 06), caso Eagle S
// (notebook 07) e "chi può aver tagliato questo cavo?" (js/sospetti.js).

import "./mappa.js";
import { avviaLive, apriNave, eLive, ridisegna } from "./live.js";
import { caricaCavi } from "./cavi.js";
import { caricaStorico } from "./storico.js";
import { caricaPassaggi } from "./passaggi.js";
import { caricaRischio, impostaAzioni } from "./rischio.js";
import { apriBornholm, chiudiBornholm } from "./bornholm.js";
import { avviaRicevitori } from "./ricevitori.js";
import { caricaInterferenze } from "./interferenze.js";
import { apriEagle, chiudiEagle } from "./eagles.js";
import { avviaTaglio } from "./taglio.js";
import { togliSegno } from "./sospetti.js";

// Schede del pannello laterale
const pulsanti = document.querySelectorAll("[data-scheda]");
pulsanti.forEach((p) => p.addEventListener("click", () => mostraScheda(p.dataset.scheda)));

function mostraScheda(nome) {
  pulsanti.forEach((p) => p.setAttribute("aria-selected", String(p.dataset.scheda === nome)));
  document.querySelectorAll(".scheda").forEach((s) => {
    s.hidden = s.id !== `scheda-${nome}`;
  });
  togliSegno(); // il segno di "Who could have cut..." appartiene alla scheda che si lascia
  // L'esempio di Bornholm porta la mappa sullo stretto; uscendo dalla scheda il replay si ferma
  if (nome === "bornholm") apriBornholm().catch((errore) => console.error("Bornholm:", errore));
  else chiudiBornholm();
  // Il caso Eagle S è nelle stesse acque delle navi live di oggi: spegne i livelli di oggi finché la scheda è aperta
  if (nome === "eagles") apriEagle().catch((errore) => console.error("Eagle S:", errore));
  else chiudiEagle();
}

// La classifica del rischio apre le navi live sulla mappa
impostaAzioni({ eLive, apri: apriNave });

caricaCavi().catch((errore) => console.error("Cavi:", errore));
caricaStorico()
  .then(() => caricaRischio()) // il rischio usa lo storico per trovare l'ultimo luogo delle navi non live
  .then(() => ridisegna())     // le navi live prendono il colore del loro livello di rischio
  .catch((errore) => console.error("Storico e rischio:", errore));
caricaPassaggi().catch((errore) => console.error("Passaggi:", errore));
avviaLive(document.getElementById("stato"));
avviaRicevitori(); // livello "GNSS receiver", spento all'apertura
caricaInterferenze().catch((errore) => console.error("Interferenze GNSS:", errore)); // livello spento all'apertura
avviaTaglio(); // clic su un cavo: "Cable cut now? Who could have done it"
