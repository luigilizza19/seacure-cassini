// SeaCure, webapp.
// Passo 1: mappa di base del Baltico e pannello laterale con le schede.
// I passi successivi aggiungono le navi live (Digitraffic), i cavi, i passaggi Sentinel-1 e i punteggi.

const mappa = L.map("mappa", { zoomControl: true }).setView([58.6, 21.0], 5);

// Fondo grigio chiaro di Esri: le navi e i cavi colorati risaltano (CARTO ora chiede una chiave API)
L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
  attribution: "Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
  maxZoom: 16,
}).addTo(mappa);

L.control.scale({ imperial: false }).addTo(mappa);

// Schede del pannello laterale
const pulsanti = document.querySelectorAll("[data-scheda]");
pulsanti.forEach((p) => p.addEventListener("click", () => mostraScheda(p.dataset.scheda)));

function mostraScheda(nome) {
  pulsanti.forEach((p) => p.setAttribute("aria-selected", String(p.dataset.scheda === nome)));
  document.querySelectorAll(".scheda").forEach((s) => {
    s.hidden = s.id !== `scheda-${nome}`;
  });
}
