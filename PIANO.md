# Piano di lavoro (sabato 28 e domenica 29 novembre)

Consegna su TAIKAI: **domenica 29 alle 15:00**. Orari in ora italiana.

**Ruoli:** Luigi Lizza, Team Leader e Technical Analyst (presenta il pitch, coordinatore verso EUSPA);
Giuseppe Barbiera, Software Developer; Matteo Carbone, Business Analyst.

Si procede un passo alla volta: alla fine di ogni passo la webapp si apre e mostra qualcosa di nuovo.

| # | Passo | Cosa si vede alla fine | Stato |
| --- | --- | --- | --- |
| 1 | Struttura del repository | pagina con la mappa vuota del Baltico | fatto |
| 2 | Mappa live | navi AIS finlandesi in tempo reale, con nome, tipo e velocità | fatto |
| 3 | Cavi | rotte di cavi e condotte (Finlandia e Bornholm) da OpenStreetMap | fatto |
| 4 | Storico delle navi | per ogni nave: episodi di spoofing, buchi nell'AIS, rallentamenti sopra un cavo | fatto (da rieseguire con i dati di sabato sera e domenica) |
| 5 | Passaggi Sentinel-1 | registro dei passaggi: impronta, navi viste dal radar, abbinamento con l'AIS, navi buie | fatto per sabato mattina (7 navi su 7 confermate); da rieseguire per sabato sera e domenica |
| 6 | Punteggio di rischio | punteggio 0–100 con il motivo; navi colorate sulla mappa e classifica | fatto (pesi proposti, da rivedere con i criteri dei giudici); i punti calano con il tempo; pesca separata come rischio operativo. Va rieseguito prima del pitch |
| 7 | Esempio Bornholm | notte vera del 15/11 rigiocata, con la "nave A" che rallenta sopra C-Lion 1 | fatto: 51 incroci e 0 allarmi veri, allarme sulla nave A dopo 2,5 minuti, radar 8 su 8 |
| 7b | Interferenze GNSS | zone di jamming e spoofing stimate dall'AIS (notebook 06): per finestra, complessive e live, con il controllo del tempo | fatto: zona calda nel Golfo di Finlandia orientale (Kotka–Vyborg), vista in 3–4 finestre su 4. Da rieseguire con i dati nuovi |
| 7c | Caso Eagle S e "chi ha tagliato il cavo?" | traccia vera del 25/12/2024 rigiocata (notebook 07); classifica delle navi passate vicino a un cavo prima del guasto, sulla mappa live (clic su un cavo), a Bornholm e per Eagle S | fatto: Eagle S incrocia Estlink 2 tra le 10:23 e le 10:27 (guasto alle 10:26), allarme alle 10:51; a Bornholm la nave A è prima |
| 8 | Dati del weekend e consegna | passaggi di sabato sera e domenica mattina; README in inglese, repository pubblico | |

## Pitch e consegna (domenica 29)

- **Pitch:** in inglese, **3 minuti**, lo presenta Luigi.
- **Slide:** al massimo 5–7.
- **Video di dimostrazione** della webapp (facoltativo, da caricare su TAIKAI): registrazione dello schermo.
- **Criteri dei giudici:** da sapere dai mentor, poi si tara il punteggio di rischio (passo 6) e il pitch.
- Prima di rendere pubblico il repository: controllare che non ci siano file o cartelle di lavoro locali.

## Passaggi Sentinel-1 e registrazioni AIS

| Passaggio | Registrazione AIS (GitHub Actions) | Immagine scaricabile verso |
| --- | --- | --- |
| Sab 28/11 06:04, orbita 22 | fatta (126.530 posizioni, 838 navi) | 07:26 (pubblicata) |
| Sab 28/11 17:20, orbita 29 | avvii alle 14:37 e 15:17, fine alle 18:20 | 18:30 |
| Dom 29/11 05:56, orbita 124 | avvii alle 02:17 e 03:17, fine alle 06:56 | 07:10, ma può tardare fino a mezzogiorno |

Domenica: se alle 11:30 l'immagine non c'è ancora, si usa quella di sabato sera.

## Cosa sappiamo già (dalle prove nel repository `seacure`)

- **Rallentamento sopra un cavo:** calo di almeno 2 nodi rispetto alla mezz'ora prima, per 5 minuti, entro 3 km
  da un cavo, fuori dalla fascia di 1 km dalla costa. A Bornholm: 1–6 allarmi al giorno, tolte pilotine e
  traghetti veloci. La Eagle S ha perso solo "un paio di nodi" mentre trascinava l'ancora.
- **Spoofing:** posizioni sulla terraferma o velocità impossibili (oltre 50 nodi; 102,3 significa "non
  disponibile"). 10–14 navi dirette a porti russi sono apparse nello stesso punto dell'entroterra russo
  (57,67°N 32,52°E): fenomeno intermittente ma ricorrente.
- **Radar contro AIS:** soglia adattiva, unione delle macchie entro 100 m, picco sopra 0 dB, maschera della
  terraferma con 1 km di fascia, correzione Doppler (circa 115 m per m/s), abbinamento entro 600 m.
  Per l'istante va usato quello del frame che contiene il ritaglio, non l'orario del passaggio.
- **Digitraffic:** niente storico, solo l'ultima posizione di ogni nave; la prima risposta contiene posizioni
  vecchie di ore e va filtrata per orario. Accetta chiamate direttamente dal browser.
