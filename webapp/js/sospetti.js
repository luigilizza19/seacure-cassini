// "Who could have cut this cable?": quando un cavo si guasta, classifica le navi passate vicino al cavo prima del
// guasto. Ogni nave prende:
// - i punti delle prove legate a quel cavo e a quell'ora (quanto vicino è passata, quanto prima del guasto,
//   se ha rallentato o si è fermata sopra il cavo, se c'è un buco nella sua traccia);
// - metà del suo punteggio sulla scala di rischio di SeaCure (lo storico: spoofing, navi buie, liste...).
// La probabilità relativa è la quota di punti di ogni nave sul totale delle navi in elenco: dice chi controllare
// per primo, non chi è colpevole.

export const REGOLE = {
  prima_ore: 6,          // si guardano le 6 ore prima del guasto...
  dopo_min: 5,           // ...e 5 minuti dopo: le ore del guasto e del passaggio possono essere sbagliate di qualche minuto
  raggio_km: 5,          // entrano in elenco le navi passate entro 5 km dal cavo
  vicinanza: [[0, 25, "crossed the cable"], [0.5, 20, "passed within 500 m"], [1, 15, "passed within 1 km"],
              [2, 10, "passed within 2 km"], [5, 3, "passed within 5 km"]],
  tempo: [[1, 20, "less than 1 hour before the failure"], [3, 10, "1–3 hours before the failure"],
          [6, 5, "3–6 hours before the failure"]],
  rallentamento: 25,     // come la regola del rallentamento nella scala di rischio
  rallentamento_1km: 10,
  calo_nodi: 2,
  prima_min_nodi: 5,
  ferma: 15,             // ferma o quasi (sotto 1 nodo) entro 1 km dal cavo: ancora?
  buco: 15,              // nessuna posizione per almeno 30 minuti mentre passava sopra il cavo
  buco_min: 30,
  peso_storico: 0.5,     // metà del punteggio di rischio (0-100)
};

import { mappa } from "./mappa.js";

const KM_LAT = 110.57;

// Proiezione locale in km intorno al cavo (basta per distanze di pochi km)
function proiettore(lat0) {
  const kx = 111.32 * Math.cos((lat0 * Math.PI) / 180);
  return (lat, lon) => [lon * kx, lat * KM_LAT];
}

