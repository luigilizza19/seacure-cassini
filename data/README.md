# Source data

The raw data read by the pipeline lives here. The webapp does not use it directly: it uses the files the pipeline
prepares in `webapp/data/`.

| Folder | What it holds | Where it comes from |
| --- | --- | --- |
| `ais_finland/` | Finnish AIS recorded around the Sentinel-1 passes (parquet): tests of 22/11 from a laptop and the GitHub Actions recorder up to Saturday 28/11 evening; plus the ships' static data (`vessels_*.parquet`: name, IMO, type, dimensions). New files are added here and `02_vessel_history.ipynb` is re-run (duplicates are removed automatically) | Digitraffic (Fintraffic), CC BY 4.0, recorded by our GitHub Actions recorder |
| `land/` | Natural Earth 10m land polygons (`ne_10m_land.zip`) | naturalearthdata.com, public domain |
| `bornholm/` | Danish historical AIS of 15/11/2026 around Bornholm (lon 14.0–15.2, lat 55.0–55.6), whole day | Danish Maritime Authority AIS archive |
| `sanctions/` | maritime subset of OpenSanctions: sanctioned ships, shadow fleet, ships detained in port | opensanctions.org, CC BY-NC (non-commercial use) |
| `cables/` | routes of subsea cables and pipelines | OpenStreetMap (Overpass), ODbL |
| `eagle_s/` | AIS track of the tanker Eagle S on 25/12/2024 | AIS tracking service, provided by the team |
| `sentinel1/` | Sentinel-1 radar crops (`.tif`, not on GitHub) | Copernicus Data Space Ecosystem (openEO) |

The parquet files weigh a few MB and stay in the repository; the `.tif` images do not (they are downloaded again by
notebooks 03 and 05).
