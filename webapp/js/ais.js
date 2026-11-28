// Decodifica dei campi AIS (standard ITU-R M.1371) così come arrivano da Digitraffic.

// Tipo di nave: codice a due cifre dell'AIS
export function tipoNave(codice) {
  if (!codice) return "Unknown";
  if (codice >= 20 && codice <= 29) return "Wing in ground";
  if (codice === 30) return "Fishing";
  if (codice === 31 || codice === 32) return "Towing";
  if (codice === 33) return "Dredging";
  if (codice === 34) return "Diving operations";
  if (codice === 35) return "Military";
  if (codice === 36) return "Sailing";
  if (codice === 37) return "Pleasure craft";
  if (codice >= 40 && codice <= 49) return "High-speed craft";
  if (codice === 50) return "Pilot";
  if (codice === 51) return "Search and rescue";
  if (codice === 52) return "Tug";
  if (codice === 53) return "Port tender";
  if (codice === 54) return "Anti-pollution";
  if (codice === 55) return "Law enforcement";
  if (codice === 58) return "Medical transport";
  if (codice >= 60 && codice <= 69) return "Passenger";
  if (codice >= 70 && codice <= 79) return "Cargo";
  if (codice >= 80 && codice <= 89) return "Tanker";
  return "Other";
}

// L'AIS danese dà il tipo già come testo ("Cargo", "Tanker"...), quello finlandese come codice numerico
export const tipoNaveTesto = (tipo) => (typeof tipo === "string" ? tipo : tipoNave(tipo));

const STATI = {
  0: "Under way using engine",
  1: "At anchor",
  2: "Not under command",
  3: "Restricted manoeuvrability",
  4: "Constrained by draught",
  5: "Moored",
  6: "Aground",
  7: "Engaged in fishing",
  8: "Under way sailing",
  14: "AIS-SART active",
};

// Stato di navigazione dichiarato dall'equipaggio
export const statoNav = (codice) => STATI[codice] ?? "Not defined";

// Ricevitore di posizione dichiarato nei dati statici AIS (campo "type of EPFD", posType in Digitraffic).
// È l'unico dato su Galileo che l'AIS porta: se la posizione sia autenticata (OSNMA) non viene trasmesso.
const RICEVITORI = {
  0: "not declared",
  1: "GPS only",
  2: "GLONASS only",
  3: "GPS + GLONASS",
  4: "Loran-C",
  5: "Chayka",
  6: "integrated navigation system",
  7: "surveyed position",
  8: "Galileo",
  15: "internal GNSS (systems not stated)",
};
export const ricevitore = (posType) => RICEVITORI[posType] ?? "not declared";

// Stato del GNSS dal campo "time stamp" dei messaggi di posizione (0-59 è il secondo UTC del fix):
// 62 posizione stimata, 63 sistema di posizione non funzionante. Segno possibile di disturbo (notebook 06).
export function statoGnss(timestamp) {
  if (timestamp === 63) return "positioning system inoperative";
  if (timestamp === 62) return "dead reckoning (estimated position)";
  return null;
}

// Gruppo per la mappa: galileo, gps, gps-glonass, interno (sistemi non dichiarati), nd (non dichiarato)
export function gruppoRicevitore(posType) {
  if (posType === 8) return "galileo";
  if (posType === 1) return "gps";
  if (posType === 2 || posType === 3) return "gps-glonass";
  if (posType === 6 || posType === 15) return "interno";
  return "nd";
}

// Valori "non disponibile" dello standard: velocità 102,3 nodi, rotta 360°, prua 511°
export const velocita = (sog) => (sog == null || sog >= 102.2 ? null : sog);
export const rotta = (cog) => (cog == null || cog >= 360 ? null : cog);
export const prua = (heading) => (heading == null || heading >= 360 ? null : heading);

// Lunghezza in metri: distanza dell'antenna da prua (A) più quella da poppa (B)
export function lunghezza(info) {
  const l = (info?.referencePointA || 0) + (info?.referencePointB || 0);
  return l > 0 ? l : null;
}

// I nomi AIS hanno spazi e "@" di riempimento in fondo
export const pulisci = (testo) => (testo || "").replace(/@+/g, "").trim();

// Solo MMSI di navi (9 cifre, prima cifra 2–7): niente boe virtuali, stazioni costiere, aerei SAR
export const eNave = (mmsi) => mmsi >= 200000000 && mmsi < 800000000;
