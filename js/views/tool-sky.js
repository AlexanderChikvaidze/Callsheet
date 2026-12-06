// Sun position math, place search, weather and nearest hospital — shared by Sun & Weather and Call Sheet.
// Sun math follows the standard NOAA / Astronomical Almanac approximations (accurate to about a minute).
// Weather + place search: Open-Meteo (free, no key). Hospitals: OpenStreetMap via Overpass.

const PI = Math.PI, rad = PI / 180, dayMs = 864e5, J1970 = 2440588, J2000 = 2451545, J0 = 0.0009;
const e = rad * 23.4397; // obliquity of the Earth
const toDays = (date) => date.valueOf() / dayMs - 0.5 + J1970 - J2000;
const fromJulian = (j) => new Date((j + 0.5 - J1970) * dayMs);
const declination = (l) => Math.asin(Math.sin(e) * Math.sin(l));
const rightAscension = (l) => Math.atan2(Math.sin(l) * Math.cos(e), Math.cos(l));
const meanAnomaly = (d) => rad * (357.5291 + 0.98560028 * d);
const eclipticLongitude = (M) => {
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  return M + C + rad * 102.9372 + PI;
};
const sidereal = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;

/** Sun position: altitude (degrees above horizon) and azimuth (compass bearing, 0 = north, 90 = east). */
export function sunPosition(date, lat, lng) {
  const lw = rad * -lng, phi = rad * lat, d = toDays(date);
  const L = eclipticLongitude(meanAnomaly(d));
  const dec = declination(L), ra = rightAscension(L);
  const H = sidereal(d, lw) - ra;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { altitude: alt / rad, azimuth: ((az / rad) + 180 + 360) % 360 };
}

