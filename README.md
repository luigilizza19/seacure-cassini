# SeaCure

Sorveglianza dei cavi sottomarini del Baltico con l'AIS in tempo reale e il radar di Copernicus Sentinel-1.
Progetto per il CASSINI Hackathon (Torino, 27–29 novembre 2026), challenge #3.

La webapp mostra:

- le navi dell'AIS finlandese **in tempo reale** sulla mappa, insieme alle rotte di cavi e condotte;
- il **registro dei passaggi di Sentinel-1**: per ogni immagine radar, quali navi confermano la propria posizione
  AIS e quali sono "buie" (viste dal radar ma senza AIS);
- un **punteggio di rischio** per ogni nave, calcolato dal suo comportamento passato: posizioni falsificate
  (spoofing), periodi senza AIS (nave buia), rallentamenti sopra un cavo;
- un **esempio a Bornholm**: una notte vera rigiocata, con un trascinamento d'ancora simulato sopra C-Lion 1.

## Come si apre

**Non aprire `index.html` con un doppio clic:** così il browser blocca i file di dati e si vedono solo le navi
live, senza cavi, passaggi radar, classifica del rischio ed esempio di Bornholm. Serve un piccolo server locale
(basta Python):

- **Windows:** doppio clic su `open_webapp.bat` nella cartella del repository. Si apre una finestra nera (il
  server) e poi il browser su http://localhost:8792. Lasciare aperta la finestra nera finché si usa la webapp.
- **Mac:** doppio clic su `open_webapp.command` (oppure `./open_webapp.command` dal terminale; su Linux lo
  stesso da terminale).
- **A mano**, dalla cartella del repository:

  ```bash
  python -m http.server 8792 --directory webapp
  ```

  poi aprire http://localhost:8792 nel browser.

Se dopo un aggiornamento si vede la versione vecchia: Ctrl+F5 (Mac: Cmd+Shift+R).

La webapp è una pagina HTML statica senza un server proprio: le posizioni in tempo reale arrivano dal browser
direttamente da Digitraffic (Fintraffic); i dati storici sono file JSON preparati dai notebook.

## Struttura

| Cartella | Contenuto |
| --- | --- |
| `webapp/` | la pagina (HTML, CSS, JavaScript con Leaflet) e in `webapp/dati/` i file JSON che carica |
| `pipeline/` | notebook Python che leggono i dati grezzi e preparano i file per la webapp |
| `guide/` | `webapp.ipynb`: come funziona la webapp, file per file, con il codice JavaScript vero letto dai file |
| `dati/` | dati grezzi: AIS registrato, cavi, ritagli Sentinel-1 (vedi `dati/LEGGIMI.md`) |

La pipeline è fatta di **notebook Jupyter** in `pipeline/`, numerati nell'ordine in cui vanno eseguiti. Ogni
notebook spiega passo per passo cosa fa ed è salvato con i risultati, quindi si può leggere anche su GitHub
senza eseguirlo.

```bash
pip install -r pipeline/requirements.txt
jupyter lab pipeline
```

Per rieseguirne uno senza aprirlo: `jupyter nbconvert --to notebook --execute --inplace pipeline/01_cavi.ipynb`.

| Notebook | Cosa prepara |
| --- | --- |
| `01_cavi.ipynb` | cavi e condotte sottomarine del Baltico da OpenStreetMap → `webapp/dati/cavi.geojson` |
| `02_storico_navi.ipynb` | dalle registrazioni AIS: episodi di spoofing, navi buie, rallentamenti sopra i cavi e pesca sopra i cavi per ogni nave, con lo stato di ogni evento (chiuso o aperto) → `webapp/dati/storico_navi.json` |
| `03_sentinel1.ipynb` | per ogni passaggio di Sentinel-1: ritaglio radar (openEO, serve il login a Copernicus Data Space), navi nel radar, abbinamento con l'AIS → `webapp/dati/passaggi.json` e immagini `webapp/dati/s1_*.jpg` |
| `04_punteggio_rischio.ipynb` | punteggio di rischio 0–100 di ogni nave, con i motivi, dallo storico, dal radar e dalle liste di sanzioni (come contesto); i punti calano con il tempo (più in fretta se l'evento è chiuso) → `webapp/dati/rischio.json` |
| `05_bornholm.ipynb` | esempio di Bornholm: la notte del 15/11 con l'AIS danese, rallentamento simulato della "nave A" sopra C-Lion 1, controllo radar delle 05:15 → `webapp/dati/bornholm.json` |
| `06_interferenze_gnss.ipynb` | zone dove è più probabile il disturbo (jamming) o la falsificazione (spoofing) del GNSS, stimate seguendo nel tempo i messaggi AIS di ogni nave (GNSS perso in navigazione, posizioni false, posizioni congelate), per finestra di registrazione e complessive → `webapp/dati/interferenze.json` |
| `07_eagle_s.ipynb` | caso Eagle S (25/12/2024): la traccia AIS vera della giornata con le regole di SeaCure; incroci con i cavi (Estlink 2 nel buco 09:56–10:51, guasto alle 10:26 UTC), rallentamento e allarme delle 10:51 → `webapp/dati/eagle_s.json` |

## Fonti dei dati

- **AIS finlandese in tempo reale:** Digitraffic, `meri.digitraffic.fi` (licenza CC BY 4.0)
- **AIS danese storico:** Danish Maritime Authority
- **Immagini radar:** Copernicus Sentinel-1 GRD, Copernicus Data Space Ecosystem
- **Cavi e condotte:** © contributori di OpenStreetMap (ODbL)
- **Navi sanzionate:** OpenSanctions (CC BY-NC, uso non commerciale)
- **Caso Eagle S:** traccia AIS del 25/12/2024 fornita dal team (`dati/eagle_s/`); fatti da Fingrid e dalla polizia finlandese (ERR)

## Team

| Nome | Ruolo |
| --- | --- |
| Luigi Lizza | Team Leader e Technical Analyst |
| Giuseppe Barbiera | Software Developer |
| Matteo Carbone | Business Analyst |
