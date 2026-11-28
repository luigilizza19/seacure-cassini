# Work plan (Saturday 28 and Sunday 29 November)

Delivery on TAIKAI: **Sunday 29 at 15:00**. Times in Italian time (CET).

**Roles:** Luigi Lizza, team leader and technical analyst (presents the pitch, coordinator towards EUSPA);
Giuseppe Barbiera, software developer; Matteo Carbone, business analyst.

We proceed one step at a time: at the end of each step the webapp opens and shows something new.

| # | Step | What is visible at the end | Status |
| --- | --- | --- | --- |
| 1 | Repository structure | page with the empty map of the Baltic | done |
| 2 | Live map | Finnish AIS ships in real time, with name, type and speed | done |
| 3 | Cables | routes of cables and pipelines (Finland and Bornholm) from OpenStreetMap | done |
| 4 | Vessel history | for each ship: spoofing episodes, AIS gaps, slowdowns over a cable | done, with Saturday evening data (to re-run with Sunday's) |
| 5 | Sentinel-1 passes | log of the passes: footprint, ships seen by the radar, matching with the AIS, dark ships | done for Saturday morning (7 of 7 ships confirmed) and Saturday evening over C-Lion 1 (5 of 5); to re-run for Sunday |
| 6 | Risk score | score 0–100 with its reason; ships coloured on the map and ranking | done (proposed weights); points fade over time; fishing kept apart as operational risk. Re-run before the pitch |
| 7 | Bornholm example | real night of 15/11 replayed, with "Vessel A" slowing down over C-Lion 1 | done: 51 crossings and 0 real alarms, alarm on Vessel A after 2.5 minutes, radar 8 of 8 |
| 7b | GNSS interference | jamming and spoofing zones estimated from AIS (notebook 06): per window, overall and live, with the time control | done: hot spot in the eastern Gulf of Finland (Kotka–Vyborg), seen in 5 of 5 windows. To re-run with Sunday's data |
| 7c | Eagle S case and "who cut the cable?" | real track of 25/12/2024 replayed (notebook 07); ranking of the ships that passed near a cable before the failure, on the live map (click on a cable), at Bornholm and for Eagle S | done: Eagle S crosses Estlink 2 between 10:23 and 10:27 (failure at 10:26), alarm at 10:51; at Bornholm Vessel A is first |
| 8 | Weekend data and delivery | Saturday evening and Sunday morning passes; everything in English, public repository | Saturday evening done; whole repository translated into English (28/11 night); Sunday morning, public repository and TAIKAI still to do |

## Pitch and delivery (Sunday 29)

- **Pitch:** in English, **3 minutes**, presented by Luigi. Slides and speech ready (in the preparation repository).
- **Slides:** 7 at most.
- **Demo video** of the webapp (optional, to upload on TAIKAI): screen recording.
- **Judging criteria** (official rules, section 4.5), 0–5 points each: relevance to the challenge (also the
  tie-breaker), innovation and value for users, quality of the team.
- Before making the repository public: check that there are no local working files or folders.

## Sentinel-1 passes and AIS recordings

| Pass | AIS recording (GitHub Actions) | Image available around |
| --- | --- | --- |
| Sat 28/11 06:04, orbit 22 | done (126,530 positions, 838 ships) | 07:26 (published) |
| Sat 28/11 17:20, orbit 29 | done (both jobs, no missing minute around the pass) | 18:30 (published, processed) |
| Sun 29/11 05:56, orbit 124 | starts at 02:17 and 03:17, ends at 06:56 | 07:10, but it can be late until noon |

Sunday: if the image is not there by 11:30, Saturday evening's is used.

### Sunday morning steps

1. In `registratore-ais/` (the recorder repository): `python scarica.py 2026-11-29`.
2. `unito/ais_2026-11-29.parquet` already contains every earlier recording: it replaces
   `data/ais_finland/recorder_until_2026-11-28_evening.parquet` (`git rm` the old one) as
   `data/ais_finland/recorder_until_2026-11-29_morning.parquet`; copy `unito/anagrafica.parquet` to
   `data/ais_finland/vessels_2026-11-29.parquet`.
3. Re-run, in order: `02_vessel_history`, `03_sentinel1`, `04_risk_score`, `06_gnss_interference`.
4. Update the numbers in the slides, the speech, the README and the TAIKAI texts.

## What we already know (from the tests in the `seacure` repository)

- **Slowdown over a cable:** a drop of at least 2 knots compared with the previous half hour, for 5 minutes, within
  3 km of a cable, outside the 1 km coastal band. At Bornholm: 1–6 alarms a day, once pilot boats and fast ferries
  are left out. Eagle S lost only "a couple of knots" while dragging its anchor.
- **Spoofing:** positions on land or impossible speeds (above 50 knots; 102.3 means "not available"). 10–14 ships bound
  for Russian ports appeared at the same point inland in Russia (57.67°N 32.52°E): intermittent but recurring.
- **Radar against AIS:** adaptive threshold, blobs merged within 100 m, peak above 0 dB, land mask with a 1 km band,
  Doppler correction (about 115 m per m/s), matching within 600 m. The moment to use is that of the frame containing
  the crop, not the time of the pass.
- **Digitraffic:** no history, only the last position of each ship; the first answer holds positions hours old and
  must be filtered by time. It accepts calls directly from the browser.
