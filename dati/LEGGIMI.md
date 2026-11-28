# Dati di partenza

Qui vanno i dati grezzi che la pipeline legge. La webapp non li usa direttamente: usa i file che la pipeline
prepara in `webapp/dati/`.

| Cartella | Cosa contiene | Da dove arriva |
| --- | --- | --- |
| `ais_finlandia/` | AIS finlandese registrato (parquet): prove del 22/11 dal portatile e registratore su GitHub Actions fino a sabato 28 mattina; più l'anagrafica delle navi. I file nuovi si aggiungono qui e si riesegue `02_storico_navi.ipynb` (i doppioni si tolgono da soli) | registratore su GitHub Actions (repository `registratore-ais`) |
| `terra/` | terraferma di Natural Earth 10m (`ne_10m_land.zip`) | naturalearthdata.com, pubblico dominio |
| `bornholm/` | AIS danese storico del 15/11/2026 intorno a Bornholm (lon 14,0–15,2, lat 55,0–55,6), tutto il giorno | archivio AIS danese (Danish Maritime Authority) |
| `sanzioni/` | sottoinsieme marittimo di OpenSanctions: navi sanzionate, flotta ombra, fermate in porto | opensanctions.org, CC BY-NC (uso non commerciale) |
| `cavi/` | rotte di cavi e condotte | OpenStreetMap (Overpass) |
| `sentinel1/` | ritagli delle immagini radar (`.tif`, non vanno su GitHub) | Copernicus Data Space (openEO) |

I file parquet pesano pochi MB e restano nel repository; le immagini `.tif` no.