/** Times for the day around `date`: sunrise/sunset, golden + blue hours, solar noon. Missing = sun never gets there. */
export function sunTimes(date, lat, lng) {
  const lw = rad * -lng, phi = rad * lat, d = toDays(date);
  const n = Math.round(d - J0 - lw / (2 * PI));
  const ds = J0 + lw / (2 * PI) + n;
  const M = meanAnomaly(ds), L = eclipticLongitude(M), dec = declination(L);
  const Jnoon = J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const at = (angle) => {
    const c = (Math.sin(angle * rad) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    if (c < -1 || c > 1) return [null, null];
    const w = Math.acos(c);
    const Jset = J2000 + (J0 + (w + lw) / (2 * PI) + n) + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    return [fromJulian(Jnoon - (Jset - Jnoon)), fromJulian(Jset)];
  };
  const [sunrise, sunset] = at(-0.833);
  const [blueStart, blueEnd] = at(-6);      // civil twilight edge
  const [goldStart, goldEnd] = at(-4);      // golden hour begins as blue hour ends
  const [goldHigh, goldHighEnd] = at(6);    // sun 6° up = end of morning golden hour
  return {
    noon: fromJulian(Jnoon),
    sunrise, sunset,
    dawnBlue: [blueStart, goldStart], duskBlue: [goldEnd, blueEnd],
    dawnGold: [goldStart, goldHigh], duskGold: [goldHighEnd, goldEnd],
    dawn: blueStart, dusk: blueEnd,
    maxAltitude: 90 - Math.abs(lat - dec / rad),
  };
}

// ── Time zones ────────────────────────────────────────────────
export const deviceTZ = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
/** Minutes the zone is ahead of UTC at that instant. */
export function tzOffset(tz, instant = new Date()) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(instant).map((x) => [x.type, x.value]));
    const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return Math.round((asUTC - instant.getTime()) / 6e4);
  } catch { return -instant.getTimezoneOffset(); }
}
/** The instant of local midnight for a YYYY-MM-DD date in a zone. */
export function localMidnight(iso, tz) {
  const [y, m, d] = iso.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, 0);
  const off = tzOffset(tz, new Date(guess + 12 * 36e5));
  return new Date(guess - off * 6e4);
}
export const fmtTime = (date, tz) => date ? new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit", timeZone: tz }).format(date) : "—";
export const fmtHour = (date, tz) => new Intl.DateTimeFormat([], { hour: "numeric", timeZone: tz }).format(date);
export function fmtSpan(ms) {
  if (ms == null || isNaN(ms)) return "—";
  const m = Math.round(ms / 6e4);
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m} min`;
}
export function compass(deg) {
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
}

// ── Place search ──────────────────────────────────────────────
export async function searchPlaces(q) {
  q = q.trim();
  if (q.length < 2) return [];
  // Street addresses (with a number) go to OpenStreetMap; city / neighborhood names to Open-Meteo.
  if (/\d/.test(q)) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&q=${encodeURIComponent(q)}`, { headers: { "Accept-Language": navigator.language || "en" } });
      const js = await r.json();
      if (js.length) return js.map((x) => ({
        name: x.name || x.display_name.split(",")[0], detail: x.display_name.split(",").slice(1, 4).join(",").trim(),
        address: x.display_name, lat: +x.lat, lng: +x.lon, tz: null,
      }));
    } catch {}
  }
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&format=json&name=${encodeURIComponent(q)}`);
  const js = await r.json();
  return (js.results || []).map((x) => ({
    name: x.name, detail: [x.admin1, x.country].filter(Boolean).join(", "),
    address: [x.name, x.admin1, x.country].filter(Boolean).join(", "), lat: x.latitude, lng: x.longitude, tz: x.timezone || null,
  }));
}

// ── Weather (Open-Meteo, up to 16 days ahead) ────────────────
export const FORECAST_DAYS = 16;
export async function weatherFor(lat, lng, iso, { fahrenheit = true } = {}) {
  const u = new URL("https://api.open-meteo.com/v1/forecast");
  Object.entries({
    latitude: lat.toFixed(4), longitude: lng.toFixed(4), timezone: "auto", start_date: iso, end_date: iso,
    hourly: "temperature_2m,apparent_temperature,precipitation_probability,precipitation,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code,is_day,relative_humidity_2m,visibility",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max",
    temperature_unit: fahrenheit ? "fahrenheit" : "celsius", wind_speed_unit: fahrenheit ? "mph" : "kmh", precipitation_unit: fahrenheit ? "inch" : "mm",
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u);
  const js = await r.json();
  if (js.error) throw new Error(js.reason || "Weather unavailable");
  const H = js.hourly || {};
  const hours = (H.time || []).map((t, i) => ({
    hour: +t.slice(11, 13), temp: H.temperature_2m[i], feels: H.apparent_temperature[i], rainChance: H.precipitation_probability?.[i] ?? null,
    rain: H.precipitation[i], cloud: H.cloud_cover[i], wind: H.wind_speed_10m[i], gust: H.wind_gusts_10m[i], windDir: H.wind_direction_10m[i],
    code: H.weather_code[i], day: !!H.is_day[i], humidity: H.relative_humidity_2m?.[i], visibility: H.visibility?.[i],
  }));
  const D = js.daily || {};
  return {
    tz: js.timezone, hours,
    day: D.time?.length ? {
      code: D.weather_code[0], hi: D.temperature_2m_max[0], lo: D.temperature_2m_min[0], rainChance: D.precipitation_probability_max[0],
      rain: D.precipitation_sum[0], wind: D.wind_speed_10m_max[0], gust: D.wind_gusts_10m_max[0], uv: D.uv_index_max[0],
    } : null,
    units: { temp: fahrenheit ? "°F" : "°C", wind: fahrenheit ? "mph" : "km/h", rain: fahrenheit ? "in" : "mm" },
  };
}
export function inForecastRange(iso) {
  const d = new Date(iso + "T12:00:00"), now = new Date();
  const diff = (d - new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)) / dayMs;
  return diff >= -1 && diff < FORECAST_DAYS;
}
/** WMO weather code → [label, icon] */
export function weatherLabel(code, day = true) {
  if (code == null) return ["—", "cloud"];
  if (code === 0) return [day ? "Clear" : "Clear", day ? "sun" : "moon"];
  if (code === 1) return ["Mostly clear", day ? "sun" : "moon"];
  if (code === 2) return ["Partly cloudy", "cloud"];
  if (code === 3) return ["Overcast", "cloud"];
  if (code === 45 || code === 48) return ["Fog", "fog"];
  if (code >= 51 && code <= 57) return ["Drizzle", "rain"];
  if (code >= 61 && code <= 67) return [code >= 65 ? "Heavy rain" : "Rain", "rain"];
  if (code >= 71 && code <= 77) return ["Snow", "snow"];
  if (code >= 80 && code <= 82) return ["Showers", "rain"];
  if (code === 85 || code === 86) return ["Snow showers", "snow"];
  if (code >= 95) return ["Thunderstorms", "storm"];
  return ["—", "cloud"];
}

// ── Nearest hospitals with an emergency room (OpenStreetMap) ─
export async function nearestHospitals(lat, lng, radiusM = 15000) {
  const q = `[out:json][timeout:15];(nwr["amenity"="hospital"](around:${radiusM},${lat},${lng}););out center tags 40;`;
  const r = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  const js = await r.json();
  const dist = (a, b) => {
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 6371e3 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  };
  return (js.elements || []).map((el) => {
    const t = el.tags || {};
    const p = { lat: el.lat ?? el.center?.lat, lng: el.lon ?? el.center?.lon };
    const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
    return {
      name: t.name || "Hospital", lat: p.lat, lng: p.lng,
      address: [street, t["addr:city"], t["addr:state"], t["addr:postcode"]].filter(Boolean).join(", "),
      phone: t.phone || t["contact:phone"] || "", er: t.emergency === "yes",
      meters: p.lat != null ? dist({ lat, lng }, p) : Infinity,
    };
  }).filter((x) => x.name !== "Hospital" || x.address)
    .sort((a, b) => (b.er - a.er) || (a.meters - b.meters))
    .slice(0, 5);
}
export const mapsLink = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
export const fmtDist = (m, imperial = true) => imperial ? `${(m / 1609.34).toFixed(m < 16093 ? 1 : 0)} mi` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
