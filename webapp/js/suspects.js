// "Who could have cut this cable?": when a cable fails, rank the ships that passed near the cable before the
// failure. Each ship gets:
// - the points of the evidence tied to that cable and that time (how close it passed, how long before the failure,
//   whether it slowed down or stopped over the cable, whether there is a gap in its track);
// - half of its score on SeaCure's risk scale (the history: spoofing, dark periods, lists...).
// The relative probability is each ship's share of the points of all the ships in the list: it says whom to check
// first, not who is guilty.

export const RULES = {
  hours_before: 6,       // the 6 hours before the failure are examined...
  minutes_after: 5,      // ...and 5 minutes after: the failure and passage times can be a few minutes off
  radius_km: 5,          // ships that passed within 5 km of the cable enter the list
  proximity: [[0, 25, "crossed the cable"], [0.5, 20, "passed within 500 m"], [1, 15, "passed within 1 km"],
              [2, 10, "passed within 2 km"], [5, 3, "passed within 5 km"]],
  timing: [[1, 20, "less than 1 hour before the failure"], [3, 10, "1–3 hours before the failure"],
           [6, 5, "3–6 hours before the failure"]],
  slowdown: 25,          // like the slowdown rule of the risk scale
  slowdown_1km: 10,
  drop_kn: 2,
  before_min_kn: 5,
  stopped: 15,           // stopped or almost (under 1 knot) within 1 km of the cable: anchor?
  gap: 15,               // no position for at least 30 minutes while passing over the cable
  gap_min: 30,
  history_weight: 0.5,   // half of the risk score (0-100)
};

import { map } from "./map.js";

const KM_LAT = 110.57;

// Local projection in km around the cable (good enough for distances of a few km)
function projector(lat0) {
  const kx = 111.32 * Math.cos((lat0 * Math.PI) / 180);
  return (lat, lon) => [lon * kx, lat * KM_LAT];
}

