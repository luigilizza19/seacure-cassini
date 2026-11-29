// Recorded tracks (prepared by pipeline/08_recorded_tracks.ipynb): one position every 2 minutes per ship inside the
// recording windows, as encoded polylines. Loaded only when needed (about 1 MB) and decoded ship by ship.

let data = null;
let loading = null;
let epoch = 0;
const decoded = new Map();

export function loadTracks() {
  if (!loading) {
    loading = fetch("data/tracks.json")
      .then((r) => { if (!r.ok) throw new Error(`tracks.json: HTTP ${r.status}`); return r.json(); })
      .then((d) => { data = d; epoch = Date.parse(d.epoch); return d; });
  }
  return loading;
}

export const tracksLoaded = () => data != null;
export const recordedWindows = () => data?.windows ?? [];
export const trackedShips = () => Object.keys(data?.tracks ?? {}).map(Number);

// Encoded polyline with 4 values per position (minutes, lat x 1e5, lon x 1e5, speed x 10), each as a difference
function decode(text) {
  const values = [];
  let i = 0;
  while (i < text.length) {
    let result = 0;
    let shift = 0;
    let b;
    do {
      b = text.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    values.push(result & 1 ? ~(result >> 1) : result >> 1);
  }
  const rows = [];
  const prev = [0, 0, 0, 0];
  for (let k = 0; k < values.length; k += 4) {
    for (let j = 0; j < 4; j++) prev[j] += values[k + j];
    rows.push([epoch + prev[0] * 60_000, prev[1] / 1e5, prev[2] / 1e5, prev[3] === 1023 ? null : prev[3] / 10]);
  }
  return rows;
}

// All the recorded positions of a ship: [[ms, lat, lon, sog], ...] in time order
export function trackOf(mmsi) {
  const key = String(mmsi);
  if (!data?.tracks[key]) return [];
  if (!decoded.has(key)) decoded.set(key, data.tracks[key].flatMap(decode).sort((a, b) => a[0] - b[0]));
  return decoded.get(key);
}

// Positions between two moments (ms)
export const pointsBetween = (mmsi, from, to) => trackOf(mmsi).filter((p) => p[0] >= from && p[0] <= to);
