// Risk score of every ship (prepared by pipeline/04_risk_score.ipynb): colours of the live ships,
// "Risk score" section in the ship's card and ranking in the "Risk ranking" tab.

import { map, legendItem } from "./map.js";
import * as ais from "./ais.js";
import { vesselHistory } from "./history.js";

let risk = null; // { levels, weights, vessels: { mmsi: { name, type, length, score, level, reasons } } }
let filter = "all";
// Actions on live ships, wired by app.js (so this module does not depend on live.js)
let actions = { isLive: () => false, open: () => {} };

export const LEVEL_NAMES = { high: "High", medium: "Medium", low: "Low", none: "No signal" };
const INDICATORS = {
  slowdown: "Slowdown over cable",
  spoofing: "Spoofing",
  dark: "AIS off",
  fishing: "Fishing over cable (operational risk)",
  radar: "Sentinel-1",
  lists: "Sanctions lists",
};
const STATUSES = { closed: "closed", open: "open", "partly closed": "partly closed" };

// Age of an event in words: "6 h ago", "3 days ago"
function age(hours) {
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

// One line per reason: today's points, full points if time made them fade, status and age
function reasonRow(m) {
  const sign = m.points > 0 ? "+" : "";
  const faded = m.points !== m.full_points ? ` <span class="full">of ${m.full_points > 0 ? "+" : ""}${m.full_points}</span>` : "";
  const status = m.status === "status" ? "context" : m.status === "observation" ? age(m.age_hours)
    : `${STATUSES[m.status] ?? m.status}, ${age(m.age_hours)}`;
  return `<li><span class="points">${sign}${m.points}</span>${faded} ${INDICATORS[m.indicator] ?? m.indicator}: ${m.text}
    <span class="event-status ${m.status.replace(" ", "-")}">${status}</span></li>`;
}

export function riskOf(mmsi) {
  return risk?.vessels[String(mmsi)] ?? null;
}

export function levelOf(mmsi) {
  return riskOf(mmsi)?.level ?? "none";
}

// Sanctions / shadow-fleet lists of the ship (empty if it is on no list)
export function listsOf(mmsi) {
  return riskOf(mmsi)?.lists ?? [];
}

export function setActions(newActions) {
  actions = { ...actions, ...newActions };
}

function badge(r) {
  return `<span class="score ${r.level}">${r.score}</span>`;
}

// Section for a ship's card
export function riskSection(mmsi) {
  const r = riskOf(mmsi);
  if (!risk) return "";
  if (!r) return `<div class="risk"><p class="muted">Risk score: 0 (no signal in our data)</p></div>`;
  const full = r.full_score != null && r.full_score !== r.score
    ? `<div class="muted">Was ${r.full_score}: older events and vessels back to normal count less over time.</div>` : "";
  return `<div class="risk">
    <div class="risk-row">${badge(r)} <strong>Risk ${r.score}/100 · ${LEVEL_NAMES[r.level]}</strong></div>
    ${full}
    <ul>${r.reasons.map(reasonRow).join("")}</ul>
  </div>`;
}

// Last known place of a ship that is not live: its most recent recorded event
function lastPlace(mmsi) {
  const s = vesselHistory?.vessels[String(mmsi)];
  if (!s) return null;
  const events = [
    ...(s.slowdowns ?? []).map((e) => [e.time, e.lat, e.lon]),
    ...(s.dark ?? []).map((e) => [e.end, e.lat_end, e.lon_end]),
    ...(s.spoofing ?? []).map((e) => [e.start, e.lat_true, e.lon_true]),
  ].sort((a, b) => a[0].localeCompare(b[0]));
  const e = events.at(-1);
  return e ? [e[1], e[2]] : null;
}

function ranking() {
  const el = document.getElementById("ranking");
  if (!risk || !el) return;
  const rows = Object.entries(risk.vessels)
    .filter(([, r]) => r.score > 0)
    .filter(([m, r]) => filter === "all" || (filter === "live" && actions.isLive(Number(m))) || (filter === "lists" && r.lists?.length))
    .sort(([, a], [, b]) => b.score - a.score);
  el.innerHTML = rows.length
    ? rows.map(([m, r]) => {
      const live = actions.isLive(Number(m));
      const details = [ais.shipType(r.type), r.length ? `${r.length} m` : null].filter(Boolean).join(" · ");
      return `<li data-mmsi="${m}" tabindex="0">
          ${badge(r)}
          <div class="ranking-text">
            <div><strong>${r.name || `MMSI ${m}`}</strong> ${live ? '<span class="live">● live</span>' : ""}${r.lists?.length ? ` <span class="list-label">${r.lists.join(", ")}</span>` : ""}</div>
            <div class="muted">${details}</div>
            <div class="reason">${INDICATORS[r.reasons[0].indicator] ?? r.reasons[0].indicator}: ${r.reasons[0].text}${r.reasons.length > 1 ? ` (+${r.reasons.length - 1} more)` : ""}</div>
            ${r.full_score != null && r.full_score !== r.score ? `<div class="muted">Was ${r.full_score}; older or closed events count less</div>` : ""}
          </div>
        </li>`;
    }).join("")
    : `<li class="empty">${filter === "lists" ? "No listed vessel." : "No vessel with a risk signal is live right now."}</li>`;
  el.querySelectorAll("li[data-mmsi]").forEach((li) => {
    const go = () => {
      const m = Number(li.dataset.mmsi);
      if (actions.isLive(m)) return actions.open(m);
      const place = lastPlace(m);
      if (place) map.setView(place, 10);
    };
    li.addEventListener("click", go);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  });
  const count = (l) => Object.values(risk.vessels).filter((r) => r.level === l).length;
  document.getElementById("risk-count").textContent =
    `${count("high")} high · ${count("medium")} medium · ${count("low")} low`;
  const asOf = new Date(risk.generated).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  document.getElementById("risk-time").textContent = `Scores as of ${asOf}. Points fade over time: closed events halve after 24 h.`;
}

export async function loadRisk() {
  const r = await fetch("data/risk.json");
  if (!r.ok) throw new Error(`risk.json: HTTP ${r.status}`);
  risk = await r.json();

  document.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => {
    filter = b.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    ranking();
  }));
  document.addEventListener("live-updated", () => { if (filter === "live") ranking(); });
  ranking();

  legendItem(`<div class="subtitle">Live vessels by risk score</div>
    ${["high", "medium", "low"].map((l) => `<div><span class="ship moving risk-${l}"><svg viewBox="0 0 12 16" width="10" height="13"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg></span> ${LEVEL_NAMES[l]} (${risk.levels[l]}+)</div>`).join("")}
    <div><span class="ship moving listed"><svg viewBox="0 0 12 16" width="10" height="13"><path d="M6 0 L12 16 L6 12 L0 16 Z"/></svg></span> Purple outline: sanctions or shadow-fleet lists</div>`);
  map.attributionControl.addAttribution("Sanctions lists &copy; OpenSanctions (CC BY-NC 4.0)");
}
