// SeaCure webapp: entry point.
// Step 1: base map and side panel with tabs. Step 2: live Finnish AIS ships.
// Step 3: subsea cables and pipelines. Step 4: vessel history from the recordings.
// Step 5: Sentinel-1 passes, radar against AIS. Step 6: risk score and ranking.
// Plus: declared GNSS receiver and GNSS interference zones estimated from AIS (notebook 06), the Eagle S case
// (notebook 07) and "Who could have cut this cable?" (js/suspects.js).

import "./map.js";
import { startLive, openShip, isLive, redraw } from "./live.js";
import { loadCables } from "./cables.js";
import { loadHistory } from "./history.js";
import { loadPasses } from "./passes.js";
import { loadRisk, setActions } from "./risk.js";
import { openBornholm, closeBornholm } from "./bornholm.js";
import { startReceivers } from "./receivers.js";
import { loadInterference } from "./interference.js";
import { openEagleS, closeEagleS } from "./eagle_s.js";
import { startCableCut } from "./cable_cut.js";
import { clearMark } from "./suspects.js";

// Tabs of the side panel
const buttons = document.querySelectorAll("[data-tab]");
buttons.forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

function showTab(name) {
  buttons.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  document.querySelectorAll(".tab").forEach((t) => {
    t.hidden = t.id !== `tab-${name}`;
  });
  clearMark(); // the "Who could have cut..." mark belongs to the tab being left
  // The Bornholm example moves the map to the strait; leaving the tab stops the replay
  if (name === "bornholm") openBornholm().catch((error) => console.error("Bornholm:", error));
  else closeBornholm();
  // The Eagle S case is in the same waters as today's live ships: it hides today's layers while its tab is open
  if (name === "eagle-s") openEagleS().catch((error) => console.error("Eagle S:", error));
  else closeEagleS();
}

// The risk ranking opens live ships on the map
setActions({ isLive, open: openShip });

loadCables().catch((error) => console.error("Cables:", error));
loadHistory()
  .then(() => loadRisk()) // the risk ranking uses the history to find the last place of ships that are not live
  .then(() => redraw())   // live ships take the colour of their risk level
  .catch((error) => console.error("History and risk:", error));
loadPasses().catch((error) => console.error("Passes:", error));
startLive(document.getElementById("status"));
startReceivers(); // "GNSS receiver" layer, off when the page opens
loadInterference().catch((error) => console.error("GNSS interference:", error)); // layer off when the page opens
startCableCut(); // click on a cable: "Cable cut now? Who could have done it"
