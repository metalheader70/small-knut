// 작은 교통대 — 하늘 계산: 해 위치(날짜·시각·위치), 해 높이에 따른 빛, 계절, 실시간 날씨
// scene.js 가 쓴다. three.js 에 기대지 않는 순수 계산만 둔다.

export const SITE = { lat: 36.97, lon: 127.87, name: '충주' };      // 한국교통대학교 충주캠퍼스 (소수 둘째 자리까지만)

// ---------------------------------------------------------------- 해 위치 (천문 근사식, 오차 1° 미만)
const KST = 9 * 3600000;
export const seoulClock = instant => new Date(new Date(instant).getTime() + KST);
export function seoulHour(date, hour) {
  const d = seoulClock(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - KST + hour * 3600000);
}
export function seasonDate(date, season) {
  if (season === 'live') return date;
  const d = seoulClock(date);
  return new Date(Date.UTC(d.getUTCFullYear(), 0, SEASON_DOY[season], d.getUTCHours(),
    d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()) - KST);
}
const R = Math.PI / 180;
export function sunPosition(date, lat = SITE.lat, lon = SITE.lon) {
  const d = date.getTime() / 86400000 - 0.5 + 2440588 - 2451545;          // J2000 기준 일수
  const M = R * (357.5291 + 0.98560028 * d);
  const C = R * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + R * 102.9372 + Math.PI;                               // 황경
  const e = R * 23.4397;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  const lw = -lon * R, phi = lat * R;
  const H = R * (280.16 + 360.9856235 * d) - lw - ra;                      // 시간각
  const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const azS = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));   // 남쪽 기준, 서쪽으로 +
  return { az: ((azS / R + 180) % 360 + 360) % 360, el: el / R };         // az: 북쪽 0°, 시계 방향
}
// 그날 해가 지는 시각(시, 현지 시계 기준). 못 찾으면 18
export function sunsetHour(date) {
  const d0 = seoulHour(date, 12);
  let prev = sunPosition(d0).el;
  for (let m = 5; m <= 12 * 60; m += 5) {
    const el = sunPosition(new Date(d0.getTime() + m * 60000)).el;
    if (prev > 0 && el <= 0) return 12 + m / 60;
    prev = el;
  }
  return 18;
}

