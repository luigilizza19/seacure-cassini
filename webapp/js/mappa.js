// Mappa di base condivisa da tutti i livelli (navi live, cavi, passaggi Sentinel-1...).

// Vista iniziale sulle acque coperte dall'AIS finlandese (Golfo di Finlandia, Arcipelago, Botnia)
export const mappa = L.map("mappa", { zoomControl: true }).setView([60.2, 23.0], 6);

// Fondo grigio chiaro di Esri: le navi e i cavi colorati risaltano (CARTO ora chiede una chiave API)
L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
  attribution: "Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
  maxZoom: 16,
}).addTo(mappa);

L.control.scale({ imperial: false }).addTo(mappa);
