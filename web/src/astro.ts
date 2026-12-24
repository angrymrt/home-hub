// Sun and moon, worked out on the panel: no service needed. DOM-free, so it can be tested.
const DAY_MS = 86_400_000;
const rad = Math.PI / 180;
const julian = (ms: number) => ms / DAY_MS + 2440587.5;
const fromJulian = (j: number) => new Date((j - 2440587.5) * DAY_MS);
const mod = (value: number, by: number) => ((value % by) + by) % by;

/** Degrees the sun's centre stands below (negative) or above the horizon at these moments. */
export const HORIZON = -0.833; // sunrise and sunset, allowing for the air bending the light
export const CIVIL = -6; // still light enough to see outside
export const GOLDEN = 6; // below this the light is low and warm

/**
 * The moments the sun passes a height on a date ("YYYY-MM-DD"), after the NOAA sunrise equation.
 * Accurate to about a minute. Undefined where the sun does not pass that height that day.
 */
export function sunTimes(date: string, latitude: number, longitude: number, height = HORIZON) {
  const n = Math.round(julian(Date.parse(`${date}T12:00:00Z`)) - 2451545.0);
  const meanTime = n - longitude / 360;
  const anomaly = mod(357.5291 + 0.98560028 * meanTime, 360) * rad;
  const centre = 1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly);
  const ecliptic = mod(anomaly / rad + centre + 180 + 102.9372, 360) * rad;
  const noon = 2451545.0 + meanTime + 0.0053 * Math.sin(anomaly) - 0.0069 * Math.sin(2 * ecliptic);
  const declination = Math.asin(Math.sin(ecliptic) * Math.sin(23.4397 * rad));
  const hour =
    (Math.sin(height * rad) - Math.sin(latitude * rad) * Math.sin(declination)) /
    (Math.cos(latitude * rad) * Math.cos(declination));
  if (Math.abs(hour) > 1) return undefined;
  const half = Math.acos(hour) / rad / 360;
  return { rise: fromJulian(noon - half), noon: fromJulian(noon), set: fromJulian(noon + half) };
}

export const moonNames = [
  'New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous',
  'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent',
] as const;

/**
 * The moment of a new moon (whole k), first quarter (k + 0.25), full moon (k + 0.5) or last
 * quarter (k + 0.75), after Meeus, Astronomical Algorithms, ch. 49, main terms: within an hour or so.
 */
function moonPhaseTime(k: number): Date {
  const t = k / 1236.85;
  const sun = (2.5534 + 29.1053567 * k) * rad;
  const anomaly = (201.5643 + 385.81693528 * k) * rad;
  const node = (160.7108 + 390.67050284 * k) * rad;
  const e = 1 - 0.002516 * t;
  const sin = Math.sin;
  const quarter = Math.round(mod(k, 1) * 4) % 4;
  let correction: number;
  if (quarter === 0 || quarter === 2) {
    const [a, b, c, d] = quarter === 0 ? [-0.4072, 0.17241, 0.01608, 0.01039] : [-0.40614, 0.17302, 0.01614, 0.01043];
    correction =
      a! * sin(anomaly) + b! * e * sin(sun) + c! * sin(2 * anomaly) + d! * sin(2 * node) +
      0.00739 * e * sin(anomaly - sun) - 0.00514 * e * sin(anomaly + sun) + 0.00208 * e * e * sin(2 * sun);
  } else {
    const w = 0.00306 - 0.00038 * e * Math.cos(sun) + 0.00026 * Math.cos(anomaly);
    correction =
      -0.62801 * sin(anomaly) + 0.17172 * e * sin(sun) - 0.01183 * e * sin(anomaly + sun) +
      0.00862 * sin(2 * anomaly) + 0.00804 * sin(2 * node) + 0.00454 * e * sin(anomaly - sun) +
      0.00204 * e * e * sin(2 * sun) - 0.0018 * sin(anomaly - 2 * node) - 0.0007 * sin(anomaly + 2 * node) +
      (quarter === 1 ? w : -w);
  }
  return fromJulian(2451550.09766 + 29.530588861 * k + 0.00015437 * t * t + correction);
}

/** How the moon looks now, and the coming new moon, quarters and full moon. */
export function moon(now: Date) {
  // Quarter steps counted from the new moon of January 2000, starting safely in the past.
  let step = Math.floor(((julian(now.getTime()) - 2451550.1) / 29.530588861) * 4) - 3;
  while (moonPhaseTime((step + 1) / 4) <= now) step += 1;
  const last = moonPhaseTime(step / 4);
  const upcoming = [1, 2, 3, 4].map((i) => ({ name: moonNames[mod(step + i, 4) * 2]!, date: moonPhaseTime((step + i) / 4) }));
  const next = upcoming[0]!;
  const fraction = (now.getTime() - last.getTime()) / (next.date.getTime() - last.getTime());
  const phase = mod((step + fraction) / 4, 1); // 0 new, 0.5 full
  // Within a day of a quarter it carries that name; in between it has the name of the stretch.
  const near = now.getTime() - last.getTime() < DAY_MS ? mod(step, 4) * 2
    : next.date.getTime() - now.getTime() < DAY_MS ? mod(step + 1, 4) * 2
    : mod(step, 4) * 2 + 1;
  return {
    phase,
    name: moonNames[near]!,
    lit: Math.round(((1 - Math.cos(2 * Math.PI * phase)) / 2) * 100),
    upcoming,
  };
}

/** SVG path of the lit part of a moon of radius 40 around (0, 0), as seen from the north. */
export function moonPath(phase: number): string {
  const waxing = phase < 0.5;
  const p = waxing ? phase : 1 - phase;
  const width = Math.abs(Math.cos(2 * Math.PI * p)) * 40;
  // Lit on the right while waxing and on the left while waning.
  const limb = waxing ? 1 : 0;
  const terminator = p < 0.25 ? 1 - limb : limb;
  return `M0,-40 A40,40 0 0 ${limb} 0,40 A${width.toFixed(1)},40 0 0 ${terminator} 0,-40 Z`;
}