// ---------------------------------------------------------------- 해 높이 -> 빛 (그림 색조)
// sun: 직사광 색, sunI: 세기, sky/gnd: 하늘빛·땅 반사빛, tint: 지면·지붕 그림에 곱하는 색, bg: 바탕, glow: 창 불빛, lamps: 가로등
const KEYS = [
  { el: -18, sun: [0.52, 0.62, 0.95], sunI: 0.75, sky: [0.20, 0.27, 0.48], gnd: [0.10, 0.12, 0.20], hemiI: 1.05, tint: [0.42, 0.50, 0.78], bg: [0.063, 0.086, 0.125], glow: 1.5, lamps: 1 },
  { el: -6,  sun: [0.60, 0.60, 0.90], sunI: 0.45, sky: [0.42, 0.42, 0.62], gnd: [0.20, 0.18, 0.24], hemiI: 1.15, tint: [0.62, 0.62, 0.82], bg: [0.20, 0.21, 0.30], glow: 1.2, lamps: 1 },
  { el: -3,  sun: [0.80, 0.60, 0.70], sunI: 0.15, sky: [0.66, 0.55, 0.62], gnd: [0.32, 0.27, 0.31], hemiI: 1.20, tint: [0.78, 0.70, 0.78], bg: [0.52, 0.46, 0.48], glow: 1.0, lamps: 0.9 },
  { el: 0,   sun: [1.00, 0.55, 0.32], sunI: 1.20, sky: [0.95, 0.70, 0.62], gnd: [0.45, 0.36, 0.38], hemiI: 1.25, tint: [0.95, 0.80, 0.72], bg: [0.88, 0.74, 0.66], glow: 0.7, lamps: 0.6 },
  { el: 6,   sun: [1.00, 0.70, 0.42], sunI: 2.40, sky: [0.98, 0.80, 0.68], gnd: [0.62, 0.50, 0.46], hemiI: 1.25, tint: [1.00, 0.88, 0.74], bg: [0.93, 0.84, 0.74], glow: 0.25, lamps: 0 },
  { el: 15,  sun: [1.00, 0.86, 0.66], sunI: 2.30, sky: [0.92, 0.88, 0.86], gnd: [0.72, 0.62, 0.54], hemiI: 1.28, tint: [1.00, 0.95, 0.88], bg: [0.92, 0.88, 0.81], glow: 0, lamps: 0 },
  { el: 35,  sun: [1.00, 0.955, 0.87], sunI: 2.15, sky: [0.86, 0.92, 1.00], gnd: [0.80, 0.72, 0.60], hemiI: 1.30, tint: [1, 1, 1], bg: [0.914, 0.898, 0.855], glow: 0, lamps: 0 },
];
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
export function lightFor(sunEl, sunAz, w = {}) {
  const el = Math.max(KEYS[0].el, Math.min(KEYS[KEYS.length - 1].el, sunEl));
  let i = 0; while (i < KEYS.length - 2 && el > KEYS[i + 1].el) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = (el - a.el) / (b.el - a.el);
  const L = { sunI: mix(a.sunI, b.sunI, t), hemiI: mix(a.hemiI, b.hemiI, t), glow: mix(a.glow, b.glow, t), lamps: mix(a.lamps, b.lamps, t) };
  for (const k of ['sun', 'sky', 'gnd', 'tint', 'bg']) L[k] = mix3(a[k], b[k], t);
  // 빛이 오는 방향: 해가 떠 있으면 해(너무 낮으면 4° 로), 지면 달빛(해 반대쪽 하늘)
  if (sunEl > -3) { L.az = sunAz; L.el = Math.max(sunEl, 4); } else { L.az = (sunAz + 180) % 360; L.el = 42; }
  // 날씨: 구름이 끼면 직사광이 줄고 색이 빠진다. 비가 오면 젖어서 조금 어둡다. 안개는 뿌옇게
  const c = Math.max(0, Math.min(1, w.cloud ?? 0)), wet = w.kind === 'rain' ? (w.intensity ?? 0.6) : 0, fog = w.kind === 'fog' ? 1 : 0;
  const day = Math.max(0, Math.min(1, (sunEl + 6) / 12));                 // 낮일수록 구름 영향이 큼
  L.sunI *= 1 - 0.82 * c * day - 0.3 * fog * day;
  L.sun = mix3(L.sun, [lum(L.sun), lum(L.sun), lum(L.sun) * 1.03], 0.6 * c);
  L.hemiI *= 1 + 0.10 * c * day;
  const g = lum(L.tint) * (1 - 0.14 * c * day - 0.10 * wet);
  L.tint = mix3(L.tint.map((v) => v * (1 - 0.10 * wet)), [g * 0.95, g * 0.97, g * 1.02], 0.55 * c + 0.25 * fog);
  const gb = lum(L.bg);
  L.bg = mix3(L.bg, [gb * 0.93, gb * 0.95, gb * 0.99], 0.75 * c + 0.2 * fog);
  if (fog) { L.tint = mix3(L.tint, [0.9, 0.91, 0.93].map((v) => v * Math.max(lum(L.tint), 0.3)), 0.35); }
  L.glow = Math.max(L.glow, 0.5 * c * (1 - day) + 0.35 * Math.max(c - 0.6, 0) * day * 2.5);    // 흐린 날은 낮에도 불 켠 창이 조금
  return L;
}
export const timeOfDay = (el) => (el < -4 ? 'night' : el < 8 ? 'golden' : 'day');