function distPuntoSegmento([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const f = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return [Math.hypot(px - ax - f * dx, py - ay - f * dy), f];
}

// Incrocio tra i segmenti a-b (traccia) e c-d (cavo): frazione lungo a-b, oppure null
function incrocio(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (!den) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

// Distanza minima tra il segmento a-b della traccia e il cavo; frazione lungo a-b del punto più vicino
function distSegmentoCavo(a, b, cavo) {
  let migliore = { d: Infinity, f: 0 };
  for (const linea of cavo) {
    for (let k = 1; k < linea.length; k++) {
      const c = linea[k - 1];
      const d = linea[k];
      const t = incrocio(a, b, c, d);
      if (t != null) return { d: 0, f: t };
      const prove = [
        [distPuntoSegmento(a, c, d)[0], 0], [distPuntoSegmento(b, c, d)[0], 1],
        [distPuntoSegmento(c, a, b)[0], distPuntoSegmento(c, a, b)[1]], [distPuntoSegmento(d, a, b)[0], distPuntoSegmento(d, a, b)[1]],
      ];
      for (const [dist, f] of prove) if (dist < migliore.d) migliore = { d: dist, f };
    }
  }
  return migliore;
}

function mediana(valori) {
  const v = valori.filter((x) => x != null && x < 102.2).sort((p, q) => p - q);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

const ora = (ms) => new Date(ms).toISOString().slice(11, 16) + " UTC";

// linee: [[[lat, lon], ...], ...] del cavo; oraGuasto: ms; navi: [{ mmsi, nome, tipo, lunghezza, punti: [[ms, lat, lon, sog]],
// rischio: { punteggio, testo } | null, soloPassaggio: true per le navi ormeggiate o dei tipi che rallentano per
// mestiere (pilotine, rimorchiatori, traghetti...: le stesse esclusioni della regola del rallentamento) }]
export function classificaSospetti({ linee, oraGuasto, navi, regole = REGOLE }) {
  const r = regole;
  if (!linee.length) return [];
  const lat0 = linee.flat().reduce((s, p) => s + p[0], 0) / linee.flat().length;
  const xy = proiettore(lat0);
  const cavo = linee.map((l) => l.map(([lat, lon]) => xy(lat, lon)));
  const tutti = cavo.flat();
  const margine = r.raggio_km;
  const box = [Math.min(...tutti.map((p) => p[0])) - margine, Math.min(...tutti.map((p) => p[1])) - margine,
    Math.max(...tutti.map((p) => p[0])) + margine, Math.max(...tutti.map((p) => p[1])) + margine];
  const da = oraGuasto - r.prima_ore * 3_600_000;
  const a = oraGuasto + r.dopo_min * 60_000;

  const risultati = [];
  for (const nave of navi) {
    const pt = nave.punti.filter((p) => p[0] >= da - 3_600_000 && p[0] <= a + 3_600_000).sort((p, q) => p[0] - q[0]);
    if (!pt.length) continue;
    const proiettati = pt.map((p) => xy(p[1], p[2]));

    // Punto più vicino al cavo nella finestra (anche dentro un tratto senza posizioni)
    let vicino = null;
    const tratti = pt.length === 1 ? [[0, 0]] : pt.slice(1).map((_, i) => [i, i + 1]);
    for (const [i, j] of tratti) {
      const [pa, pb] = [proiettati[i], proiettati[j]];
      if (Math.max(pa[0], pb[0]) < box[0] || Math.min(pa[0], pb[0]) > box[2] || Math.max(pa[1], pb[1]) < box[1] || Math.min(pa[1], pb[1]) > box[3]) continue;
      const { d, f } = distSegmentoCavo(pa, pb, cavo);
      const ms = pt[i][0] + f * (pt[j][0] - pt[i][0]);
      if (ms < da || ms > a) continue;
      if (!vicino || d < vicino.d || (d === 0 && vicino.d === 0 && Math.abs(ms - oraGuasto) < Math.abs(vicino.ms - oraGuasto))) {
        vicino = { d, ms, i, j, dtMin: (pt[j][0] - pt[i][0]) / 60_000,
          punto: [pt[i][1] + f * (pt[j][1] - pt[i][1]), pt[i][2] + f * (pt[j][2] - pt[i][2])] };
      }
    }
    if (!vicino || vicino.d > r.raggio_km) continue;

    const motivi = [];
    const [, punti, testo] = r.vicinanza.find(([km]) => vicino.d <= km);
    motivi.push({ punti, testo: vicino.d === 0 ? `Crossed the cable at ${ora(vicino.ms)}` : `${testo[0].toUpperCase()}${testo.slice(1)} (${Math.round(vicino.d * 1000)} m) at ${ora(vicino.ms)}` });

    // Quanto prima del guasto. Se è passata sul cavo in un buco della traccia che contiene l'ora del guasto, l'ora
    // del passaggio è solo stimata: conta come "al momento del guasto"
    const oreprima = (oraGuasto - vicino.ms) / 3_600_000;
    const bucoSulGuasto = vicino.dtMin >= r.buco_min && pt[vicino.i][0] <= oraGuasto && pt[vicino.j][0] >= oraGuasto;
    if (bucoSulGuasto) {
      motivi.push({ punti: r.tempo[0][1], testo: "Passed the cable in a track gap that includes the failure time" });
    } else if (oreprima < 0) {
      motivi.push({ punti: r.tempo[1][1], testo: `At the cable ${Math.round(-oreprima * 60)} min after the failure time (times can be a few minutes off)` });
    } else {
      const fascia = r.tempo.find(([ore]) => oreprima <= ore);
      if (fascia) motivi.push({ punti: fascia[1], testo: oreprima < 1 ? `At the cable ${Math.round(oreprima * 60)} min before the failure` : fascia[2][0].toUpperCase() + fascia[2].slice(1) });
    }

    // Rallentamento: velocità nei 30 minuti dopo il passaggio contro la mezz'ora/ora e mezza prima
    const sog = (x, y) => pt.filter((p) => p[0] >= x && p[0] <= y).map((p) => p[3]);
    let prima = sog(vicino.ms - 30 * 60_000, vicino.ms - 60_000);
    if (prima.length < 2) prima = sog(vicino.ms - 90 * 60_000, vicino.ms - 60_000);
    const vPrima = mediana(prima);
    const vDopo = mediana(sog(vicino.ms + 1, vicino.ms + 30 * 60_000));
    if (!nave.soloPassaggio && vPrima != null && vDopo != null && vPrima >= r.prima_min_nodi && vPrima - vDopo >= r.calo_nodi) {
      const p = r.rallentamento + (vicino.d <= 1 ? r.rallentamento_1km : 0);
      motivi.push({ punti: p, testo: `Slowed from ${vPrima.toFixed(1)} to ${vDopo.toFixed(1)} kn after passing the cable` });
    }

    // Ferma o quasi entro 1 km, dopo aver navigato (almeno 3 nodi) nella finestra: chi è fermo da sempre è in porto
    const kFerma = nave.soloPassaggio ? -1 : pt.findIndex((p, k) => p[0] >= da && p[0] <= a && p[3] < 1
      && distSegmentoCavo(proiettati[k], proiettati[k], cavo).d <= 1);
    if (kFerma > 0 && pt.slice(0, kFerma).some((p) => p[0] >= da && p[3] >= 3 && p[3] < 102.2)) {
      motivi.push({ punti: r.ferma, testo: `Was under way, then stopped (under 1 kn) within 1 km of the cable at ${ora(pt[kFerma][0])}` });
    }

    // Buco nella traccia mentre passava sopra il cavo
    if (vicino.dtMin >= r.buco_min && vicino.d <= 3) {
      motivi.push({ punti: r.buco, testo: `No position for ${Math.round(vicino.dtMin)} min while passing the cable (${ora(pt[vicino.i][0])}–${ora(pt[vicino.j][0])})` });
    }

    // Storico: la scala di rischio di SeaCure
    if (nave.rischio?.punteggio) {
      motivi.push({ punti: Math.round(nave.rischio.punteggio * r.peso_storico), testo: `${nave.rischio.testo ?? `Risk score ${nave.rischio.punteggio}/100`} (half counts here)` });
    }

    risultati.push({ nave, d_km: vicino.d, ms: vicino.ms, punto: vicino.punto, motivi, punti: motivi.reduce((s, m) => s + m.punti, 0) });
  }

  const totale = risultati.reduce((s, x) => s + x.punti, 0);
  for (const x of risultati) x.quota = totale ? x.punti / totale : 0;
  return risultati.sort((p, q) => q.punti - p.punti || p.d_km - q.d_km);
}

// Segno sulla mappa del punto in cui la nave scelta è passata più vicina al cavo
const segno = L.layerGroup();

export function segnaSospetto(x, cavo) {
  segno.clearLayers().addTo(mappa);
  L.circleMarker(x.punto, { pane: "rilevamenti", radius: 14, color: "#c0392b", weight: 3, fill: false, className: "pulsa" })
    .bindTooltip(`<strong>${x.nave.nome || `MMSI ${x.nave.mmsi}`}</strong><br>${x.d_km === 0 ? "Crossed" : `${Math.round(x.d_km * 1000)} m from`} ${cavo} at ${ora(x.ms)}`, { permanent: true, direction: "top", offset: [0, -12] })
    .addTo(segno);
  document.querySelector(".legenda")?.classList.add("chiusa"); // la legenda aperta coprirebbe il centro della mappa
  mappa.setView(x.punto, Math.max(mappa.getZoom(), 10));
}

export function togliSegno() {
  segno.clearLayers();
}

// Elenco HTML dei risultati. Cliccando una nave la mappa va nel punto in cui è passata più vicina al cavo;
// "apri(mmsi)", se c'è, può invece aprire la nave (sulla mappa live): se restituisce false si usa il segno
export function mostraSospetti(contenitore, risultati, { cavo, oraGuasto, apri = null, massimo = 8, nota = "" }) {
  const righe = risultati.slice(0, massimo).map((x, k) => `
    <li class="apribile" data-k="${k}" tabindex="0" title="Show where it passed closest to the cable">
      <div class="testa-sospetto"><span class="quota">${Math.round(x.quota * 100)}%</span>
        <strong>${k + 1}. ${x.nave.nome || `MMSI ${x.nave.mmsi}`}</strong>
        <span class="tenue">${[x.nave.tipo, x.nave.lunghezza ? `${x.nave.lunghezza} m` : null].filter(Boolean).join(" · ")}</span></div>
      <ul>${x.motivi.map((m) => `<li><span class="punti">+${m.punti}</span> ${m.testo}</li>`).join("")}</ul>
    </li>`).join("");
  contenitore.innerHTML = `
    <div class="sospetti">
      <div class="titoletto">Who could have cut ${cavo}?</div>
      <p class="tenue piccolo">Failure at ${ora(oraGuasto)} · vessels within ${REGOLE.raggio_km} km of the cable in the ${REGOLE.prima_ore} hours before.
        % = share of evidence points: who to check first, not proof.</p>
      ${risultati.length ? `<ol class="elenco-sospetti">${righe}</ol>` : `<p class="vuoto">No vessel passed within ${REGOLE.raggio_km} km of the cable in the ${REGOLE.prima_ore} hours before.</p>`}
      ${risultati.length > massimo ? `<p class="tenue piccolo">…and ${risultati.length - massimo} more with fewer points.</p>` : ""}
      ${nota ? `<p class="tenue piccolo">${nota}</p>` : ""}
    </div>`;
  contenitore.querySelectorAll(".elenco-sospetti > li").forEach((li) => {
    const x = risultati[Number(li.dataset.k)];
    const vai = () => {
      if (!(apri && apri(x.nave.mmsi) !== false)) segnaSospetto(x, cavo);
    };
    li.addEventListener("click", vai);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") vai(); });
  });
  // Nel pannello il risultato può finire sotto il bordo visibile: lo si porta in vista. Non dentro la mappa (popup):
  // lì scorrere il contenitore di Leaflet sposterebbe la mappa, ci pensa popup.update()
  if (!contenitore.closest(".leaflet-container")) contenitore.scrollIntoView({ behavior: "smooth", block: "start" });
}
