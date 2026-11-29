// SeaCure webapp: entry point. Four views, chosen at the top:
// - Overview (the main one): live ships coloured by risk, cables, recorded events, the featured Sentinel-1 pass,
//   and the risk ranking in the panel;
// - Satellite passes: the Sentinel-1 pass with a dark vessel, radar against AIS;
// - Cables: for cable operators, a cable, the ships near it and "Who could have cut it";
// - Case studies: the Bornholm replay and the Eagle S case.
// The side panel opens and closes with one click, to see the whole map. The address in the browser follows the view
// (#overview, #passes/<pass>, #cables/<cable>, #cases/<case>): a link opens exactly what was on screen.

import { map, showOnly, LAYERS } from "./map.js";
import { startLive, openShip, isLive, redraw } from "./live.js";
import { loadCables } from "./cables.js";
import { loadHistory } from "./history.js";
import { loadPasses, featuredPass, focusPass, showPass, shownPassId } from "./passes.js";
import { loadRisk, setActions } from "./risk.js";
import { openBornholm, closeBornholm } from "./bornholm.js";
import { startReceivers } from "./receivers.js";
import { loadInterference } from "./interference.js";
import { openEagleS, closeEagleS } from "./eagle_s.js";
import { startCablesView, openCablesView, closeCablesView, selectCable, selectedCableName } from "./cables_view.js";
import { clearMark } from "./suspects.js";
import { startAlarms } from "./alarms.js";
import "./evidence.js"; // the "Evidence file" buttons

const HOME = { center: [60.2, 23.0], zoom: 6 };

// What each view shows: its layers, where the map goes the first time, what to do on entering and leaving
const VIEWS = {
  overview: { layers: [LAYERS.live, LAYERS.cables, LAYERS.events, LAYERS.passes, LAYERS.alarms], first: () => map.setView(HOME.center, HOME.zoom) },
  passes: { layers: [LAYERS.cables, LAYERS.passes], first: focusPass },
  cables: { layers: [LAYERS.live, LAYERS.cables], first: () => map.setView([59.9, 23.5], 7), enter: openCablesView, leave: closeCablesView },
  cases: { layers: [], enter: () => openCase(currentCase), leave: closeCases },
};

let current = null;
let currentCase = "bornholm";
const saved = {}; // map position of each view, restored when coming back to it

const viewButtons = document.querySelectorAll("[data-view]");
viewButtons.forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));

function showView(name) {
  if (name === current) return;
  if (current) {
    saved[current] = { center: map.getCenter(), zoom: map.getZoom() };
    VIEWS[current].leave?.();
  }
  map.closePopup();
  clearMark();
  current = name;
  viewButtons.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === name)));
  document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== `view-${name}`; });
  showOnly(VIEWS[name].layers);
  if (name !== "cases") {
    if (saved[name]) map.setView(saved[name].center, saved[name].zoom, { animate: false });
    else VIEWS[name].first?.();
  }
  VIEWS[name].enter?.();
  updateAddress();
}

// ---------- the address follows the view ----------

function updateAddress() {
  let hash = `#${current}`;
  if (current === "passes" && shownPassId() && shownPassId() !== featuredPass()?.pass.id) hash += `/${shownPassId()}`;
  if (current === "cables" && selectedCableName()) hash += `/${encodeURIComponent(selectedCableName())}`;
  if (current === "cases") hash += `/${currentCase}`;
  if (location.hash !== hash) history.replaceState(null, "", hash);
}
document.addEventListener("view-state", updateAddress);
// A link pasted into the address bar of an open page changes only the #...: open it as a fresh page
window.addEventListener("hashchange", () => location.reload());

// Reads an address like #cables/C-Lion%201 when the page opens
const [startView, startItem] = location.hash.slice(1).split("/").map((x) => decodeURIComponent(x ?? ""));
if (startView === "cases" && ["bornholm", "eagle-s"].includes(startItem)) currentCase = startItem;
document.addEventListener("cables-loaded", () => { if (startView === "cables" && startItem && current === "cables") selectCable(startItem); });

