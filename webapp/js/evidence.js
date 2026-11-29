// Evidence file of a ship: a self-contained HTML page (it opens in any browser and prints to PDF) with what SeaCure
// knows about the ship: identity, risk score with its reasons, recorded events, live and recorded positions, and a
// sketch of the track next to a cable. A button with data-evidence="<mmsi>" anywhere in the page downloads it.

import * as ais from "./ais.js";
import { ships, shipInfo } from "./live.js";
import { vesselHistory } from "./history.js";
import { riskOf, LEVEL_NAMES } from "./risk.js";
import { trackOf, tracksLoaded } from "./tracks.js";
import { cableLines } from "./cables.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const iso = (ms) => new Date(ms).toISOString().replace("T", " ").slice(0, 19) + " UTC";

// Sketch of the positions and of the cable, in an SVG of 640 x 400 (local flat projection, enough at this scale)
function sketch(points, lines) {
  const all = [...points.map((p) => [p[1], p[2]]), ...lines.flat()];
  if (all.length < 2) return "";
  const lat0 = all.reduce((s, p) => s + p[0], 0) / all.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xs = points.map((p) => p[2] * k);
  const ys = points.map((p) => p[1]);
  const pad = 0.15 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 0.02);
  const [x0, x1, y0, y1] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...ys) - pad, Math.max(...ys) + pad];
  const s = Math.min(640 / (x1 - x0), 400 / (y1 - y0));
  const px = (lat, lon) => `${((lon * k - x0) * s).toFixed(1)},${(400 - (lat - y0) * s).toFixed(1)}`;
  const cable = lines.map((l) => `<polyline points="${l.map(([la, lo]) => px(la, lo)).join(" ")}" fill="none" stroke="#8e44ad" stroke-width="2.5"/>`).join("");
  const track = `<polyline points="${points.map((p) => px(p[1], p[2])).join(" ")}" fill="none" stroke="#0b6e99" stroke-width="2"/>`;
  const last = points.at(-1);
  return `<svg viewBox="0 0 640 400" width="640" height="400" style="background:#eef2f5;border:1px solid #ccd">
    <clipPath id="c"><rect width="640" height="400"/></clipPath><g clip-path="url(#c)">${cable}${track}
    <circle cx="${px(last[1], last[2]).split(",")[0]}" cy="${px(last[1], last[2]).split(",")[1]}" r="5" fill="#c0392b"/></g></svg>
    <p class="small">Blue: positions of the ship (red dot: the last one)${lines.length ? "; purple: the cable" : ""}. North is up.</p>`;
}

