// Sun position (NOAA solar calculator equations, accuracy ≈ 0.01° for 1950–2050) and shadow footprints for the
// sun/shadow study. Times are civil time in Poland (Europe/Warsaw: CET UTC+1, CEST UTC+2 from the last Sunday of
// March to the last Sunday of October), so "12:00 on 21 June" means what the owner reads on a clock.
import type { XY } from '../../contracts/geo';

const RAD = Math.PI / 180;

const lastSunday = (y: number, m: number) => { const d = new Date(Date.UTC(y, m + 1, 0)); return d.getUTCDate() - d.getUTCDay(); };
/** UTC offset (hours) of Polish civil time on a date. */
export function warsawOffset(date: string, time = '12:00'): number {
  const [y, m, d] = date.split('-').map(Number), [hh] = time.split(':').map(Number);
  const start = lastSunday(y, 2), end = lastSunday(y, 9);
  const afterStart = m - 1 > 2 || (m - 1 === 2 && (d > start || (d === start && hh >= 2)));
  const beforeEnd = m - 1 < 9 || (m - 1 === 9 && (d < end || (d === end && hh < 3)));
  return afterStart && beforeEnd ? 2 : 1;
}

/** Solar azimuth (deg clockwise from TRUE north) and elevation (deg) at lon/lat for a Polish civil date/time. */
export function sunPosition(lon: number, lat: number, date: string, time: string): { azimuth: number; elevation: number } {
  const [y, mo, d] = date.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
  const utcMs = Date.UTC(y, mo - 1, d, hh, mm) - warsawOffset(date, time) * 3600_000;
  const jd = utcMs / 86400000 + 2440587.5, T = (jd - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * RAD) * 0.000289;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * T) * RAD);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos((125.04 - 1934.136 * T) * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));
  const yy = Math.tan((eps / 2) * RAD) ** 2;
  const eqTime = 4 / RAD * (yy * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD) + 4 * e * yy * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD) - 0.5 * yy * yy * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD));
  const utcMin = ((utcMs / 60000) % 1440 + 1440) % 1440;
  const tst = (utcMin + eqTime + 4 * lon + 1440) % 1440;
  const ha = (tst / 4 < 0 ? tst / 4 + 180 : tst / 4 - 180) * RAD;
  const cosZ = Math.sin(lat * RAD) * Math.sin(decl) + Math.cos(lat * RAD) * Math.cos(decl) * Math.cos(ha);
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZ)));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat * RAD) - Math.tan(decl) * Math.cos(lat * RAD)) / RAD + 180;
  let elev = 90 - zen / RAD;
  { const te = Math.tan(elev * RAD);
    const corr = elev > 5 ? 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5 : elev > -0.575 ? 1735 + elev * (-518.2 + elev * (103.4 + elev * (-12.79 + elev * 0.711))) : -20.774 / te;
    if (elev < 85) elev += corr / 3600; }
  return { azimuth: (az + 360) % 360, elevation: elev };
}

/** Sunrise/sunset (civil hh:mm) by scanning elevation at 1-minute steps (robust, no edge cases at 54° N). */
export function sunTimes(lon: number, lat: number, date: string): { sunrise?: string; sunset?: string } {
  let prev = sunPosition(lon, lat, date, '00:00').elevation, rise: string | undefined, set: string | undefined;
  for (let m = 1; m < 1440; m++) {
    const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, e = sunPosition(lon, lat, date, t).elevation;
    if (prev < -0.833 && e >= -0.833 && !rise) rise = t;
    if (prev >= -0.833 && e < -0.833) set = t;
    prev = e;
  }
  return { ...(rise ? { sunrise: rise } : {}), ...(set ? { sunset: set } : {}) };
}

/** Plan vector (PCS mm per mm of height) along which shadows fall, given the plan bearing of true north. */
export function shadowVector(azimuthTrue: number, elevation: number, trueNorthDeg: number): XY | null {
  if (elevation <= 0.5) return null;
  const b = (trueNorthDeg + azimuthTrue) * RAD;          // sun direction as a bearing from plan "up" (−y)
  const k = 1 / Math.tan(elevation * RAD);
  return [-Math.sin(b) * k, Math.cos(b) * k];            // opposite to the sun: (sin b, −cos b) negated
}

/** Shadow of a vertical prism (outline at ground, height h mm) as quads + the translated roof outline. */
export function prismShadow(outline: XY[], height_mm: number, v: XY): XY[][] {
  const d: XY = [v[0] * height_mm, v[1] * height_mm];
  const top = outline.map(p => [p[0] + d[0], p[1] + d[1]] as XY);
  const quads: XY[][] = outline.map((p, i) => { const q = outline[(i + 1) % outline.length]; return [p, q, [q[0] + d[0], q[1] + d[1]], [p[0] + d[0], p[1] + d[1]]]; });
  return [top, ...quads];
}