document.getElementById("copy-link").addEventListener("click", async (e) => {
  updateAddress();
  try {
    await navigator.clipboard.writeText(location.href);
    e.target.textContent = "Link copied";
  } catch {
    e.target.textContent = "Copy it from the address bar";
  }
  setTimeout(() => { e.target.textContent = "Copy link"; }, 2000);
});

// ---------- case studies ----------

const caseButtons = document.querySelectorAll("[data-case]");
caseButtons.forEach((b) => b.addEventListener("click", () => openCase(b.dataset.case)));

function openCase(name) {
  currentCase = name;
  if (current === "cases") updateAddress();
  caseButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.case === name)));
  document.querySelectorAll(".case").forEach((c) => { c.hidden = c.id !== `case-${name}`; });
  if (name === "bornholm") {
    closeEagleS();
    openBornholm().catch((error) => console.error("Bornholm:", error));
  } else {
    closeBornholm();
    openEagleS().catch((error) => console.error("Eagle S:", error));
  }
}

function closeCases() {
  closeBornholm();
  closeEagleS();
}

// ---------- the side panel: one click hides it and leaves the whole map ----------

const toggle = document.getElementById("panel-toggle");

function setPanel(open) {
  document.body.classList.toggle("panel-closed", !open);
  toggle.textContent = open ? "›" : "‹ Panel";
  toggle.title = open ? "Hide the panel and see the whole map" : "Show the panel";
  toggle.setAttribute("aria-expanded", String(open));
  map.invalidateSize();
}
toggle.addEventListener("click", () => setPanel(document.body.classList.contains("panel-closed")));

// ---------- links between the views ----------

// A cable clicked on the map opens in the Cables view (the case studies keep their own map)
document.addEventListener("cable-clicked", ({ detail: { segment } }) => {
  if (current === "cases") return;
  if (current !== "cables") showView("cables");
  selectCable(segment.properties.name || segment);
  setPanel(true);
});

// Overview: the alert of the latest dark vessel leads to the Satellite passes view
function renderAlert() {
  const box = document.getElementById("overview-alert");
  const f = featuredPass();
  if (!f?.dark.length) { box.innerHTML = ""; return; }
  const d = f.dark[0];
  const when = new Date(f.pass.time);
  const date = when.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  box.innerHTML = `<button type="button" class="alert-card">
      <span class="eyebrow">SENTINEL-1 · ${date.toUpperCase()} · ${f.pass.time.slice(11, 16)} UTC</span>
      <strong>Dark vessel detected.</strong> A ship seen by the radar with no AIS signal${
        d.nearest_cable ? `, ${d.nearest_cable_km} km from ${d.nearest_cable}` : ""}${
        d.nearest_ais_km ? `; the nearest AIS vessel was ${d.nearest_ais_km} km away` : ""}.
      <span class="go">See it on the map →</span>
    </button>`;
  box.querySelector("button").addEventListener("click", () => showView("passes"));
}
document.addEventListener("passes-loaded", () => {
  renderAlert();
  if (current === "passes" && startView === "passes" && startItem) showPass(startItem, true);
  else if (current === "passes" && !saved.passes) focusPass();
});

// The risk ranking opens live ships on the map
setActions({ isLive, open: openShip });

showView(VIEWS[startView] ? startView : "overview");
loadCables().catch((error) => console.error("Cables:", error));
loadHistory()
  .then(() => loadRisk()) // the risk ranking uses the history to find the last place of ships that are not live
  .then(() => redraw())   // live ships take the colour of their risk level
  .catch((error) => console.error("History and risk:", error));
loadPasses().catch((error) => console.error("Passes:", error));
startLive(document.getElementById("status"));
startReceivers(); // "GNSS receiver" layer, off when the page opens
loadInterference().catch((error) => console.error("GNSS interference:", error)); // layer off when the page opens
startCablesView();
startAlarms().catch((error) => console.error("Alarms:", error));