function pointSegmentDist([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const f = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return [Math.hypot(px - ax - f * dx, py - ay - f * dy), f];
}

// Intersection between the segments a-b (track) and c-d (cable): fraction along a-b, or null
function intersection(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (!den) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

// Minimum distance between the track segment a-b and the cable; fraction along a-b of the closest point
function segmentCableDist(a, b, cable) {
  let best = { d: Infinity, f: 0 };
  for (const line of cable) {
    for (let k = 1; k < line.length; k++) {
      const c = line[k - 1];
      const d = line[k];
      const t = intersection(a, b, c, d);
      if (t != null) return { d: 0, f: t };
      const trials = [
        [pointSegmentDist(a, c, d)[0], 0], [pointSegmentDist(b, c, d)[0], 1],
        [pointSegmentDist(c, a, b)[0], pointSegmentDist(c, a, b)[1]], [pointSegmentDist(d, a, b)[0], pointSegmentDist(d, a, b)[1]],
      ];
      for (const [dist, f] of trials) if (dist < best.d) best = { d: dist, f };
    }
  }
  return best;
}

// Distance in km from a point to a cable (lines in [lat, lon])
export function distanceToCable(lines, lat, lon) {
  const xy = projector(lat);
  const p = xy(lat, lon);
  let best = Infinity;
  for (const line of lines) {
    for (let k = 1; k < line.length; k++) {
      const d = pointSegmentDist(p, xy(...line[k - 1]), xy(...line[k]))[0];
      if (d < best) best = d;
    }
  }
  return best;
}

function median(values) {
  const v = values.filter((x) => x != null && x < 102.2).sort((p, q) => p - q);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

const clock = (ms) => new Date(ms).toISOString().slice(11, 16) + " UTC";

// lines: [[[lat, lon], ...], ...] of the cable; failureTime: ms; ships: [{ mmsi, name, type, length, points: [[ms, lat, lon, sog]],
// risk: { score, text } | null, passageOnly: true for moored ships or for types that slow down for work
// (pilot boats, tugs, ferries...: the same exclusions as the slowdown rule) }]
export function rankSuspects({ lines, failureTime, ships, rules = RULES }) {
  const r = rules;
  if (!lines.length) return [];
  const lat0 = lines.flat().reduce((s, p) => s + p[0], 0) / lines.flat().length;
  const xy = projector(lat0);
  const cable = lines.map((l) => l.map(([lat, lon]) => xy(lat, lon)));
  const all = cable.flat();
  const margin = r.radius_km;
  const box = [Math.min(...all.map((p) => p[0])) - margin, Math.min(...all.map((p) => p[1])) - margin,
    Math.max(...all.map((p) => p[0])) + margin, Math.max(...all.map((p) => p[1])) + margin];
  const from = failureTime - r.hours_before * 3_600_000;
  const to = failureTime + r.minutes_after * 60_000;

  const results = [];
  for (const ship of ships) {
    const pt = ship.points.filter((p) => p[0] >= from - 3_600_000 && p[0] <= to + 3_600_000).sort((p, q) => p[0] - q[0]);
    if (!pt.length) continue;
    const projected = pt.map((p) => xy(p[1], p[2]));

    // Point closest to the cable in the window (even inside a stretch without positions)
    let closest = null;
    const stretches = pt.length === 1 ? [[0, 0]] : pt.slice(1).map((_, i) => [i, i + 1]);
    for (const [i, j] of stretches) {
      const [pa, pb] = [projected[i], projected[j]];
      if (Math.max(pa[0], pb[0]) < box[0] || Math.min(pa[0], pb[0]) > box[2] || Math.max(pa[1], pb[1]) < box[1] || Math.min(pa[1], pb[1]) > box[3]) continue;
      const { d, f } = segmentCableDist(pa, pb, cable);
      const ms = pt[i][0] + f * (pt[j][0] - pt[i][0]);
      if (ms < from || ms > to) continue;
      if (!closest || d < closest.d || (d === 0 && closest.d === 0 && Math.abs(ms - failureTime) < Math.abs(closest.ms - failureTime))) {
        closest = { d, ms, i, j, dtMin: (pt[j][0] - pt[i][0]) / 60_000,
          point: [pt[i][1] + f * (pt[j][1] - pt[i][1]), pt[i][2] + f * (pt[j][2] - pt[i][2])] };
      }
    }
    if (!closest || closest.d > r.radius_km) continue;

    const reasons = [];
    const [, points, text] = r.proximity.find(([km]) => closest.d <= km);
    reasons.push({ points, text: closest.d === 0 ? `Crossed the cable at ${clock(closest.ms)}` : `${text[0].toUpperCase()}${text.slice(1)} (${Math.round(closest.d * 1000)} m) at ${clock(closest.ms)}` });

    // How long before the failure. If it passed over the cable in a track gap that contains the failure time, the
    // time of the passage is only estimated: it counts as "at the time of the failure"
    const hoursBefore = (failureTime - closest.ms) / 3_600_000;
    const gapOnFailure = closest.dtMin >= r.gap_min && pt[closest.i][0] <= failureTime && pt[closest.j][0] >= failureTime;
    if (gapOnFailure) {
      reasons.push({ points: r.timing[0][1], text: "Passed the cable in a track gap that includes the failure time" });
    } else if (hoursBefore < 0) {
      reasons.push({ points: r.timing[1][1], text: `At the cable ${Math.round(-hoursBefore * 60)} min after the failure time (times can be a few minutes off)` });
    } else {
      const band = r.timing.find(([hours]) => hoursBefore <= hours);
      if (band) reasons.push({ points: band[1], text: hoursBefore < 1 ? `At the cable ${Math.round(hoursBefore * 60)} min before the failure` : band[2][0].toUpperCase() + band[2].slice(1) });
    }

    // Slowdown: speed in the 30 minutes after the passage against the previous half hour / hour and a half
    const sog = (x, y) => pt.filter((p) => p[0] >= x && p[0] <= y).map((p) => p[3]);
    let before = sog(closest.ms - 30 * 60_000, closest.ms - 60_000);
    if (before.length < 2) before = sog(closest.ms - 90 * 60_000, closest.ms - 60_000);
    const vBefore = median(before);
    const vAfter = median(sog(closest.ms + 1, closest.ms + 30 * 60_000));
    if (!ship.passageOnly && vBefore != null && vAfter != null && vBefore >= r.before_min_kn && vBefore - vAfter >= r.drop_kn) {
      const p = r.slowdown + (closest.d <= 1 ? r.slowdown_1km : 0);
      reasons.push({ points: p, text: `Slowed from ${vBefore.toFixed(1)} to ${vAfter.toFixed(1)} kn after passing the cable` });
    }

    // Stopped or almost within 1 km, after sailing (at least 3 knots) in the window: a ship stopped all along is in port
    const kStopped = ship.passageOnly ? -1 : pt.findIndex((p, k) => p[0] >= from && p[0] <= to && p[3] < 1
      && segmentCableDist(projected[k], projected[k], cable).d <= 1);
    if (kStopped > 0 && pt.slice(0, kStopped).some((p) => p[0] >= from && p[3] >= 3 && p[3] < 102.2)) {
      reasons.push({ points: r.stopped, text: `Was under way, then stopped (under 1 kn) within 1 km of the cable at ${clock(pt[kStopped][0])}` });
    }

    // Gap in the track while passing over the cable
    if (closest.dtMin >= r.gap_min && closest.d <= 3) {
      reasons.push({ points: r.gap, text: `No position for ${Math.round(closest.dtMin)} min while passing the cable (${clock(pt[closest.i][0])}–${clock(pt[closest.j][0])})` });
    }

    // History: SeaCure's risk scale
    if (ship.risk?.score) {
      reasons.push({ points: Math.round(ship.risk.score * r.history_weight), text: `${ship.risk.text ?? `Risk score ${ship.risk.score}/100`} (half counts here)` });
    }

    results.push({ ship, d_km: closest.d, ms: closest.ms, point: closest.point, reasons, points: reasons.reduce((s, m) => s + m.points, 0) });
  }

  const total = results.reduce((s, x) => s + x.points, 0);
  for (const x of results) x.share = total ? x.points / total : 0;
  return results.sort((p, q) => q.points - p.points || p.d_km - q.d_km);
}

// Mark on the map of the point where the chosen ship passed closest to the cable
const mark = L.layerGroup();

export function markSuspect(x, cable) {
  mark.clearLayers().addTo(map);
  L.circleMarker(x.point, { pane: "detections", radius: 14, color: "#c0392b", weight: 3, fill: false, className: "pulse" })
    .bindTooltip(`<strong>${x.ship.name || `MMSI ${x.ship.mmsi}`}</strong><br>${x.d_km === 0 ? "Crossed" : `${Math.round(x.d_km * 1000)} m from`} ${cable} at ${clock(x.ms)}`, { permanent: true, direction: "top", offset: [0, -12] })
    .addTo(mark);
  document.querySelector(".legend")?.classList.add("collapsed"); // an open legend would cover the centre of the map
  map.setView(x.point, Math.max(map.getZoom(), 10));
}

export function clearMark() {
  mark.clearLayers();
}

// HTML list of the results. Clicking a ship moves the map to the point where it passed closest to the cable;
// "open(mmsi)", if given, can instead open the ship (on the live map): if it returns false the mark is used
export function showSuspects(container, results, { cable, failureTime, open = null, max = 8, note = "" }) {
  const rows = results.slice(0, max).map((x, k) => `
    <li class="clickable" data-k="${k}" tabindex="0" title="Show where it passed closest to the cable">
      <div class="suspect-head"><span class="share">${Math.round(x.share * 100)}%</span>
        <strong>${k + 1}. ${x.ship.name || `MMSI ${x.ship.mmsi}`}</strong>
        <span class="muted">${[x.ship.type, x.ship.length ? `${x.ship.length} m` : null].filter(Boolean).join(" · ")}</span></div>
      <ul>${x.reasons.map((m) => `<li><span class="points">+${m.points}</span> ${m.text}</li>`).join("")}</ul>
    </li>`).join("");
  container.innerHTML = `
    <div class="suspects">
      <div class="subtitle">Who could have cut ${cable}?</div>
      <p class="muted small">Failure at ${clock(failureTime)} · vessels within ${RULES.radius_km} km of the cable in the ${RULES.hours_before} hours before.
        % = share of evidence points: who to check first, not proof.</p>
      ${results.length ? `<ol class="suspect-list">${rows}</ol>` : `<p class="empty">No vessel passed within ${RULES.radius_km} km of the cable in the ${RULES.hours_before} hours before.</p>`}
      ${results.length > max ? `<p class="muted small">…and ${results.length - max} more with fewer points.</p>` : ""}
      ${note ? `<p class="muted small">${note}</p>` : ""}
    </div>`;
  container.querySelectorAll(".suspect-list > li").forEach((li) => {
    const x = results[Number(li.dataset.k)];
    const go = () => {
      if (!(open && open(x.ship.mmsi) !== false)) markSuspect(x, cable);
    };
    li.addEventListener("click", go);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  });
  // In the panel the result can end up below the visible edge: bring it into view. Not inside the map (popup):
  // there, scrolling Leaflet's container would move the map; popup.update() takes care of it
  if (!container.closest(".leaflet-container")) container.scrollIntoView({ behavior: "smooth", block: "start" });
}
