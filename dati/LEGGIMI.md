# Dati di partenza

Qui vanno i dati grezzi che la pipeline legge. La webapp non li usa direttamente: usa i file che la pipeline
prepara in `webapp/dati/`.

| Cartella | Cosa contiene | Da dove arriva |
| --- | --- | --- |
| `ais_finlandia/` | AIS finlandese registrato intorno ai passaggi Sentinel-1 (parquet, un file per finestra) | registratore su GitHub Actions (repository `registratore-ais`) |
| `bornholm/` | AIS danese storico del 15/11/2026 intorno a Bornholm | archivio AIS danese |
| `cavi/` | rotte di cavi e condotte | OpenStreetMap (Overpass) |
| `sentinel1/` | ritagli delle immagini radar (`.tif`, non vanno su GitHub) | Copernicus Data Space (openEO) |

I file parquet pesano pochi MB e restano nel repository; le immagini `.tif` no.