// ---------------------------------------------------------------- 계절 (날짜에 따라 이어서 바뀜)
// 각 단계: 중심 날짜(연중 일수), 이름, 큰 계절, 잎 떨어진 정도 bare, 풀·숲 바닥 색(ground)과 바꾸는 세기(amt)
export const PHASES = [
  { doy: 15,  key: 'winter', label: '한겨울',     bare: 1.0,  ground: [0.74, 0.66, 0.50], amt: 0.90 },
  { doy: 80,  key: 'spring', label: '이른 봄',    bare: 0.6,  ground: [0.72, 0.70, 0.46], amt: 0.60 },
  { doy: 100, key: 'spring', label: '꽃 피는 봄', bare: 0.1,  ground: [0.66, 0.78, 0.42], amt: 0.25 },
  { doy: 135, key: 'spring', label: '늦봄',       bare: 0,    ground: [0.55, 0.75, 0.35], amt: 0.0 },
  { doy: 200, key: 'summer', label: '한여름',     bare: 0,    ground: [0.36, 0.60, 0.28], amt: 0.25 },
  { doy: 265, key: 'autumn', label: '초가을',     bare: 0,    ground: [0.62, 0.68, 0.32], amt: 0.25 },
  { doy: 300, key: 'autumn', label: '단풍철',     bare: 0.1,  ground: [0.86, 0.60, 0.26], amt: 0.60 },
  { doy: 328, key: 'autumn', label: '늦가을',     bare: 0.6,  ground: [0.72, 0.56, 0.34], amt: 0.85 },
  { doy: 352, key: 'winter', label: '초겨울',     bare: 0.95, ground: [0.74, 0.65, 0.48], amt: 0.90 },
];
export function dayOfYear(date) {
  const d = seoulClock(date);
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
}
export const SEASON_DOY = { winter: 15, spring: 108, summer: 200, autumn: 300 };
// -> { key, label, a: 단계 번호, b: 다음 단계 번호, t: 섞는 비율, bare, ground, amt }
export function seasonAt(doy) {
  const n = PHASES.length;
  let i = n - 1;
  for (let k = 0; k < n; k++) if (doy >= PHASES[k].doy) i = k;
  if (doy < PHASES[0].doy) i = n - 1;
  const A = PHASES[i], B = PHASES[(i + 1) % n];
  const span = ((B.doy - A.doy) + 365) % 365 || 365, pos = ((doy - A.doy) + 365) % 365;
  const t = Math.max(0, Math.min(1, pos / span));
  const near = t < 0.5 ? A : B;
  return { key: near.key, label: near.label, a: i, b: (i + 1) % n, t, bare: mix(A.bare, B.bare, t), ground: mix3(A.ground, B.ground, t), amt: mix(A.amt, B.amt, t) };
}
// 나무 한 그루의 잎 색(RGB 0~1, sRGB). base: 사진에서 뽑은 초록, r1: 수종 난수(늘푸른나무 여부), r2: 개체 난수
const AUTUMN = [[0.93, 0.76, 0.25], [0.90, 0.52, 0.20], [0.78, 0.25, 0.18], [0.66, 0.44, 0.24], [0.55, 0.62, 0.28]];
function leafAt(phase, base, r1, r2) {
  if (r1 < 0.22) {                                                         // 늘푸른나무: 사철 짙은 초록, 겨울엔 조금 탁하게
    const k = phase.key === 'winter' ? 0.80 : 0.90;
    return [base[0] * 0.62 * k, base[1] * 0.78 * k, base[2] * 0.70 * k];
  }
  switch (phase.label) {
    case '한겨울': case '초겨울': return [0.50 + r2 * 0.06, 0.44 + r2 * 0.05, 0.38 + r2 * 0.04];   // 잎 없는 가지 색
    case '이른 봄': return [0.66 + r2 * 0.08, 0.70 + r2 * 0.08, 0.46];
    case '꽃 피는 봄': return r2 < 0.10 ? [0.98, 0.80, 0.86] : r2 < 0.18 ? [0.97, 0.95, 0.90] : r2 < 0.24 ? [0.96, 0.88, 0.42] : [0.60 + r2 * 0.1, 0.80, 0.40];
    case '늦봄': return [base[0] * 1.04, base[1] * 1.04, base[2]];
    case '한여름': return [base[0] * 0.80, base[1] * 0.92, base[2] * 0.82];
    case '초가을': return [base[0] * 0.95 + 0.06, base[1] * 0.94, base[2] * 0.80];
    case '단풍철': return AUTUMN[Math.min(AUTUMN.length - 1, Math.floor(r2 * AUTUMN.length))];
    default: {                                                             // 늦가을: 갈색·황토, 일부는 아직 붉음
      const c = r2 < 0.2 ? [0.70, 0.34, 0.20] : r2 < 0.5 ? [0.72, 0.56, 0.26] : [0.58, 0.44, 0.28];
      return c;
    }
  }
}
export function leafColor(season, base, r1, r2) {
  return mix3(leafAt(PHASES[season.a], base, r1, r2), leafAt(PHASES[season.b], base, r1, r2), season.t);
}