export function evidenceHtml(mmsi, { cable = null, failureTime = null } = {}) {
  const info = shipInfo(mmsi);
  const h = vesselHistory?.vessels[String(mmsi)] ?? {};
  const r = riskOf(mmsi);
  const name = ais.clean(info.name) || h.name || r?.name || `MMSI ${mmsi}`;
  const live = (ships.get(mmsi)?.track ?? []).map(([lat, lon, ms, sog]) => [ms, lat, lon, sog]);
  const recorded = tracksLoaded() ? trackOf(mmsi) : [];
  const near = failureTime ? recorded.filter((p) => p[0] >= failureTime - 6 * 3_600_000 && p[0] <= failureTime + 3_600_000) : recorded;
  const points = [...near, ...live].sort((a, b) => a[0] - b[0]);
  const lines = cable ? cableLines(cable) : [];
  const type = info.shipType ?? h.type ?? r?.type;
  const length = ais.length(info) ?? h.length ?? r?.length;
  const events = [
    ...(h.slowdowns ?? []).map((e) => [e.time, `Slowdown over a cable: ${e.v_before} → ${e.v_after} kn, ${e.cable_dist_m} m from ${e.cable}`, e.closed]),
    ...(h.dark ?? []).map((e) => [e.start, `AIS silent for ${e.minutes} min while sailing at ${e.v_before} kn`, e.closed]),
    ...(h.spoofing ?? []).map((e) => [e.start, `${e.positions} false position(s), up to ${Math.round(e.km)} km from the real track${e.on_land ? " (on land)" : ""}`, e.closed]),
    ...(h.fishing ?? []).map((e) => [e.start, `Fishing for ${e.minutes} min within ${e.cable_dist_m} m of ${e.cable}`, e.closed]),
  ].sort((a, b) => a[0].localeCompare(b[0]));
  const rows = (pts) => pts.map((p) => `<tr><td>${iso(p[0])}</td><td>${p[1].toFixed(5)}</td><td>${p[2].toFixed(5)}</td><td>${p[3] == null || p[3] >= 102.2 ? "n/a" : p[3].toFixed(1)}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SeaCure evidence file – ${esc(name)}</title>
<style>body{font:14px/1.45 system-ui,Segoe UI,sans-serif;color:#1c2430;max-width:900px;margin:24px auto;padding:0 16px}
h1{font-size:22px;margin:0}h2{font-size:16px;margin:22px 0 6px;border-bottom:1px solid #dde2e8;padding-bottom:3px}
table{border-collapse:collapse;font-size:13px}td,th{padding:2px 10px 2px 0;text-align:left;vertical-align:top}th{color:#5b6676;font-weight:500}
.small{font-size:12px;color:#5b6676}.note{background:#fef5e7;border-left:4px solid #e67e22;padding:8px 10px;font-size:13px}</style></head><body>
<p class="small">SeaCure · early warning for subsea cables · evidence file generated ${iso(Date.now())}</p>
<h1>${esc(name)}</h1>
<p class="note">Collected automatically from open data (Fintraffic/Digitraffic AIS, Copernicus Sentinel-1, OpenStreetMap, OpenSanctions).
It says where the ship was and how it behaved; it is a reason for a check, not proof of wrongdoing.</p>
<h2>Identity</h2><table>
<tr><th>MMSI</th><td>${mmsi}</td></tr><tr><th>IMO</th><td>${esc(info.imo || h.imo || "–")}</td></tr>
<tr><th>Type</th><td>${esc(ais.shipType(type))}</td></tr><tr><th>Length</th><td>${length ? `${length} m` : "–"}</td></tr>
<tr><th>Declared position receiver</th><td>${esc(ais.receiver(info.posType))}</td></tr>
<tr><th>Destination</th><td>${esc(ais.clean(info.destination) || "–")}</td></tr>
${r?.lists?.length ? `<tr><th>Lists</th><td>${esc(r.lists.join(", "))} (OpenSanctions)</td></tr>` : ""}</table>
<h2>Risk score</h2>${r ? `<p><strong>${r.score}/100 · ${LEVEL_NAMES[r.level]}</strong> (scores as of the last run of the pipeline)</p>
<ul>${r.reasons.map((m) => `<li>${m.points > 0 ? "+" : ""}${m.points} · ${esc(m.text)} (${esc(m.status)})</li>`).join("")}</ul>` : "<p>0: no signal in our data.</p>"}
<h2>Recorded events</h2>${events.length ? `<table><tr><th>Time</th><th>Event</th><th>Status</th></tr>${
  events.map(([t, text, closed]) => `<tr><td>${esc(t.replace("T", " ").replace("Z", " UTC"))}</td><td>${esc(text)}</td><td>${closed ? "closed" : "open"}</td></tr>`).join("")}</table>`
  : `<p>${h.minutes_observed ? `Observed for ${h.minutes_observed} min in our recordings: no anomaly.` : "Not seen in our recordings."}</p>`}
${cable ? `<h2>Track next to ${esc(cable)}${failureTime ? ` (failure considered at ${iso(failureTime)})` : ""}</h2>${points.length > 1 ? sketch(points, lines) : "<p>Not enough positions for a sketch.</p>"}` : (points.length > 1 ? `<h2>Track</h2>${sketch(points, [])}` : "")}
<h2>Positions (${points.length})</h2>
<p class="small">${near.length} recorded (one every 2 minutes, recording windows${failureTime ? ", 6 hours before to 1 hour after the failure" : ""}) and ${live.length} live (since the page was opened).</p>
<table><tr><th>Time</th><th>Latitude</th><th>Longitude</th><th>Speed (kn)</th></tr>${rows(points.slice(-400))}</table>
<p class="small">Sources: AIS © Fintraffic/Digitraffic (CC BY 4.0); cables © OpenStreetMap contributors (ODbL); sanctions lists © OpenSanctions (CC BY-NC 4.0).</p>
</body></html>`;
}

export function downloadEvidence(mmsi, options = {}) {
  const html = evidenceHtml(mmsi, options);
  const name = (ais.clean(shipInfo(mmsi).name) || vesselHistory?.vessels[String(mmsi)]?.name || String(mmsi)).replace(/[^\w-]+/g, "_");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  a.download = `SeaCure_evidence_${name}_${new Date().toISOString().slice(0, 10)}.html`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// One listener for every evidence button, also inside map popups (capture phase: Leaflet stops clicks in popups)
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-evidence]");
  if (!b) return;
  e.preventDefault();
  downloadEvidence(Number(b.dataset.evidence), {
    cable: b.dataset.cable || null,
    failureTime: b.dataset.failure ? Number(b.dataset.failure) : null,
  });
}, true);
