"""Cavi elettrici, cavi dati e condotte sottomarine del Baltico, da OpenStreetMap (Overpass).

Un solo riquadro dalla Finlandia a Bornholm, così i cavi lunghi (C-Lion 1, Nord Stream) compaiono interi.
Uscite:
  dati/cavi/cavi_osm.geojson    risoluzione piena, per la pipeline (distanza delle navi dai cavi)
  webapp/dati/cavi.geojson      semplificato (circa 50 m), per la mappa

Uso: python pipeline/cavi.py
Dati © contributori di OpenStreetMap, licenza ODbL."""
import json
from pathlib import Path

import geopandas as gpd
import requests

RADICE = Path(__file__).resolve().parents[1]
SUD, OVEST, NORD, EST = 54.0, 13.0, 66.0, 30.5  # Bornholm, Baltico centrale, Golfo di Finlandia, Botnia
MIN_KM = 2.0  # tratti più corti: attraversamenti di fiumi, canali e laghi

FILTRO = '["location"~"underwater|submarine"]'
QUERY = f"""
[out:json][timeout:300];
(
  way["power"="cable"]{FILTRO}({SUD},{OVEST},{NORD},{EST});
  way["communication"="line"]{FILTRO}({SUD},{OVEST},{NORD},{EST});
  way["telecom"="line"]{FILTRO}({SUD},{OVEST},{NORD},{EST});
  way["man_made"="pipeline"]{FILTRO}({SUD},{OVEST},{NORD},{EST});
);
out geom tags;
"""
SERVER = ["https://overpass-api.de/api/interpreter",
          "https://overpass.kumi.systems/api/interpreter",
          "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]


def scarica():
    for server in SERVER:
        try:
            r = requests.post(server, data={"data": QUERY}, timeout=320, headers={"User-Agent": "SeaCure-pipeline"})
            if r.status_code == 200 and r.text.lstrip().startswith("{"):
                print("Server:", server)
                return r.json()["elements"]
            print(server, "risposta", r.status_code, r.text[:120].replace("\n", " "))
        except requests.RequestException as e:
            print(server, "errore:", e)
    raise SystemExit("Nessun server Overpass disponibile: riprovare tra qualche minuto.")


def tipo(tag):
    if tag.get("power") == "cable":
        return "power"
    if tag.get("man_made") == "pipeline":
        return "pipeline"
    return "telecom"


righe = []
for e in scarica():
    if len(e.get("geometry", [])) < 2:
        continue
    t = e.get("tags", {})
    righe.append({
        "type": "Feature",
        "geometry": {"type": "LineString", "coordinates": [[p["lon"], p["lat"]] for p in e["geometry"]]},
        "properties": {"osm_id": e["id"], "nome": t.get("name"), "tipo": tipo(t), "operatore": t.get("operator"),
                       "sostanza": t.get("substance"), "tensione": t.get("voltage")},
    })

cavi = gpd.GeoDataFrame.from_features(righe, crs="EPSG:4326")
cavi["km"] = (cavi.to_crs(3035).length / 1000).round(1)
cavi = cavi[cavi.km >= MIN_KM].reset_index(drop=True)

(RADICE / "dati" / "cavi").mkdir(parents=True, exist_ok=True)
cavi.to_file(RADICE / "dati" / "cavi" / "cavi_osm.geojson", driver="GeoJSON")

# Per la mappa: geometrie semplificate e coordinate a 5 decimali (circa 1 m), solo i campi che servono
web = cavi[["nome", "tipo", "operatore", "km", "geometry"]].copy()
web["geometry"] = web.geometry.simplify(0.0005, preserve_topology=False)
dati = json.loads(web.to_json(drop_id=True))
for f in dati["features"]:
    f["geometry"]["coordinates"] = [[round(x, 5), round(y, 5)] for x, y in f["geometry"]["coordinates"]]
    f["properties"] = {k: v for k, v in f["properties"].items() if v is not None}
(RADICE / "webapp" / "dati").mkdir(parents=True, exist_ok=True)
out = RADICE / "webapp" / "dati" / "cavi.geojson"
out.write_text(json.dumps(dati, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

print(cavi.groupby("tipo").agg(tratti=("km", "size"), km=("km", "sum")).round(0).to_string())
print(f"Con nome: {cavi.nome.notna().sum()} tratti su {len(cavi)}")
print(f"Per la mappa: {out.relative_to(RADICE)} ({out.stat().st_size / 1e6:.2f} MB)")