// ---------------------------------------------------------------- 실시간 날씨 (Open-Meteo, 키 없이 쓰는 공개 예보 API. 위치 좌표만 보냄)
const WMO = (c) => (c === 0 ? ['clear', '맑음'] : c <= 2 ? ['clear', '구름 조금'] : c === 3 ? ['cloudy', '흐림'] : c <= 48 ? ['fog', '안개']
  : c <= 57 ? ['rain', '이슬비'] : c <= 67 ? ['rain', '비'] : c <= 77 ? ['snow', '눈'] : c <= 82 ? ['rain', '소나기'] : c <= 86 ? ['snow', '눈'] : ['rain', '뇌우']);
export async function fetchWeather(lat = SITE.lat, lon = SITE.lon) {
  const vars = 'temperature_2m,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m';
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${vars}&hourly=snow_depth&forecast_hours=1&wind_speed_unit=ms&timezone=Asia%2FSeoul`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('weather http ' + res.status);
  const j = await res.json(), c = j.current || {};
  const [kind, label] = WMO(c.weather_code ?? 0);
  const rain = (c.rain ?? 0) + (c.showers ?? 0), snow = c.snowfall ?? 0;      // mm, cm (지난 15분~1시간)
  const intensity = kind === 'rain' ? Math.max(0.3, Math.min(1, rain / 3 + 0.3)) : kind === 'snow' ? Math.max(0.35, Math.min(1, snow / 1.5 + 0.35)) : 0;
  return { kind, label, intensity, cloud: Math.max((c.cloud_cover ?? 0) / 100, kind === 'rain' || kind === 'snow' ? 0.85 : 0), temp: c.temperature_2m ?? null,
    wind: c.wind_speed_10m ?? 0, windDir: c.wind_direction_10m ?? 0, precip: c.precipitation ?? 0, snowDepth: j.hourly?.snow_depth?.[0] ?? 0, code: c.weather_code ?? 0, time: c.time || null };
}
export const MANUAL_WEATHER = {
  clear:  { kind: 'clear', label: '맑음', intensity: 0, cloud: 0.05, wind: 1.5, windDir: 270, snowDepth: 0 },
  cloudy: { kind: 'cloudy', label: '흐림', intensity: 0, cloud: 0.95, wind: 2.5, windDir: 250, snowDepth: 0 },
  rain:   { kind: 'rain', label: '비', intensity: 0.8, cloud: 1, wind: 4, windDir: 240, snowDepth: 0 },
  snow:   { kind: 'snow', label: '눈', intensity: 0.8, cloud: 1, wind: 2, windDir: 300, snowDepth: 0.08 },
  fog:    { kind: 'fog', label: '안개', intensity: 0, cloud: 0.8, wind: 0.5, windDir: 0, snowDepth: 0 },
};
