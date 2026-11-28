// Base map shared by all layers (live ships, cables, Sentinel-1 passes...).

// Initial view on the waters covered by the Finnish AIS (Gulf of Finland, Archipelago Sea, Gulf of Bothnia)
export const map = L.map("map", { zoomControl: true }).setView([60.2, 23.0], 6);

// Esri light grey basemap: coloured ships and cables stand out (CARTO now asks for an API key)
L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
  attribution: "Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
  maxZoom: 16,
}).addTo(map);

L.control.scale({ imperial: false }).addTo(map);

// Panel to switch layers on and off (collapsed on small screens)
export const layersControl = L.control
  .layers(null, null, { position: "topright", collapsed: window.innerWidth < 800 })
  .addTo(map);

// Registry of layers by name: the Eagle S case (same waters as today's live ships) hides today's layers for a
// while and then switches them back on as it found them
const registry = new Map();
const addToPanel = layersControl.addOverlay.bind(layersControl);
layersControl.addOverlay = (layer, name) => {
  registry.set(name, layer);
  return addToPanel(layer, name);
};

export function hideLayers(names) {
  const hidden = names.map((n) => registry.get(n)).filter((l) => l && map.hasLayer(l));
  hidden.forEach((l) => map.removeLayer(l));
  return hidden;
}

export function restoreLayers(layers) {
  layers.forEach((l) => { if (!map.hasLayer(l)) l.addTo(map); });
}

// A single legend, collapsible with a click on its title: each layer adds its own item
const legend = L.control({ position: "bottomleft" });
let legendBody = null;
legend.onAdd = () => {
  const box = L.DomUtil.create("div", "legend");
  if (window.innerWidth < 800) box.classList.add("collapsed");
  const title = L.DomUtil.create("button", "legend-title", box);
  title.type = "button";
  title.textContent = "Legend";
  title.addEventListener("click", () => box.classList.toggle("collapsed"));
  legendBody = L.DomUtil.create("div", "legend-body", box);
  L.DomEvent.disableClickPropagation(box);
  L.DomEvent.disableScrollPropagation(box);
  return box;
};
legend.addTo(map);

export function legendItem(html) {
  const item = L.DomUtil.create("div", "legend-item", legendBody);
  item.innerHTML = html;
}
