// Mappa di base condivisa da tutti i livelli (navi live, cavi, passaggi Sentinel-1...).

// Vista iniziale sulle acque coperte dall'AIS finlandese (Golfo di Finlandia, Arcipelago, Botnia)
export const mappa = L.map("mappa", { zoomControl: true }).setView([60.2, 23.0], 6);

// Fondo grigio chiaro di Esri: le navi e i cavi colorati risaltano (CARTO ora chiede una chiave API)
L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
  attribution: "Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
  maxZoom: 16,
}).addTo(mappa);

L.control.scale({ imperial: false }).addTo(mappa);

// Pannello per accendere e spegnere i livelli (chiuso su schermi piccoli)
export const pannelloLivelli = L.control
  .layers(null, null, { position: "topright", collapsed: window.innerWidth < 800 })
  .addTo(mappa);

// Registro dei livelli per nome: il caso Eagle S (stesse acque delle navi live di oggi) spegne per un po' i livelli
// di oggi e poi li riaccende come li aveva trovati
const registro = new Map();
const aggiungiAlPannello = pannelloLivelli.addOverlay.bind(pannelloLivelli);
pannelloLivelli.addOverlay = (livello, nome) => {
  registro.set(nome, livello);
  return aggiungiAlPannello(livello, nome);
};

export function nascondiLivelli(nomi) {
  const spenti = nomi.map((n) => registro.get(n)).filter((l) => l && mappa.hasLayer(l));
  spenti.forEach((l) => mappa.removeLayer(l));
  return spenti;
}

export function ripristinaLivelli(livelli) {
  livelli.forEach((l) => { if (!mappa.hasLayer(l)) l.addTo(mappa); });
}

// Legenda unica, richiudibile con un clic sul titolo: ogni livello aggiunge la sua voce
const legenda = L.control({ position: "bottomleft" });
let corpoLegenda = null;
legenda.onAdd = () => {
  const box = L.DomUtil.create("div", "legenda");
  if (window.innerWidth < 800) box.classList.add("chiusa");
  const titolo = L.DomUtil.create("button", "titolo-legenda", box);
  titolo.type = "button";
  titolo.textContent = "Legend";
  titolo.addEventListener("click", () => box.classList.toggle("chiusa"));
  corpoLegenda = L.DomUtil.create("div", "corpo-legenda", box);
  L.DomEvent.disableClickPropagation(box);
  L.DomEvent.disableScrollPropagation(box);
  return box;
};
legenda.addTo(mappa);

export function voceLegenda(html) {
  const voce = L.DomUtil.create("div", "voce-legenda", corpoLegenda);
  voce.innerHTML = html;
}
