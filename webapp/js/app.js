// SeaCure, webapp: punto di partenza.
// Passo 1: mappa di base e pannello con le schede. Passo 2: navi AIS finlandesi in tempo reale.

import "./mappa.js";
import { avviaLive } from "./live.js";

// Schede del pannello laterale
const pulsanti = document.querySelectorAll("[data-scheda]");
pulsanti.forEach((p) => p.addEventListener("click", () => mostraScheda(p.dataset.scheda)));

function mostraScheda(nome) {
  pulsanti.forEach((p) => p.setAttribute("aria-selected", String(p.dataset.scheda === nome)));
  document.querySelectorAll(".scheda").forEach((s) => {
    s.hidden = s.id !== `scheda-${nome}`;
  });
}

avviaLive(document.getElementById("stato"));
