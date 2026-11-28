// Decoding of the AIS fields (ITU-R M.1371 standard) as they arrive from Digitraffic.

// Ship type: two-digit AIS code
export function shipType(code) {
  if (!code) return "Unknown";
  if (code >= 20 && code <= 29) return "Wing in ground";
  if (code === 30) return "Fishing";
  if (code === 31 || code === 32) return "Towing";
  if (code === 33) return "Dredging";
  if (code === 34) return "Diving operations";
  if (code === 35) return "Military";
  if (code === 36) return "Sailing";
  if (code === 37) return "Pleasure craft";
  if (code >= 40 && code <= 49) return "High-speed craft";
  if (code === 50) return "Pilot";
  if (code === 51) return "Search and rescue";
  if (code === 52) return "Tug";
  if (code === 53) return "Port tender";
  if (code === 54) return "Anti-pollution";
  if (code === 55) return "Law enforcement";
  if (code === 58) return "Medical transport";
  if (code >= 60 && code <= 69) return "Passenger";
  if (code >= 70 && code <= 79) return "Cargo";
  if (code >= 80 && code <= 89) return "Tanker";
  return "Other";
}

// The Danish AIS gives the type already as text ("Cargo", "Tanker"...), the Finnish one as a numeric code
export const shipTypeText = (type) => (typeof type === "string" ? type : shipType(type));

const NAV_STATUS = {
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

// Navigational status declared by the crew
export const navStatus = (code) => NAV_STATUS[code] ?? "Not defined";

// Position receiver declared in the AIS static data ("type of EPFD" field, posType in Digitraffic).
// It is the only Galileo-related data AIS carries: whether the position is authenticated (OSNMA) is not transmitted.
const RECEIVERS = {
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
export const receiver = (posType) => RECEIVERS[posType] ?? "not declared";

// GNSS status from the "time stamp" field of position messages (0-59 is the UTC second of the fix):
// 62 dead reckoning, 63 positioning system inoperative. A possible sign of interference (notebook 06).
export function gnssStatus(timestamp) {
  if (timestamp === 63) return "positioning system inoperative";
  if (timestamp === 62) return "dead reckoning (estimated position)";
  return null;
}

// Group for the map: galileo, gps, gps-glonass, internal (systems not stated), undeclared
export function receiverGroup(posType) {
  if (posType === 8) return "galileo";
  if (posType === 1) return "gps";
  if (posType === 2 || posType === 3) return "gps-glonass";
  if (posType === 6 || posType === 15) return "internal";
  return "undeclared";
}

// "Not available" values of the standard: speed 102.3 knots, course 360°, heading 511°
export const speed = (sog) => (sog == null || sog >= 102.2 ? null : sog);
export const course = (cog) => (cog == null || cog >= 360 ? null : cog);
export const heading = (h) => (h == null || h >= 360 ? null : h);

// Length in metres: distance of the antenna from the bow (A) plus that from the stern (B)
export function length(info) {
  const l = (info?.referencePointA || 0) + (info?.referencePointB || 0);
  return l > 0 ? l : null;
}

// AIS names have trailing spaces and "@" padding
export const clean = (text) => (text || "").replace(/@+/g, "").trim();

// Only ship MMSIs (9 digits, first digit 2–7): no virtual buoys, coastal stations, SAR aircraft
export const isShip = (mmsi) => mmsi >= 200000000 && mmsi < 800000000;
