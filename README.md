# SeaCure

**Early warning for subsea cables, from space.** SeaCure watches the ships around the Baltic Sea's power and data
cables. It combines live AIS ship tracks with free **Copernicus Sentinel-1** radar images and GNSS checks to flag
ships that slow down over a cable, switch off their transponder or report fake positions, so that authorities can
act while the anchor is still in the water.

Built at the CASSINI Hackathon (Turin, 27–29 November 2026) for **Challenge #3: Countering transnational crime and
terrorism with space data**.

## Why

On 25 December 2024 the Estlink 2 power link between Finland and Estonia failed at 10:26 UTC; three telecom cables
were damaged the same day. Finnish police found an anchor drag mark almost 100 km long behind the tanker Eagle S, a
ship of the shadow fleet that moves sanctioned oil. The cable itself raised the alarm, after it was cut. Today
nobody watches the ships over the cables in time; the ones who do are closed commercial platforms or the military.

## What the webapp shows

Four views, chosen at the top. The side panel opens and closes with one click, to see the whole map.

- **Overview** (the main view): Finnish AIS ships in real time (Digitraffic) over the routes of subsea cables and
  pipelines (OpenStreetMap). Every ship is coloured by its **risk score**, from 0 to 100 with its reasons: slowdowns
  over cables (the signature of a dragging anchor), spoofing (impossible positions), AIS switched off (dark ship),
  fishing over cables, the Sentinel-1 radar check and the sanctions lists (as context, not as an alarm; ships on
  sanctions or shadow-fleet lists have a purple outline). Points fade over time. **Live alarms**: the slowdown rule
  runs in the browser on the live ships. An alert card leads to the latest dark vessel found by the radar. Optional layers: **GNSS interference** (areas of likely jamming and spoofing,
  estimated from how each ship's AIS messages change over time, window by window and live) and the **GNSS receiver**
  each ship declares (only a Galileo receiver can check Galileo OSNMA authentication).
- **Satellite passes:** the record of the Sentinel-1 passes, each radar image compared with the AIS, and the passes of
  91 other radar satellites over the same areas (ICEYE, Capella, Umbra, RADARSAT, COSMO-SkyMed...), with a provider filter. A **dark vessel** (seen by the radar, no AIS)
  is shown with a close-up at full radar resolution, the distance to the nearest AIS ship at the image time and to
  the nearest cable.
- **Cables:** for cable operators. Pick a cable: it is highlighted, with the live ships near it now; if it fails,
  **"Who could have cut it?"** ranks the ships that passed near it before the failure, now or at a chosen moment of
  our recordings, with the evidence for each (proximity, timing, slowdown, stop, gaps in the track, risk history).
  Click a ship to isolate it with its track and download its **evidence file**. **Watch** a cable to log every ship
  entering and leaving its 3 km band.
- **Case studies:** the **Bornholm** replay (a real night of 15 Nov 2026, Danish AIS, with a simulated anchor drag over
  C-Lion 1) and the **Eagle S** case (the real AIS track of 25 Dec 2024 replayed with SeaCure's rules).

## Results so far

| Test | Result |
| --- | --- |
| Bornholm, real night of 15 Nov 2026 (03:00–05:00 UTC) | 51 cable crossings by 22 ships at steady speed, a sanctioned tanker included: **0 alarms** |
| Bornholm, simulated anchor drag (real track slowed by 2.5 kn over C-Lion 1) | **alarm 2.5 minutes** after the slowdown began |
| Sentinel-1 vs AIS, Bornholm 15 Nov 05:15 UTC | **8 of 8** ships confirmed, 0 dark ships |
| Sentinel-1 vs AIS, Saturday 28 Nov (Bothnian Sea and Northern Baltic, two passes) | monitored: no dark vessel found |
| Sentinel-1 vs AIS, Sunday 29 Nov 04:58 UTC (Northern Baltic, C-Lion 1 area) | **1 dark vessel**: a ship-size radar echo in the shipping lane with no AIS; the nearest AIS ship was 13.9 km away at the image time; 19.5 km from C-Lion 1. Flagged for a check, not an accusation |
| Finnish AIS recorded around the passes (22–29 Nov) | 401,216 positions of 1,452 ships in 12.7 hours; 117 spoofing episodes of 60 ships; 12 dark periods; 14 slowdowns over cables |
| GNSS interference | hot spot in the eastern Gulf of Finland (Kotka–Vyborg) in 6 of 6 recording windows |
| Eagle S, 25 Dec 2024 | its track has a 55-minute gap exactly while it crosses Estlink 2 (estimated 10:23–10:27, failure at 10:26); alarm at 10:51 when AIS resumes; for the rest of the day it sails at about 7.6 kn instead of 11.9 |

## How to open it

**Do not open `index.html` by double-clicking it:** the browser then blocks the data files and only the live ships
show. A small local server is needed (Python is enough):

- **Windows:** double-click `open_webapp.bat` in the repository folder. A black window (the server) opens, then the
  browser at http://localhost:8792. Keep the black window open while using the webapp.
- **Mac:** double-click `open_webapp.command` (or run `./open_webapp.command` in a terminal; the same on Linux).
- **By hand**, from the repository folder:

  ```bash
  python -m http.server 8792 --directory webapp
  ```

  then open http://localhost:8792 in the browser.

If an old version shows after an update: Ctrl+F5 (Mac: Cmd+Shift+R).

The webapp is a static HTML page with no server of its own: live positions come from the browser straight from
Digitraffic (Fintraffic); historical data are JSON files prepared by the notebooks.

## Structure

| Folder | Content |
| --- | --- |
| `webapp/` | the page (HTML, CSS, JavaScript with Leaflet) and, in `webapp/data/`, the JSON files it loads |
| `pipeline/` | Python notebooks that read the raw data and prepare the files for the webapp |
| `guide/` | `webapp.ipynb`: how the webapp works, file by file, with the real JavaScript code read from the files |
| `data/` | raw data: recorded AIS, cables, sanctions lists, Sentinel-1 crops (see `data/README.md`) |

The pipeline is made of **Jupyter notebooks** in `pipeline/`, numbered in the order they run. Each notebook explains
step by step what it does and is saved with its outputs, so it can be read on GitHub without running it.

```bash
pip install -r pipeline/requirements.txt
jupyter lab pipeline
```

To re-run one without opening it: `jupyter nbconvert --to notebook --execute --inplace pipeline/01_cables.ipynb`.

| Notebook | What it prepares |
| --- | --- |
| `01_cables.ipynb` | subsea cables and pipelines of the Baltic from OpenStreetMap → `webapp/data/cables.geojson` |
| `02_vessel_history.ipynb` | from the AIS recordings: spoofing episodes, dark ships, slowdowns over cables and fishing over cables for every ship, each event closed or open → `webapp/data/vessel_history.json` |
| `03_sentinel1.ipynb` | for each Sentinel-1 pass: radar crop (openEO, needs a Copernicus Data Space login), ships in the radar, matching with the AIS → `webapp/data/passes.json` and images `webapp/data/s1_*.jpg` |
| `04_risk_score.ipynb` | risk score 0–100 for every ship, with its reasons, from the history, the radar and the sanctions lists (as context); points fade over time (faster if the event is closed) → `webapp/data/risk.json` |
| `05_bornholm.ipynb` | Bornholm example: the night of 15/11 with Danish AIS, simulated slowdown of "Vessel A" over C-Lion 1, radar check at 05:15 → `webapp/data/bornholm.json` |
| `06_gnss_interference.ipynb` | areas of likely GNSS jamming or spoofing, estimated by following each ship's AIS messages over time (GNSS lost while sailing, false positions, frozen positions), per recording window and overall → `webapp/data/gnss_interference.json` |
| `07_eagle_s.ipynb` | Eagle S case (25/12/2024): the day's real AIS track with SeaCure's rules; crossings with cables (Estlink 2 in the 09:56–10:51 gap, failure at 10:26 UTC), slowdown and alarm at 10:51 → `webapp/data/eagle_s.json` |
| `08_recorded_tracks.ipynb` | recorded tracks (one position every 2 minutes, encoded polylines) for "Who could have cut it?" at a chosen time → `webapp/data/tracks.json`; the 1 km coastal band ignored by the live alarms → `webapp/data/coast_band.geojson` |
| `09_sar_passes.ipynb` | passes of every radar (SAR) satellite over our areas, computed with SGP4 from public orbital elements (CelesTrak) and checked against the real Sentinel-1 acquisitions (within 6 seconds) → `webapp/data/sar_passes.json` |

## EU space data

- **Copernicus Sentinel-1** GRD radar images (free, day and night, through clouds), found with the STAC catalogue
  and processed with openEO on the Copernicus Data Space Ecosystem: ship detection with an adaptive threshold and
  matching with AIS after correcting the Doppler shift of moving ships.
- **Galileo:** GNSS spoofing and jamming are a real threat in the Baltic. SeaCure detects falsified positions from the
  outside and maps where they happen; it shows which receiver each ship declares, because only a Galileo receiver can
  use OSNMA to reject falsified signals.

## Limits

- Sentinel-1 passes about once a day over a given area: the radar is a spot check; AIS watches all the time. Critical
  areas can add commercial radar on demand.
- A dark ship is not necessarily guilty: a broken transponder or an antenna that is down give the same signal. Every
  alarm comes with its reasons, to be checked by a person.
- OpenStreetMap cable routes are indicative, hence the 3 km band around them.
- The weights of the risk score are a reasoned proposal, to be tuned with real incident data.

## Data sources and licences

- **Finnish live AIS:** Digitraffic, `meri.digitraffic.fi` (Fintraffic, CC BY 4.0)
- **Danish historical AIS:** Danish Maritime Authority
- **Radar images:** Copernicus Sentinel-1 GRD, Copernicus Data Space Ecosystem
- **Cables and pipelines:** © OpenStreetMap contributors (ODbL)
- **Sanctioned ships:** OpenSanctions (CC BY-NC, non-commercial use)
- **Land:** Natural Earth (public domain)
- **Eagle S case:** AIS track of 25/12/2024 provided by the team (`data/eagle_s/`); facts from Fingrid and the Finnish
  police (ERR)

## Team

| Name | Role |
| --- | --- |
| Luigi Lizza | Team leader and technical analyst |
| Giuseppe Barbiera | Software developer |
| Matteo Carbone | Business analyst |
