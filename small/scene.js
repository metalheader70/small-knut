// 작은 교통대 — 3D 장면 (three.js)
//  지면: 일러스트화한 정사영상 4x4 조각을 수치지도 지형에 씌움 · 건물: 수치지도 외곽선 LOD2 블록(지붕 = 지면 그림, 벽 = 그려 넣은 창 모듈)
//  나무·자동차·가로등: 3D 로 올림 · 카메라: 직교(등각) 투영, 끌기 이동 / 오른쪽 끌기 회전 / 휠 확대
//  화면(UI)은 small/ui.js 가 window.Small API 로 붙는다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import * as ENV from './env.js';
import { buildStructures } from './structures.js';

const BASE = new URL('./', import.meta.url);
const Q = new URLSearchParams(location.search);
const LITE = Q.has('lite');                       // 가벼운 모드: 지면 반해상도, 나무 절반
const HALF = 800;
// 장면 좌표(동 e, 북 n, 미터) <-> 위경도. 반경 800 m 안에서는 일차식으로 9 cm 안쪽까지 맞는다(EPSG:5186 에서 계산한 계수).
const GEO = { lat0: 36.97055362, lon0: 127.87145046, a: -8.2473884e-8, b: 9.009823e-6, c: 1.12288478e-5, d: 1.0272247e-7 };
const toLL = (e, n) => ({ lat: GEO.lat0 + GEO.a * e + GEO.b * n, lon: GEO.lon0 + GEO.c * e + GEO.d * n });
const fromLL = (lat, lon) => { const y = lat - GEO.lat0, x = lon - GEO.lon0, det = GEO.a * GEO.d - GEO.b * GEO.c; return { e: (GEO.d * y - GEO.b * x) / det, n: (GEO.a * x - GEO.c * y) / det }; };
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

// ---------------------------------------------------------------- 이벤트·API 뼈대
const handlers = {};
const Small = {
  on(t, f) { (handlers[t] ||= new Set()).add(f); }, off(t, f) { handlers[t]?.delete(f); },
  ready: false, stats: null, time: 'day', camera: null, places: [], layers: [],
};
const emit = (t, d) => { handlers[t]?.forEach((f) => { try { f(d); } catch (e) { console.error(e); } }); };
window.Small = Small;

// ---------------------------------------------------------------- 렌더러·카메라
const host = document.getElementById('map') || document.body;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
// 측정 주소에서만 그림자와 본 장면을 한 프레임으로 센다.
const measureTrees = new URLSearchParams(location.search).has('measureTrees');
if (measureTrees) {
  renderer.info.autoReset = false;
  Object.defineProperty(Small, 'renderInfo', { get: () => ({ ...renderer.info.render }) });
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none';
host.appendChild(renderer.domElement);
const canvas = renderer.domElement;
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 10, 9000);
const CAM_DIST = 3500;
let W = 1, H = 1;

const view = { e: 0, n: 0, h: 100, bearing: 24, tilt: 45, mpp: 1.2 };     // bearing: 카메라가 바라보는 방위(0=북, 시계 방향), tilt: 내려다보는 각
const LIM = { mppMin: 0.035, mppMax: 2.6, tiltMin: 15, tiltMax: 90 };
const rad = (d) => d * Math.PI / 180;
const fwd = () => new THREE.Vector3(Math.sin(rad(view.bearing)), 0, -Math.cos(rad(view.bearing)));
const right = () => new THREE.Vector3(Math.cos(rad(view.bearing)), 0, Math.sin(rad(view.bearing)));
let camDirty = true;

function applyCamera() {
  const t = rad(view.tilt), f = fwd();
  const dir = new THREE.Vector3(f.x * Math.cos(t), -Math.sin(t), f.z * Math.cos(t));
  const tgt = new THREE.Vector3(view.e, view.h, -view.n);
  camera.position.copy(tgt).addScaledVector(dir, -CAM_DIST);
  camera.up.copy(f);                     // 화면 위쪽 = 보는 방위(바로 내려다볼 때도 정해짐)
  camera.lookAt(tgt);
  const hw = W * view.mpp / 2, hh = H * view.mpp / 2;
  camera.left = -hw; camera.right = hw; camera.top = hh; camera.bottom = -hh;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  uDetail.value = clamp((0.16 - view.mpp) / 0.1, 0, 1);
  // 크게 확대했을 때 중심이 든 타일에만 자세한 나무를 쓴다.
  if (sandLods) for (const s of sandLods) {
    const near = view.mpp < 0.09 && Math.abs(view.e - s.e) <= s.half && Math.abs(view.n - s.n) <= s.half;
    s.im.geometry = s.g[near ? 0 : 1];
  }
}
// 화면 픽셀 오프셋(중심 기준, 오른쪽+/아래+) -> 지면(높이 view.h) 위의 e, n 변화량
function screenToGround(dx, dy) {
  const r = right(), f = fwd(), k = view.mpp, s = Math.sin(rad(view.tilt));
  return { e: r.x * dx * k + f.x * (-dy) * k / s, n: -(r.z * dx * k + f.z * (-dy) * k / s) };
}
function cameraInfo() {
  const q = [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]].map(([x, y]) => { const g = screenToGround(x, y); return [view.e + g.e, view.n + g.n]; });
  return { bearing: ((view.bearing % 360) + 360) % 360, tilt: view.tilt, mpp: view.mpp, center: { e: view.e, n: view.n }, quad: q };
}
function resize() {
  W = host.clientWidth || window.innerWidth; H = host.clientHeight || window.innerHeight;
  renderer.setSize(W, H, false);
  hiMat.resolution.set(W, H); hiMatUnder.resolution.set(W, H);
  camDirty = true;
}

// ---------------------------------------------------------------- 지형 높이
let dem = null, demN = 801;
function ground(e, n) {
  if (!dem) return 100;
  const fx = Math.min(Math.max((e + HALF) / 2, 0), demN - 1.001), fy = Math.min(Math.max((HALF - n) / 2, 0), demN - 1.001);
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
  const a = dem[j * demN + i], b = dem[j * demN + i + 1], c = dem[(j + 1) * demN + i], d = dem[(j + 1) * demN + i + 1];
  return ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty) / 100;
}

// ---------------------------------------------------------------- 조명·시간대
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.35;
const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
scene.add(sun, sun.target, hemi);
const light = ENV.lightFor(45, 135, {});          // 지금 화면에 쓰는 빛(목표값 lightTarget 쪽으로 부드럽게 따라감)
let lightTarget = light;
const uGlow = { value: 0 };
const uSeason = { value: new THREE.Vector4(0.2, 0.5, 0.1, 0) };   // xyz: 풀·숲 바닥의 계절 색(선형), w: 바꾸는 세기
const uSnow = { value: 0 };
const uSurfaceMask = { value: null };
const uDetail = { value: 0 };                                     // 땅 잔결 세기(가까이 볼수록 1)                                       // 쌓인 눈 0~1
const tintColor = new THREE.Color(1, 1, 1), bgColor = new THREE.Color();
const tintedMats = [];            // 지면·지붕: 시간대 색을 곱함
let lampMat = null;
function applyLight() {
  sun.color.setRGB(...light.sun); sun.intensity = light.sunI;
  hemi.color.setRGB(...light.sky); hemi.groundColor.setRGB(...light.gnd); hemi.intensity = light.hemiI;
  tintColor.setRGB(...light.tint);
  for (const m of tintedMats) m.color.copy(tintColor);
  scene.background = bgColor.setRGB(...light.bg);
  uGlow.value = light.glow;
  if (lampMat) { lampMat.opacity = 0.85 * light.lamps; lamps.visible = light.lamps > 0.01 && layerState.lights; }
}
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- 하늘 상태: 시각(실시간/지정), 날씨(실시간/지정), 계절(실시간/지정)
const env = {
  clock: 'live', hour: 12, weatherMode: 'live', seasonMode: 'live',
  date: new Date(), sun: { az: 135, el: 45 }, season: null, seasonKey: '',
  live: null, liveOk: false, liveAt: 0, liveErr: '',
};
{ // 주소로 하늘을 정할 수 있다(공유 링크가 씀): ?h=16.5 시각, &w=snow 날씨, &s=winter 계절
  const h = parseFloat(Q.get('h'));
  if (h >= 0 && h < 24) { env.clock = 'manual'; env.hour = h; }
  if (Object.hasOwn(ENV.MANUAL_WEATHER, Q.get('w') || '')) env.weatherMode = Q.get('w');
  if (Object.hasOwn(ENV.SEASON_DOY, Q.get('s') || '')) env.seasonMode = Q.get('s');
}
const envDate = () => env.clock === 'live' ? new Date() : ENV.seoulHour(new Date(), env.hour);
const weatherNow = () => (env.weatherMode !== 'live' ? ENV.MANUAL_WEATHER[env.weatherMode] : (env.live || ENV.MANUAL_WEATHER.clear));
const pad2 = (n) => String(n).padStart(2, '0');
function envSnapshot() {
  const w = weatherNow(), d = ENV.seoulClock(env.date), h = d.getUTCHours(), s = env.season;
  const clockText = `${env.seasonMode === 'live' ? `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ` : ''}${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${pad2(d.getUTCMinutes())}`;
  const wText = w.label + (env.weatherMode === 'live' && env.liveOk && w.temp != null ? ` ${Math.round(w.temp)}°` : '');
  return {
    clock: env.clock, hour: h + d.getUTCMinutes() / 60, date: env.date.toISOString(), clockText,
    sun: { az: env.sun.az, el: env.sun.el },
    weather: { mode: env.weatherMode, kind: w.kind, label: w.label, temp: w.temp ?? null, cloud: w.cloud, wind: w.wind ?? 0, windDir: w.windDir ?? 0, intensity: w.intensity || 0,
      ok: env.weatherMode !== 'live' || env.liveOk, error: env.liveErr, updated: env.liveAt ? new Date(env.liveAt).toISOString() : null },
    season: { mode: env.seasonMode, key: s?.key, label: s?.label },
    bg: '#' + bgColor.getHexString(),
    text: `${env.clock === 'live' ? '실시간' : '지정'} · ${clockText} · ${wText} · ${s?.label || ''}`,
  };
}
Object.defineProperty(Small, 'env', { get: envSnapshot });
let envMinute = -1;
function refreshEnv(force) {
  env.date = envDate();
  env.sun = ENV.sunPosition(ENV.seasonDate(env.date, env.seasonMode));
  lightTarget = ENV.lightFor(env.sun.el, env.sun.az, weatherNow());
  const doy = env.seasonMode === 'live' ? ENV.dayOfYear(env.date) : ENV.SEASON_DOY[env.seasonMode];
  const s = ENV.seasonAt(doy), key = `${s.a}_${s.b}_${s.t.toFixed(2)}`;
  if (key !== env.seasonKey) { env.season = s; env.seasonKey = key; applySeason(); }
  const tod = ENV.timeOfDay(env.sun.el);
  if (tod !== Small.time) { Small.time = tod; emit('time', { time: tod }); }
  const minute = Math.floor(env.date.getTime() / 60000);
  if (force || minute !== envMinute) { envMinute = minute; emit('env', envSnapshot()); }
}
async function loadWeather() {
  try {
    env.live = await ENV.fetchWeather(); env.liveOk = true; env.liveErr = '';
  } catch (e) { env.liveOk = false; env.liveErr = String(e?.message || e); console.warn('실시간 날씨를 가져오지 못했습니다', e); }
  env.liveAt = Date.now();
  refreshEnv(true);
}
Small.setClock = (v) => {
  if (v === 'live' || v == null) env.clock = 'live';
  else { env.clock = 'manual'; env.hour = Math.max(0, Math.min(23.99, +v)); }
  refreshEnv(true);
};
Small.setWeather = (m) => { env.weatherMode = Object.hasOwn(ENV.MANUAL_WEATHER, String(m)) ? m : 'live'; refreshEnv(true); };
Small.setSeason = (m) => { env.seasonMode = Object.hasOwn(ENV.SEASON_DOY, String(m)) ? m : 'live'; refreshEnv(true); };
Small.setTime = (t) => {                      // 예전 방식(낮/노을/밤 버튼)도 받는다
  const h = t === 'day' ? 13 : t === 'golden' ? ENV.sunsetHour(new Date()) - 0.7 : t === 'night' ? 22 : null;
  Small.setClock(h == null ? 'live' : h);
  emit('time', { time: Small.time });
};
// 계절: 나무 잎 색과 풀·숲 바닥 색
let seasonTrees = null;            // { mesh, base(Float32Array n*3), n }
const hash01 = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
function applySeason() {
  const s = env.season; if (!s) return;
  const c = new THREE.Color().setRGB(s.ground[0], s.ground[1], s.ground[2], THREE.SRGBColorSpace);
  uSeason.value.set(c.r, c.g, c.b, s.amt);
  uBare.value = s.bare || 0;
  if (seasonTrees) {
    const { mesh, base, n } = seasonTrees, C = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const col = ENV.leafColor(s, [base[i * 3], base[i * 3 + 1], base[i * 3 + 2]], hash01(i, 1), hash01(i, 2));
      mesh.setColorAt(i, C.setRGB(Math.min(col[0], 1), Math.min(col[1], 1), Math.min(col[2], 1), THREE.SRGBColorSpace));
    }
    mesh.instanceColor.needsUpdate = true;
  }
}
function seasonal(m, veg) {            // 지면·지붕 재질: 풀·숲은 계절 색으로, 눈이 쌓이면 희게
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSeason = uSeason; sh.uniforms.uSnow = uSnow; sh.uniforms.uDetail = uDetail;
    if (veg) sh.uniforms.uSurfaceMask = uSurfaceMask;
    // 가까이 볼 때 땅 그림(0.1~0.2 m 화소)이 흐릿하게 퍼져 보이지 않도록, 세계 좌표에 붙은 잔결(풀·흙·아스팔트 알갱이)을 얹는다
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSWp;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vSWp = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xz;
      #else
        vSWp = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;
      #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec4 uSeason;
uniform float uSnow;
${veg ? 'uniform sampler2D uSurfaceMask;' : ''}
uniform float uDetail;
varying vec2 vSWp;
float dh2( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float dn2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( dh2( i ), dh2( i + vec2( 1.0, 0.0 ) ), f.x ), mix( dh2( i + vec2( 0.0, 1.0 ) ), dh2( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 surfaceType = ${veg ? 'texture2D(uSurfaceMask, (vSWp + 800.0) / 1600.0).rg' : 'vec2(0.0)'};
        if ( uDetail > 0.001 ) {
          vec3 cd = diffuseColor.rgb / max( diffuse, vec3( 0.001 ) );
          float gv = smoothstep( 0.01, 0.06, cd.g - max( cd.r, cd.b ) );                 // 풀·숲 바닥이면 결을 더 세게
          float nz = dn2( vSWp * 6.0 ) * 0.55 + dn2( vSWp * 17.0 ) * 0.3 + dn2( vSWp * 41.0 ) * 0.15;
          diffuseColor.rgb *= 1.0 + ( nz - 0.5 ) * uDetail * mix( 0.14, 0.42, gv );
        }
        ${veg ? `{
          vec3 c0 = diffuseColor.rgb / max( diffuse, vec3( 0.001 ) );
          float vg = smoothstep( 0.012, 0.08, c0.g - max( c0.r, c0.b ) );
          float lm = dot( c0, vec3( 0.3, 0.59, 0.11 ) );
          vec3 sc = uSeason.rgb / max( dot( uSeason.rgb, vec3( 0.3, 0.59, 0.11 ) ), 0.05 );
          diffuseColor.rgb = mix( diffuseColor.rgb, lm * sc * diffuse, vg * uSeason.a * (1.0 - surfaceType.g) );
        }` : ''}
        {
          vec3 c1 = diffuseColor.rgb / max( diffuse, vec3( 0.001 ) );
          float l1 = dot( c1, vec3( 0.3, 0.59, 0.11 ) );
          float cover = mix( 0.42, 0.92, smoothstep( 0.06, 0.30, l1 ) );      // 어두운 아스팔트·그늘에는 덜 쌓여 길과 윤곽이 남는다
          vec3 snow = vec3( 0.97, 0.99, 1.04 ) * ( 0.86 + 0.20 * l1 ) * max( max( diffuse.r, diffuse.g ), diffuse.b ) * 1.10;
          diffuseColor.rgb = mix( diffuseColor.rgb, snow, uSnow * cover * (1.0 - surfaceType.r) );
        }`);
  };
  m.customProgramCacheKey = () => 'seasonal' + (veg ? 1 : 0);
  return m;
}
let lastAz = 0, lastEl = 0;
function stepLight(dt) {              // 빛을 목표값 쪽으로 부드럽게 옮김 (시각·날씨가 바뀌어도 툭 끊기지 않게)
  const k = 1 - Math.exp(-dt / 0.7), T = lightTarget;
  for (const key of ['sunI', 'hemiI', 'glow', 'lamps', 'el']) light[key] = lerp(light[key], T[key], k);
  light.az += ((((T.az - light.az) % 360) + 540) % 360 - 180) * k;
  for (const key of ['sun', 'sky', 'gnd', 'tint', 'bg']) light[key] = light[key].map((v, i) => lerp(v, T[key][i], k));
  applyLight();
  if (Math.abs(light.az - lastAz) > 0.02 || Math.abs(light.el - lastEl) > 0.02) { lastAz = light.az; lastEl = light.el; shadowDirty = true; }
  const w = weatherNow();              // 눈: 오는 동안 서서히 쌓이고, 그치면 서서히 녹음 (실시간 자료에 적설이 있으면 그만큼)
  const snowTarget = Math.max(Math.min((w.snowDepth || 0) / 0.05, 1), w.kind === 'snow' ? 0.85 : 0);
  uSnow.value = lerp(uSnow.value, snowTarget, 1 - Math.exp(-dt / (snowTarget > uSnow.value ? 6 : 10)));
}

// ---------------------------------------------------------------- 비·눈 입자 (화면 크기에 맞춰 뿌려 확대 정도와 상관없이 같은 밀도로 보임)
const FX_N = 4200;
const fx = { rain: 0, snow: 0, seeds: new Float32Array(FX_N * 4), rainMesh: null, snowMesh: null };
for (let i = 0; i < FX_N * 4; i++) fx.seeds[i] = Math.random();
function buildWeatherFx() {
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FX_N * 6), 3));
  fx.rainMesh = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xd4e2f0, transparent: true, opacity: 0.5, depthWrite: false }));
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FX_N * 3), 3));
  const cv = document.createElement('canvas'); cv.width = cv.height = 32;
  const cx = cv.getContext('2d'), gr = cx.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, 32, 32);
  fx.snowMesh = new THREE.Points(sg, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 5, sizeAttenuation: false, transparent: true, opacity: 0.95, depthWrite: false, color: 0xffffff }));
  for (const m of [fx.rainMesh, fx.snowMesh]) { m.frustumCulled = false; m.visible = false; m.renderOrder = 20; scene.add(m); }
}
function stepWeather(dt) {
  if (!fx.rainMesh) return;
  const w = weatherNow();
  fx.rain = lerp(fx.rain, w.kind === 'rain' ? (w.intensity || 0.6) : 0, 1 - Math.exp(-dt / 1.2));
  fx.snow = lerp(fx.snow, w.kind === 'snow' ? (w.intensity || 0.6) : 0, 1 - Math.exp(-dt / 1.2));
  const Rb = 0.62 * Math.max(W, H / Math.sin(rad(view.tilt))) * view.mpp, Hb = Math.max(140, Rb * 0.9), y0 = view.h - 12;
  const wd = rad((w.windDir || 0) + 180), wx = Math.sin(wd), wz = -Math.cos(wd), ws = Math.min(w.wind || 0, 12);
  const S = fx.seeds;
  for (const [mesh, amt, isRain] of [[fx.rainMesh, fx.rain, true], [fx.snowMesh, fx.snow, false]]) {
    mesh.visible = amt > 0.02;
    if (!mesh.visible) continue;
    const pos = mesh.geometry.attributes.position.array, n = Math.floor(FX_N * Math.min(1, 0.25 + amt * 0.75));
    const fall = (isRain ? 520 : 60) * view.mpp / Hb * dt;             // 한 프레임에 떨어지는 양(상자 높이 기준)
    const drift = (isRain ? 6 : 10) * ws * view.mpp / (2 * Rb) * dt;   // 바람에 밀리는 양(상자 폭 기준)
    const len = 15 * view.mpp * (0.7 + 0.6 * amt), sl = ws * 0.035;
    const t = performance.now() / 1000;
    for (let i = 0; i < n; i++) {
      const k = i * 4;
      S[k + 1] -= fall * (0.75 + 0.5 * S[k + 3]);
      S[k] += wx * drift; S[k + 2] += wz * drift;
      if (S[k + 1] < 0) { S[k + 1] += 1; S[k] = Math.random(); S[k + 2] = Math.random(); }
      S[k] -= Math.floor(S[k]); S[k + 2] -= Math.floor(S[k + 2]);
      let x = view.e + (S[k] - 0.5) * 2 * Rb, y = y0 + S[k + 1] * Hb, z = -view.n + (S[k + 2] - 0.5) * 2 * Rb;
      if (isRain) {
        pos[i * 6] = x; pos[i * 6 + 1] = y; pos[i * 6 + 2] = z;
        pos[i * 6 + 3] = x - wx * sl * len; pos[i * 6 + 4] = y + len; pos[i * 6 + 5] = z - wz * sl * len;
      } else {
        const sway = Math.sin(t * 1.3 + S[k + 3] * 40) * 1.6 * view.mpp * 4;
        pos[i * 3] = x + sway; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z + Math.cos(t * 1.1 + S[k + 3] * 31) * 1.2 * view.mpp * 4;
      }
    }
    mesh.geometry.setDrawRange(0, n * (isRain ? 2 : 1));
    mesh.geometry.attributes.position.needsUpdate = true;
    mesh.material.opacity = (isRain ? 0.55 : 0.95) * Math.min(1, amt * 2.2);
  }
}
let shadowDirty = true;
function updateShadow() {
  const el = rad(light.el), az = rad(light.az);
  const d = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));   // 해 쪽 방향
  const ext = Math.min(Math.max(Math.max(W, H) * view.mpp * 0.75, 160), 1250);
  const tgt = new THREE.Vector3(view.e, view.h, -view.n);
  sun.target.position.copy(tgt);
  sun.position.copy(tgt).addScaledVector(d, 2200);
  uSunDir.value.copy(d);
  const c = sun.shadow.camera;
  c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.near = 100; c.far = 4400;
  c.updateProjectionMatrix();
  sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
}

// ---------------------------------------------------------------- 레이어
const layerState = { trees: true, cars: true, outlines: true, shadows: true, lights: true };
const groups = {};
const layerDefs = [
  { key: 'trees', label: '나무', count: null }, { key: 'cars', label: '자동차', count: null },
  { key: 'outlines', label: '윤곽선', count: null }, { key: 'shadows', label: '그림자', count: null },
  { key: 'lights', label: '가로등(밤)', count: null },
];
Object.defineProperty(Small, 'layers', { get: () => layerDefs.map((l) => ({ ...l, on: layerState[l.key] })) });
let lamps = new THREE.Group();
Small.setLayer = (k, on) => {
  if (!(k in layerState)) return;
  layerState[k] = !!on;
  if (k === 'shadows') { sun.castShadow = !!on; for (const m of shadowReceivers) m.receiveShadow = !!on; }
  else if (k === 'lights') lamps.visible = !!on && light.lamps > 0.01;
  else if (groups[k]) groups[k].visible = !!on;
};
const shadowReceivers = [];

// ---------------------------------------------------------------- 선택 강조 (지붕 고리 + 바닥 고리 + 모서리 기둥)
const hiMatUnder = new LineMaterial({ color: 0x141e24, linewidth: 5.5, transparent: true, opacity: 0.5, depthTest: false });
const hiMat = new LineMaterial({ color: 0xffffff, linewidth: 2.6, transparent: true, depthTest: false });
const hiGroup = new THREE.Group(); hiGroup.renderOrder = 50; scene.add(hiGroup);
function showHighlight(b) {
  for (const c of [...hiGroup.children]) { hiGroup.remove(c); c.geometry.dispose(); if (c.isMesh) c.material.dispose(); }
  if (!b) return;
  const r = b.ring, top = b.top + 0.15, base = b.ground + 0.15, seg = [];
  for (let i = 0; i < r.length; i++) {
    const a = r[i], c = r[(i + 1) % r.length], p = r[(i + r.length - 1) % r.length];
    seg.push(a[0], top, -a[1], c[0], top, -c[1], a[0], base, -a[1], c[0], base, -c[1]);
    const v1 = [a[0] - p[0], a[1] - p[1]], v2 = [c[0] - a[0], c[1] - a[1]];
    const ang = Math.abs(Math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1]));
    if (ang > 1.0) seg.push(a[0], top, -a[1], a[0], base, -a[1]);
  }
  const g = new LineSegmentsGeometry().setPositions(seg);
  const under = new LineSegments2(g, hiMatUnder), over = new LineSegments2(g.clone(), hiMat);
  under.renderOrder = 50; over.renderOrder = 51;
  const shape = new THREE.Shape(r.map(([e, n]) => new THREE.Vector2(e, n)));
  const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, depthTest: false, side: THREE.DoubleSide }));
  fill.rotation.x = -Math.PI / 2; fill.position.y = top; fill.renderOrder = 49;
  hiGroup.add(fill, under, over);
}

// ---------------------------------------------------------------- 자료 불러오기
const manager = new THREE.LoadingManager();
const texLoader = new THREE.TextureLoader(manager);
// 자료 파일은 늘 서버에 다시 확인하고(no-cache), 그림·모델은 주소에 만든 시각(meta.build)을 붙인다:
// 다시 만든 지형·건물·나무가 브라우저에 남은 옛 파일과 섞여 뜨면 건물이 땅에 묻히거나 뜬다.
const getJSON = async (f) => (await fetch(new URL(f, BASE), { cache: 'no-cache' })).json();
const getBuf = async (f) => (await fetch(new URL(f, BASE), { cache: 'no-cache' })).arrayBuffer();
const ver = () => (meta && meta.build ? '?v=' + encodeURIComponent(meta.build) : '');
const loadTex = (f) => new Promise((res, rej) => texLoader.load(new URL(f, BASE).href + ver(), (t) => {
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; res(t);
}, undefined, rej));
const progress = (ratio, text) => emit('progress', { ratio, text });

let meta, buildings = [], byId = new Map(), byIndex = [];
const pickMeshes = [];
const groundMats = [];            // [r][c] 지면 재질 (지붕도 같은 그림을 씀)
let cars = null, carData = [], roadGraph = null;

async function init() {
  progress(0.03, '지형을 읽는 중…');
  const [m, bj, demBuf] = await Promise.all([getJSON('meta.json'), getJSON('buildings.json'), getBuf('dem.bin')]);
  meta = m; buildings = bj;
  dem = new Uint16Array(demBuf); demN = meta.dem.n;
  for (const b of buildings) { byId.set(b.id, b); byIndex[b.i] = b; }
  Small.places = buildings.filter((b) => b.name).map((b) => ({ id: b.id, name: b.name, campus: b.campus, e: b.e, n: b.n, top: b.top, floors: b.floors, area: b.area }));

  // 처음 보는 자리: 캠퍼스 건물들의 가운데
  const cb = buildings.filter((b) => b.campus);
  if (cb.length) { view.e = cb.reduce((s, b) => s + b.e, 0) / cb.length; view.n = cb.reduce((s, b) => s + b.n, 0) / cb.length; }
  view.h = ground(view.e, view.n);
  home.e = view.e; home.n = view.n;
  resize(); applyLight();

  progress(0.1, '땅 그림을 까는 중…');
  await buildTerrain();
  buildEdgeFog();
  progress(0.5, '건물을 올리는 중…');
  await buildBuildings();
  Small.stats = { buildings: buildings.length, named: Small.places.length, trees: 0, cars: 0 };
  // 처음 보는 자리: 공유 링크(?at=위도,경도,가로미터[,방위,기울기]) 가 있으면 그곳, 없으면 캠퍼스 한가운데
  const m0 = Math.min(LIM.mppMax, Math.max(1.0, 900 / Math.max(W, 600)));
  home.mpp = m0;
  const target = { e: home.e, n: home.n, mpp: m0, bearing: home.bearing, tilt: 45 };
  const at = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)m?(?:,(-?\d+(?:\.\d+)?))?(?:,(\d+(?:\.\d+)?))?$/.exec(Q.get('at') || '');
  if (at) {
    const g = fromLL(+at[1], +at[2]);
    if (Math.abs(g.e) <= HALF + 30 && Math.abs(g.n) <= HALF + 30) {
      Object.assign(target, { e: g.e, n: g.n, mpp: clamp(+at[3] / Math.max(W, 1), LIM.mppMin, LIM.mppMax) });
      if (at[4] != null) target.bearing = +at[4];
      if (at[5] != null) target.tilt = clamp(+at[5], LIM.tiltMin, LIM.tiltMax);
    }
  }
  // 구름을 뚫고 내려오기: 높은 곳에서 시작해 그 자리로 내려앉는다(화면의 구름은 small/intro.js). 누르거나 굴리면 바로 도착.
  const still = Q.has('nointro') || Q.has('tv') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.h = ground(target.e, target.n);
  if (still) { Object.assign(view, target); clampView(); }
  else {
    Object.assign(view, target, { mpp: target.mpp * 9, tilt: Math.min(78, target.tilt + 22) }); camDirty = true;
    anim = { from: { ...view }, to: { ...view, ...target }, t: 0, dur: 2.9, delay: 0.3, free: true };
  }
  Small.skipIntro = () => { if (anim && anim.free) { Object.assign(view, anim.to); anim = null; clampView(); } };
  Small.ready = true; Small.isReady = true;
  emit('ready', { stats: Small.stats });
  emit('intro', { seconds: still ? 0 : 3.2 });
  progress(1, '준비 완료');
  if (!LITE) streamGround();
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await buildBridges();
  await buildCanopies();
  await buildGate();
  await buildStructures({ THREE, scene, ground, getJSON, loadTex, groundMats, roofMats, tintedMats, seasonal, shadowReceivers, groups, meta, HALF, clamp });
  await buildTrees();
  await buildRoads();
  Object.assign(Small.stats, { trees: treeCount, cars: carData.length });
  layerDefs[0].count = treeCount; layerDefs[1].count = carData.length; layerDefs[4].count = lampCount;
  for (const key of Object.keys(layerState)) Small.setLayer(key, layerState[key]);
  shadowDirty = true;
  emit('details', Small.stats);
}
const home = { e: 0, n: 0, mpp: 1, bearing: 24, tilt: 45 };

// ---------------------------------------------------------------- 지도 둘레의 구름
// 네모난 지도 끝을 구름이 덮고, 같은 색의 배경으로 이어진다(구름 위에 뜬 작은 모형처럼). 땅을 따라 22 m 위에 깔린다.
const uFogT = { value: 0 };
function buildEdgeFog() {
  const N = 132, R = 6000, nv = N + 1, pos = new Float32Array(nv * nv * 3), idx = new Uint32Array(N * N * 6);
  const spread = (t) => { const v = t * 2 - 1; return Math.sign(v) * (Math.abs(v) * 0.3 + Math.pow(Math.abs(v), 3) * 0.7) * R; };   // 지도 근처는 촘촘히
  for (let j = 0; j < nv; j++) for (let i = 0; i < nv; i++) {
    const e = spread(i / N), n = -spread(j / N), k = (j * nv + i) * 3;
    const edge = Math.max(Math.abs(e), Math.abs(n)) - HALF, lift = 20 + 30 * clamp((edge + 220) / 200, 0, 1);
    pos[k] = e; pos[k + 1] = ground(clamp(e, -HALF, HALF), clamp(n, -HALF, HALF)) + lift; pos[k + 2] = -n;
  }
  let q = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * nv + i, b = a + 1, d = a + nv, e = d + 1; idx[q++] = a; idx[q++] = d; idx[q++] = b; idx[q++] = b; idx[q++] = d; idx[q++] = e; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uCol: { value: bgColor }, uT: uFogT, uDetail },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uCol; uniform float uT; uniform float uDetail; varying vec3 vW;
      float hs( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
      float ns( vec2 p ) { vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( hs( i ), hs( i + vec2( 1.0, 0.0 ) ), u.x ), mix( hs( i + vec2( 0.0, 1.0 ) ), hs( i + vec2( 1.0, 1.0 ) ), u.x ), u.y ); }
      void main() {
        vec2 a = abs( vW.xz ) - vec2( ${HALF - 190}.0 );
        float d = length( max( a, 0.0 ) ) + min( max( a.x, a.y ), 0.0 ) - 190.0;        // 모서리를 둥글린 네모까지의 거리(안쪽이 음수)
        float n = ns( vW.xz * 0.0052 + uT * 0.012 ) * 0.58 + ns( vW.xz * 0.016 - uT * 0.019 ) * 0.30 + ns( vW.xz * 0.045 + uT * 0.03 ) * 0.12;
        float al = smoothstep( -165.0, -12.0, d + ( n - 0.5 ) * 170.0 ) * ( 1.0 - smoothstep( 0.0, 1.0, uDetail ) );
        if ( al < 0.004 ) discard;
        vec3 c = uCol * mix( 0.90, 1.07, smoothstep( 0.25, 0.8, n ) );
        gl_FragColor = vec4( mix( c, uCol, smoothstep( 60.0, 700.0, d ) ), al );
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 8;
  scene.add(mesh); groups.fog = mesh;
}

async function buildTerrain() {
  if (meta.ground.surface_mask) {
    const mask = await loadTex(meta.ground.surface_mask);
    mask.colorSpace = THREE.NoColorSpace;
    mask.anisotropy = 1;
    uSurfaceMask.value = mask;
  }
  const NT = meta.ground.tiles, TM = meta.ground.tile_m, seg = Math.round(TM / meta.dem.step);
  const g = new THREE.Group(); scene.add(g); groups.terrain = g;
  const jobs = [];
  for (let r = 0; r < NT; r++) {
    groundMats[r] = [];
    for (let c = 0; c < NT; c++) {
      const nv = seg + 1, pos = new Float32Array(nv * nv * 3), nor = new Float32Array(nv * nv * 3), uv = new Float32Array(nv * nv * 2);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nv; i++) {
        const gi = c * seg + i, gj = r * seg + j, k = j * nv + i;
        const h = dem[gj * demN + gi] / 100;
        pos[k * 3] = -HALF + gi * 2; pos[k * 3 + 1] = h; pos[k * 3 + 2] = -(HALF - gj * 2);
        const hl = dem[gj * demN + Math.max(gi - 1, 0)], hr = dem[gj * demN + Math.min(gi + 1, demN - 1)];
        const hu = dem[Math.max(gj - 1, 0) * demN + gi], hd = dem[Math.min(gj + 1, demN - 1) * demN + gi];
        const nx = -(hr - hl) / 100 / 4, nz = -(hd - hu) / 100 / 4, il = 1 / Math.hypot(nx, 1, nz);     // z 는 남쪽(+)
        nor[k * 3] = nx * il; nor[k * 3 + 1] = il; nor[k * 3 + 2] = nz * il;
        uv[k * 2] = i / seg; uv[k * 2 + 1] = j / seg;
      }
      const idx = new Uint32Array(seg * seg * 6);
      let q = 0;
      for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
        const a = j * nv + i, b = a + 1, d = a + nv, e = d + 1;
        idx[q++] = a; idx[q++] = d; idx[q++] = b; idx[q++] = b; idx[q++] = d; idx[q++] = e;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const mat = seasonal(new THREE.MeshLambertMaterial({ color: 0xffffff }), true);
      groundMats[r][c] = mat; tintedMats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true; shadowReceivers.push(mesh);
      g.add(mesh);
      jobs.push(loadTex(meta.ground.pattern_half.replace('{r}', r).replace('{c}', c)).then((t) => { mat.userData.baseMap = t; mat.map = t; mat.needsUpdate = true; progress(0.1 + 0.4 * (jobs.done = (jobs.done || 0) + 1) / (NT * NT), '땅 그림을 까는 중…'); }));
    }
  }
  // 모형 받침: 가장자리를 흙빛 옆면으로 막음
  const baseY = meta.dem.min - 28, sp = [], sc = [], si = [];
  const edge = [];
  for (let i = 0; i < demN; i++) edge.push([i, 0]);
  for (let j = 1; j < demN; j++) edge.push([demN - 1, j]);
  for (let i = demN - 2; i >= 0; i--) edge.push([i, demN - 1]);
  for (let j = demN - 2; j >= 0; j--) edge.push([0, j]);
  edge.forEach(([i, j], k) => {
    const x = -HALF + i * 2, z = -(HALF - j * 2), h = dem[j * demN + i] / 100;
    sp.push(x, h, z, x, baseY, z); sc.push(0.60, 0.50, 0.38, 0.40, 0.33, 0.27);
    const a = k * 2, b = ((k + 1) % edge.length) * 2;
    si.push(a, a + 1, b, b, a + 1, b + 1);
  });
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3)); sg.setIndex(si);
  sg.computeVertexNormals();
  const skirt = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  g.add(skirt);
  await Promise.all(jobs);
}
function streamGround() {
  const side = meta.ground.tile_m;
  const tiles = groundMats.flatMap((row, r) => row.map((mat, c) => ({
    r, c, mat, base: mat.map, high: null, retryAt: 0,
    e: (c + .5) * side - HALF, n: HALF - (r + .5) * side
  })));
  function nearest() {
    const distance = tile => Math.hypot(tile.e - view.e, tile.n - view.n);
    return [...tiles].sort((a, b) => distance(a) - distance(b)).slice(0, 4);
  }
  function use(tile, texture) {
    tile.mat.map = texture;
    const roof = roofMats[tile.r + '_' + tile.c];
    if (roof) roof.map = texture;
  }
  async function update() {
    const wanted = nearest();
    for (const tile of tiles) {
      if (tile.high && !wanted.includes(tile)) {
        use(tile, tile.base);
        tile.high.dispose();
        tile.high = null;
      }
    }
    const tile = wanted.find(t => !t.high && Date.now() >= t.retryAt);
    if (tile) {
      try {
        const path = meta.ground.pattern.replace('{r}', tile.r).replace('{c}', tile.c);
        const texture = await loadTex(path);
        if (nearest().includes(tile)) { tile.high = texture; use(tile, texture); }
        else texture.dispose();
      } catch (error) {
        tile.retryAt = Date.now() + 30000;
        console.warn('고해상도 지면을 열 수 없습니다', tile.r, tile.c, error);
      }
    }
    setTimeout(update, tile ? 60 : 350);
  }
  update();
}

const roofMats = {};
function wallMaterial(map, emissiveMap) {
  const m = new THREE.MeshLambertMaterial({ map, emissiveMap, emissive: emissiveMap ? 0xffffff : 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = uGlow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 _tint;\nvarying vec3 vTint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = _tint;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint;\nuniform float uGlow;\nfloat gGlass = 0.0;')
      .replace('#include <map_fragment>', `
        vec4 tx = texture2D( map, vMapUv );
        float wallAmt = smoothstep( 0.6, 0.9, tx.a );
        gGlass = 1.0 - smoothstep( 0.1, 0.4, tx.a );
        diffuseColor.rgb *= mix( tx.rgb, tx.rgb * vTint, wallAmt );`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance *= uGlow * gGlass * vec3( 1.0, 0.74, 0.38 );`);
  };
  return m;
}
async function buildBuildings() {
  const gltf = await new GLTFLoader(manager).loadAsync(new URL('buildings.glb', BASE).href + ver());
  const g = new THREE.Group(); scene.add(g); groups.buildings = g;
  const edgePos = [];
  const meshes = [];
  gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const name = o.material.name || o.name;
    if (name === 'unmapped_roof') {
      o.material = seasonal(new THREE.MeshLambertMaterial({ color: o.material.color }), false);
    } else if (name.startsWith('roof_')) {
      const [, r, c] = name.split('_');
      const mat = seasonal(new THREE.MeshLambertMaterial({ color: 0xffffff, map: groundMats[+r][+c].map }), false);
      roofMats[`${r}_${c}`] = mat; tintedMats.push(mat);
      o.material = mat;
    } else {
      const map = o.material.map;
      if (map) { map.anisotropy = 8; map.needsUpdate = true; }
      o.material = wallMaterial(map, o.material.emissiveMap);
    }
    o.material.polygonOffset = true; o.material.polygonOffsetFactor = 1; o.material.polygonOffsetUnits = 1;
    o.castShadow = true; o.receiveShadow = true; shadowReceivers.push(o);
    o.geometry.computeBoundingSphere(); o.geometry.computeBoundingBox();
    g.add(o); pickMeshes.push(o);
    const p = o.geometry.attributes.position, ix = o.geometry.index;
    for (let i = 0; i < ix.count; i++) { const k = ix.getX(i); edgePos.push(p.getX(k), p.getY(k), p.getZ(k)); }
  }
  // 윤곽선: 지붕·벽을 한데 모아 꺾이는 모서리만 뽑음
  const all = new THREE.BufferGeometry();
  all.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
  const eg = new THREE.EdgesGeometry(all, 28);
  all.dispose();
  const lines = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x3b2c24, transparent: true, opacity: 0.62 }));
  scene.add(lines); groups.outlines = lines;
}

// ---------------------------------------------------------------- 다리
// 지형은 땅만 담는 높이 격자라 다리를 담지 못한다(담으면 강을 막는 둑이 됨). 그래서 다리는 따로 만든다:
// 상판 윗면(지면 그림을 그대로 내려 붙여 차선·보도가 보임), 상판 옆면과 밑면, 난간, 교각.
// 자료: out/small/bridges.json (scripts/23b_small_bridges.py: 수치지도 교량 외곽선 + 항공사진 상판 높이)
let bridgeList = [];
const DECK_T = 1.6;                       // 상판 두께(m)
function deckAt(e, n, forTraffic = false) {                   // 그 자리가 다리 위면 상판 높이, 아니면 null
  for (const b of bridgeList) {
    if (forTraffic && !b.carriesMappedRoad) continue;
    const de = e - b.c[0], dn = n - b.c[1];
    if (de * de + dn * dn > b.r2) continue;
    const s = de * b.u[0] + dn * b.u[1];
    const st = b.st, s0 = b.s[0], s1 = b.s[b.s.length - 1];
    if (s < s0 || s > s1) continue;
    let i = 1; while (i < st.length - 1 && b.s[i] < s) i++;
    const t = (s - b.s[i - 1]) / Math.max(b.s[i] - b.s[i - 1], 1e-6), A = st[i - 1], B = st[i];
    const me = A[0] + (B[0] - A[0]) * t, mn = A[1] + (B[1] - A[1]) * t;
    const w = (e - me) * -b.u[1] + (n - mn) * b.u[0];             // 왼쪽(+)
    if (w > A[3] + (B[3] - A[3]) * t || -w > A[4] + (B[4] - A[4]) * t) continue;
    const centerZ = A[2] + (B[2] - A[2]) * t;
    if (b.sectionHeights) {
      const z0 = b.sectionHeights[i-1], z1 = b.sectionHeights[i];
      const side = w >= 0 ? 3 : 4, width = A[side] + (B[side] - A[side]) * t;
      const u = clamp(.5 + .5*w/Math.max(.001,width),0,1)*(z0.length-1);
      const k = Math.min(Math.floor(u),z0.length-2);
      return lerp(lerp(z0[k],z0[k+1],u-k),lerp(z1[k],z1[k+1],u-k),t);
    }
    return centerZ + w * b.crossfall;
  }
  return null;
}
const roadZ = (e, n) => { const d = deckAt(e, n, true); return d == null ? ground(e, n) : Math.max(d, ground(e, n)); };
async function buildBridges() {
  let list = [];
  try { list = await getJSON('bridges.json'); } catch { return; }
  if (!Array.isArray(list) || !list.length) return;
  const NT = meta.ground.tiles, TM = meta.ground.tile_m;
  const tileOf = (e, n) => [clamp(Math.floor((HALF - n) / TM), 0, NT - 1), clamp(Math.floor((e + HALF) / TM), 0, NT - 1)];
  const tops = {};                                     // 'r_c' -> { pos, uv }
  const side = [], rail = [], edge = [];
  const quad = (arr, a, b, c, d) => arr.push(...a, ...b, ...c, ...a, ...c, ...d);
  const P = (e, n, z) => [e, z, -n];
  const piers = [];
  for (const b of list) {
    const st = b.st, u = b.ax, v = [-u[1], u[0]];
    const crossfall = b.crossfall || 0;
    const profiles = b.sectionHeights?.map((heights,i) => heights.map((z,j) => {
      const q=st[i], f=2*j/(heights.length-1)-1, w=f*(f<0 ? q[4] : q[3]);
      return [q[0]+v[0]*w,q[1]+v[1]*w,z];
    }));
    const L = st.map((q,i) => profiles?.[i].at(-1) ?? [q[0]+v[0]*q[3],q[1]+v[1]*q[3],q[2]+crossfall*q[3]]);
    const R = st.map((q,i) => profiles?.[i][0] ?? [q[0]-v[0]*q[4],q[1]-v[1]*q[4],q[2]-crossfall*q[4]]);
    for (let i = 0; i < st.length - 1; i++) {
      // 윗면: 다리마다 따로 잘라 둔 상판 그림(23b)을 씀. 없으면 그 자리 지면 조각 그림
      const tx = b.tex, ce = (st[i][0] + st[i + 1][0]) / 2, cn = (st[i][1] + st[i + 1][1]) / 2, [r, c] = tileOf(ce, cn), key = tx ? 'deck_' + b.id : `${r}_${c}`;
      const T = tops[key] || (tops[key] = { pos: [], uv: [], r, c, tex: tx });
      const vs = [];
      if (profiles) {
        for(let j=1;j<profiles[i].length;j++) {
          vs.push(profiles[i][j],profiles[i][j-1],profiles[i+1][j-1],profiles[i][j],profiles[i+1][j-1],profiles[i+1][j]);
        }
      } else {
        vs.push(L[i],R[i],R[i+1],L[i],R[i+1],L[i+1]);
      }
      for (const [e, n, z] of vs) {
        T.pos.push(e, z + 0.02, -n);
        if (tx) T.uv.push((e - tx.e0) / (tx.e1 - tx.e0), (tx.n1 - n) / (tx.n1 - tx.n0));
        else T.uv.push((e + HALF - c * TM) / TM, (HALF - r * TM - n) / TM);
      }
      if (b.medianBarrier) {
        const a = st[i], bq = st[i+1];
        const corner = (q, offset, h) => P(q[0]+v[0]*offset, q[1]+v[1]*offset, q[2]+h);
        for (const sign of [-1,1]) {
          const p = sign < 0 ? a : bq, q = sign < 0 ? bq : a;
          quad(rail,corner(p,sign*.19,0),corner(q,sign*.19,0),corner(q,sign*.14,.9),corner(p,sign*.14,.9));
        }
        quad(rail,corner(a,.14,.9),corner(a,-.14,.9),corner(bq,-.14,.9),corner(bq,.14,.9));
      }
      // 옆면(바깥쪽을 보게), 밑면
      const lo = (p) => [p[0], p[1], p[2] - DECK_T];
      quad(side, P(...L[i]), P(...lo(L[i])), P(...lo(L[i + 1])), P(...L[i + 1]));
      quad(side, P(...R[i + 1]), P(...lo(R[i + 1])), P(...lo(R[i])), P(...R[i]));
      if (profiles) {
        for (let j=1;j<profiles[i].length;j++) {
          quad(side,P(...lo(profiles[i][j])),P(...lo(profiles[i+1][j])),P(...lo(profiles[i+1][j-1])),P(...lo(profiles[i][j-1])));
        }
      } else {
        quad(side,P(...lo(L[i])),P(...lo(L[i+1])),P(...lo(R[i+1])),P(...lo(R[i])));
      }
      // 난간: 가장자리 안쪽 0.3 m, 높이 1.1 m 의 얇은 벽(바깥·안쪽·윗면)
      for (const [E, sgn] of [[L, 1], [R, -1]]) {
        const a = E[i], bq = E[i + 1], inA = [a[0] - v[0] * 0.3 * sgn, a[1] - v[1] * 0.3 * sgn, a[2]], inB = [bq[0] - v[0] * 0.3 * sgn, bq[1] - v[1] * 0.3 * sgn, bq[2]];
        const up = (p) => [p[0], p[1], p[2] + 1.1];
        if (sgn > 0) { quad(rail, P(...up(a)), P(...a), P(...bq), P(...up(bq))); quad(rail, P(...up(inB)), P(...inB), P(...inA), P(...up(inA))); }
        else { quad(rail, P(...up(bq)), P(...bq), P(...a), P(...up(a))); quad(rail, P(...up(inA)), P(...inA), P(...inB), P(...up(inB))); }
        quad(rail, P(...up(a)), P(...up(bq)), P(...up(inB)), P(...up(inA)));
        edge.push(...P(...up(a)), ...P(...up(bq)), ...P(a[0], a[1], a[2] - DECK_T), ...P(bq[0], bq[1], bq[2] - DECK_T));
      }
    }
    // 교각: 25~35 m 마다, 폭에 따라 1~4 개
    const len = Math.hypot(st[st.length - 1][0] - st[0][0], st[st.length - 1][1] - st[0][1]), spans = Math.max(1, Math.round(len / 30));
    for (let k = 1; k < spans; k++) {
      const i = Math.round((st.length - 1) * k / spans), q = st[i], w = q[3] + q[4], cols = b.pierCols || clamp(Math.round(w / 8), 1, 4);
      for (let j = 0; j < cols; j++) {
        const off = (cols === 1 ? 0 : -w / 2 + w * (j + 0.5) / cols) + (q[3] - q[4]) / 2;
        const e = q[0] + v[0] * off, n = q[1] + v[1] * off, g = ground(e, n) - 1.5, top = q[2] - DECK_T;
        if (top - g > 1) piers.push([e, n, g, top - g]);
      }
    }
    // 차와 가로등이 다리 위로 가도록 찾아보기 자료
    const s = st.map((q) => (q[0] - st[0][0]) * u[0] + (q[1] - st[0][1]) * u[1]);
    const cE = (st[0][0] + st[st.length - 1][0]) / 2, cN = (st[0][1] + st[st.length - 1][1]) / 2;
    bridgeList.push({ st, u, crossfall, sectionHeights: b.sectionHeights, carriesMappedRoad: b.carriesMappedRoad !== false,
      s: s.map((x) => x + ((st[0][0] - cE) * u[0] + (st[0][1] - cN) * u[1])), c: [cE, cN], r2: (len / 2 + 30) ** 2 });
  }
  const g = new THREE.Group();
  for (const T of Object.values(tops)) {
    const key = `${T.r}_${T.c}`;
    let mat = T.tex ? null : roofMats[key];
    if (T.tex) {
      let map = null; try { map = await loadTex(T.tex.file); } catch (e) { console.warn('상판 그림을 불러오지 못함', T.tex.file, e); }
      mat = seasonal(new THREE.MeshLambertMaterial({ color: 0xffffff, map: map || groundMats[T.r][T.c].userData.baseMap }), false); tintedMats.push(mat);
    } else if (!mat) { mat = seasonal(new THREE.MeshLambertMaterial({ color: 0xffffff, map: groundMats[T.r][T.c].map }), false); roofMats[key] = mat; tintedMats.push(mat); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(T.uv, 2));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.castShadow = true; shadowReceivers.push(m); g.add(m);
  }
  const mk = (arr, color) => {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color })); m.castShadow = true; m.receiveShadow = true; shadowReceivers.push(m); return m;
  };
  g.add(mk(side, 0xb9b2a4), mk(rail, 0xe8e3d8));
  if (piers.length) {
    const cyl = new THREE.CylinderGeometry(0.85, 0.95, 1, 12); cyl.translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(cyl, new THREE.MeshLambertMaterial({ color: 0xa9a296 }), piers.length), M = new THREE.Matrix4();
    piers.forEach(([e, n, z, h], i) => im.setMatrixAt(i, M.makeScale(1, h, 1).setPosition(e, z, -n)));
    im.castShadow = true; im.receiveShadow = true; shadowReceivers.push(im); g.add(im);
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x3b2c24, transparent: true, opacity: 0.55 })));
  scene.add(g); groups.bridges = g;
}

// ---------------------------------------------------------------- 주차장 태양광 차양
// 수치지도에 없는 차양(06c_dsm_structures.py 가 항공사진 높이로 찾음): 기둥 위에 얹은 얇은 지붕판. 윗면은 지면 그림(태양광 판이 그려져 있음)을 그대로.
// 높이는 사진측량 표면(DSM) 값. 자료: out/small/canopies.json [{ ring:[[e,n]x4], top, base }]
async function buildCanopies() {
  let list = [];
  try { list = await getJSON('canopies.json'); } catch { return; }
  if (!Array.isArray(list) || !list.length) return;
  const NT = meta.ground.tiles, TM = meta.ground.tile_m;
  const tileOf = (e, n) => [clamp(Math.floor((HALF - n) / TM), 0, NT - 1), clamp(Math.floor((e + HALF) / TM), 0, NT - 1)];
  const g = new THREE.Group(), side = [], posts = [], tops = {};
  const T_ = 0.35;                                         // 지붕판 두께
  for (const c of list) {
    const R = c.ring;
    const ce = R.reduce((s, p) => s + p[0], 0) / 4, cn = R.reduce((s, p) => s + p[1], 0) / 4, [r, cc] = tileOf(ce, cn), key = `${r}_${cc}`;
    const [de, dn] = c.slope || [0, 0];
    const height = (e, n) => c.top + de * (e - ce) + dn * (n - cn);
    const own = c.tex ? (tops['own' + c.id] = { pos: [], uv: [], tex: c.tex, glass: c.kind === 'glass' }) : null;   // 차양마다 따로 떼어 낸 지붕 그림(22e_canopies.py)
    const T = own || tops[key] || (tops[key] = { pos: [], uv: [], r, c: cc });
    const OWN_UV = [[0, 1], [1, 1], [1, 0], [0, 0]];   // 그림 왼쪽 아래 = ring[0] (loadTex 는 위가 v=0)
    const ccw = (R[1][0] - R[0][0]) * (R[2][1] - R[0][1]) - (R[1][1] - R[0][1]) * (R[2][0] - R[0][0]) > 0;   // 위에서 볼 때 앞면이 되도록 감는 방향을 맞춤
    for (const i of ccw ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      const [e, n] = R[i]; T.pos.push(e, height(e, n), -n); if (own) T.uv.push(...OWN_UV[i]); else T.uv.push((e + HALF - cc * TM) / TM, (HALF - r * TM - n) / TM);
    }
    // 옆면·밑면
    for (let i = 0; i < 4; i++) {
      const a = R[i], b = R[(i + 1) % 4];
      const za = height(...a), zb = height(...b);
      side.push(a[0], za, -a[1], a[0], za - T_, -a[1], b[0], zb - T_, -b[1], a[0], za, -a[1], b[0], zb - T_, -b[1], b[0], zb, -b[1]);
    }
    for (const i of [0, 2, 1, 0, 3, 2]) side.push(R[i][0], height(...R[i]) - T_, -R[i][1]);
    // 기둥: 긴 변을 따라 6 m 마다 두 줄(짧은 변 쪽 안으로 0.6 m)
    const L01 = Math.hypot(R[1][0] - R[0][0], R[1][1] - R[0][1]), L12 = Math.hypot(R[2][0] - R[1][0], R[2][1] - R[1][1]);
    const [A, B, C, D] = L01 >= L12 ? [R[0], R[1], R[3], R[2]] : [R[1], R[2], R[0], R[3]];
    const len = Math.max(L01, L12), k = Math.max(2, Math.round(len / 6) + 1);
    for (const [P1, P2] of [[A, B], [C, D]]) for (let j = 0; j < k; j++) {
      const t = 0.06 + 0.88 * j / (k - 1), e = P1[0] + (P2[0] - P1[0]) * t, n = P1[1] + (P2[1] - P1[1]) * t;
      const me = (A[0] + B[0] + C[0] + D[0]) / 4, mn = (A[1] + B[1] + C[1] + D[1]) / 4, pe = e + (me - e) * 0.12, pn = n + (mn - n) * 0.12;
      const gz = ground(pe, pn), postH = height(pe, pn) - T_ - gz;
      if (postH > 0.5) posts.push([pe, pn, gz, postH]);
    }
  }
  for (const T of Object.values(tops)) {
    const key = `${T.r}_${T.c}`;
    let mat = T.tex ? null : roofMats[key];
    if (T.tex) {
      let map; try { map = await loadTex(T.tex); } catch { continue; }
      mat = seasonal(new THREE.MeshLambertMaterial({ color: 0xffffff, map, transparent: T.glass, opacity: T.glass ? 0.82 : 1, side: THREE.DoubleSide }), false); tintedMats.push(mat);
    } else if (!mat) { mat = seasonal(new THREE.MeshLambertMaterial({ color: 0xffffff, map: groundMats[T.r][T.c].map }), false); roofMats[key] = mat; tintedMats.push(mat); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(T.uv, 2)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; shadowReceivers.push(m); g.add(m);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(side, 3)); sg.computeVertexNormals();
  const sm = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ color: 0x8d9298, side: THREE.DoubleSide })); sm.castShadow = true; sm.receiveShadow = true; shadowReceivers.push(sm); g.add(sm);
  if (posts.length) {
    const cyl = new THREE.BoxGeometry(0.25, 1, 0.25); cyl.translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(cyl, new THREE.MeshLambertMaterial({ color: 0xb8bcc0 }), posts.length), M = new THREE.Matrix4();
    posts.forEach(([e, n, z, h], i) => im.setMatrixAt(i, M.makeScale(1, h, 1).setPosition(e, z, -n)));
    im.castShadow = true; g.add(im);
  }
  const eg = new THREE.EdgesGeometry(sg, 30);
  g.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x3b2c24, transparent: true, opacity: 0.5 })));
  scene.add(g); groups.canopies = g;
}

// ---------------------------------------------------------------- 정문 구조물
// 카카오 로드뷰(2026-10)와 네이버 로드뷰(2024-01)로 모양을, 항공사진 높이(DSM)로 자리·크기·높이를 정했다.
//   서쪽 문: 길이 14.6 m · 두께 1.8 m · 높이 5.1 m 의 돌 격자 문틀(통로 두 개), 서쪽 끝에서 8.1 m 까지 휘어 오르는 돛 모양 날개
//   가운데 탑: 2.2 x 1.8 m, 높이 10.9 m 의 검은 돌 기둥, 위쪽에 학교 상징 원판
//   동쪽 문: 길이 13.8 m · 두께 2.2 m · 높이 4.9 m, 동쪽 끝에서 8.1 m 까지 오르는 날개
const GATE = [
  { kind: 'portal', c: [2.2, -404.5], ang: 2.5, L: 14.6, W: 1.8, H: 5.1, fin: -1, finH: 8.1, openings: [[-4.2, 3.4], [1.6, 3.4]] },
  { kind: 'portal', c: [31.4, -409.2], ang: -19.5, L: 13.8, W: 2.2, H: 4.9, fin: 1, finH: 8.1, openings: [[-2.6, 3.2], [2.2, 3.0]] },
  { kind: 'tower', c: [17.3, -405.7], ang: 0, L: 1.8, W: 2.2, H: 10.9 },
];
function stoneTexture(dark) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = dark ? '#3c3f43' : '#c9c5bc'; g.fillRect(0, 0, 256, 256);
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {          // 큰 돌판(0.9 m) 마다 색을 조금씩
    const k = dark ? 50 + rnd() * 14 : 190 + rnd() * 22;
    g.fillStyle = `rgb(${k},${k - 3},${k - 8})`; g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
  }
  g.strokeStyle = dark ? '#26282b' : '#9a958b'; g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.stroke(); g.beginPath(); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function boxUV(geo, w, h, d) {                                       // 상자 면마다 돌판 크기(3.6 m = 그림 한 장)에 맞춰 무늬를 늘림
  const uv = geo.attributes.uv, n = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const sx = ax > 0.5 ? d : w, sy = ay > 0.5 ? d : h;
    uv.setXY(i, uv.getX(i) * sx / 3.6, uv.getY(i) * sy / 3.6);
  }
}
async function buildGate() {
  const light = new THREE.MeshLambertMaterial({ map: stoneTexture(false) }), dark = new THREE.MeshLambertMaterial({ map: stoneTexture(true) });
  const g = new THREE.Group(), edges = [];
  const add = (geo, mat, x, y, z, rotY) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = rotY;
    m.castShadow = m.receiveShadow = true; shadowReceivers.push(m); g.add(m);
    edges.push(m);
  };
  for (const G of GATE) {
    const [ce, cn] = G.c, zg = ground(ce, cn), a = rad(G.ang), ux = Math.cos(a), un = Math.sin(a);
    const at = (t) => [ce + ux * t, cn + un * t];
    const rotY = a;                                                   // 장면 x=동, z=-북 이므로 동쪽에서 북쪽으로 a 만큼 돌린 축
    if (G.kind === 'tower') {
      const geo = new THREE.BoxGeometry(G.L, G.H, G.W); boxUV(geo, G.L, G.H, G.W);
      add(geo, dark, ce, zg + G.H / 2, -cn, rotY);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 24), new THREE.MeshLambertMaterial({ color: 0xe8e2d4 }));
      disc.rotation.x = Math.PI / 2; disc.position.set(ce, zg + G.H - 1.2, -cn + G.W / 2 + 0.04); g.add(disc);
      continue;
    }
    // 문틀: 통로 사이의 기둥들 + 위 보
    const cuts = G.openings.map(([t, w]) => [t - w / 2, t + w / 2]).sort((p, q) => p[0] - q[0]);
    let t0 = -G.L / 2;
    const beamH = 1.3, openH = G.H - beamH;
    for (const [c0, c1] of cuts.concat([[G.L / 2, G.L / 2]])) {
      const w = c0 - t0;
      if (w > 0.2) { const geo = new THREE.BoxGeometry(w, openH, G.W); boxUV(geo, w, openH, G.W); const [e, n] = at((t0 + c0) / 2); add(geo, light, e, zg + openH / 2, -n, rotY); }
      t0 = c1;
    }
    { const geo = new THREE.BoxGeometry(G.L, beamH, G.W); boxUV(geo, G.L, beamH, G.W); add(geo, light, ce, zg + openH + beamH / 2, -cn, rotY); }
    // 돛 모양 날개: 보 위에서 한쪽 끝으로 휘어 오름(두께 0.6 m)
    const sh = new THREE.Shape(), Lf = 4.2, Hf = G.finH - G.H;
    sh.moveTo(0, 0); sh.lineTo(Lf, 0); sh.quadraticCurveTo(Lf * 0.92, Hf * 0.55, Lf, Hf); sh.quadraticCurveTo(Lf * 0.35, Hf * 0.25, 0, 0);
    const fg = new THREE.ExtrudeGeometry(sh, { depth: 0.6, bevelEnabled: false }); fg.translate(0, 0, -0.3);
    const uvA = fg.attributes.uv; for (let i = 0; i < uvA.count; i++) uvA.setXY(i, uvA.getX(i) / 3.6, uvA.getY(i) / 3.6);
    const fm = new THREE.Mesh(fg, light), [fe, fn] = at(G.fin * (G.L / 2 - Lf));
    fm.position.set(fe, zg + G.H, -fn); fm.rotation.y = rotY + (G.fin < 0 ? Math.PI : 0);
    fm.castShadow = fm.receiveShadow = true; shadowReceivers.push(fm); g.add(fm); edges.push(fm);
  }
  for (const m of edges) {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 30), new THREE.LineBasicMaterial({ color: 0x3b2c24, transparent: true, opacity: 0.5 }));
    l.position.copy(m.position); l.rotation.copy(m.rotation); g.add(l);
  }
  scene.add(g); groups.gate = g;
}

// ---------------------------------------------------------------- 나무: 지면 그림 속 나무를 그 자리에 세운 3D 나무
// 자리·크기는 지면 그림의 수관 하나하나, 높이는 사진측량 높이(scripts/22b_small_trees_painted.py).
// 모양은 로드뷰(네이버 2024-01, 카카오 2026-10)에서 본 이 지역 나무를 따라 네 가지:
//   0 둥근 활엽수(벚나무·느티나무·참나무): 여러 덩어리가 뭉친 둥근 수관, 수관 아래로 줄기
//   1 소나무: 붉은 갈색의 키 큰 줄기 위에 납작하고 울퉁불퉁한 수관(층층이 펼친 덩어리)
//   2 좁고 뾰족한 나무(은행나무·메타세쿼이아·잣나무): 아래가 넓고 위가 뾰족
//   3 관목·생울타리: 줄기 없이 땅에서 바로 솟은 낮은 덤불
// 겉면: 위쪽은 지면 그림의 그 나무를 위에서 비춰 입히고(위에서 보면 그림과 같음), 옆면은 그 나무의 색에 잎 뭉치 무늬와
// 속 그늘을 넣는다. 가장자리는 잎 무늬로 구멍을 내 매끈한 덩어리 대신 잎이 성긴 윤곽이 되게 하고,
// 겨울(잎 진 때)에는 활엽수의 잎을 대부분 지워 가지 사이로 비쳐 보이게 한다.
const uBare = { value: 0 }, uSunDir = { value: new THREE.Vector3(0, 1, 0) };
function lumpGeometry(lumps, seed, rough = 0.10) {
  // 공 여러 개를 합친 수관. 각 덩어리는 [x, y, z, 반지름] (수관 반지름 1, 높이 0~1 기준)
  const pos = [], nor = [], idx = []; let base = 0, s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const [cx, cy, cz, r] of lumps) {
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
    const ph = rnd() * 6.28;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 1 + rough * (Math.sin(x * 4.1 + ph) * Math.cos(z * 3.7 - ph) + 0.6 * Math.sin(y * 5.3 + x * 2.2));
      pos.push(cx + x * r * k, cy + y * r * k * 0.85, cz + z * r * k); nor.push(x, y, z);
    }
    if (g.index) { const ix = g.index.array; for (let i = 0; i < ix.length; i++) idx.push(ix[i] + base); }
    else for (let i = 0; i < p.count; i++) idx.push(i + base);      // 이 판의 공 모양은 정점 번호 없이 세 점씩 삼각형
    base += p.count; g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
  return geo;
}
function crownVariants(kind) {
  const L = [];
  for (let v = 0; v < 3; v++) {
    let s = 977 * (kind + 1) + 131 * v; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const lumps = [];
    if (kind === 0) {                                     // 둥근 활엽수: 가운데 큰 덩어리 + 둘레 덩어리 6~9
      lumps.push([0, 0.55, 0, 0.62]);
      const n = 6 + Math.floor(rnd() * 4);
      for (let k = 0; k < n; k++) { const a = k / n * 6.283 + rnd() * 0.5, d = 0.42 + rnd() * 0.2, y = 0.35 + rnd() * 0.4; lumps.push([Math.cos(a) * d, y, Math.sin(a) * d, 0.36 + rnd() * 0.16]); }
      lumps.push([rnd() * 0.2 - 0.1, 0.82, rnd() * 0.2 - 0.1, 0.4]);
    } else if (kind === 1) {                              // 소나무: 납작한 덩어리를 2~3 층으로, 한쪽으로 기울게
      const tilt = rnd() * 0.25;
      for (let t = 0; t < 3; t++) {
        const y = 0.25 + t * 0.3, n = 3 + Math.floor(rnd() * 3), rr = 0.75 - t * 0.18;
        for (let k = 0; k < n; k++) { const a = rnd() * 6.283, d = rr * (0.3 + rnd() * 0.5); lumps.push([Math.cos(a) * d + tilt * t, y + rnd() * 0.08, Math.sin(a) * d, 0.3 + rnd() * 0.14]); }
      }
    } else if (kind === 2) {                              // 좁고 뾰족한 나무: 아래에서 위로 좁아지는 덩어리 탑
      for (let t = 0; t < 7; t++) { const y = 0.1 + t * 0.13, rr = 0.95 * (1 - t / 7.5); lumps.push([rnd() * 0.08 - 0.04, y, rnd() * 0.08 - 0.04, Math.max(0.12, rr * 0.75)]); }
    } else {                                              // 덤불: 낮게 퍼진 덩어리 4~6
      const n = 4 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) { const a = rnd() * 6.283, d = rnd() * 0.5; lumps.push([Math.cos(a) * d, 0.42 + rnd() * 0.1, Math.sin(a) * d, 0.42 + rnd() * 0.15]); }
    }
    L.push(lumpGeometry(lumps, 31 + kind * 7 + v, kind === 1 ? 0.14 : 0.10));
  }
  return L;
}
// 잎 원화에서 잎색을 읽는다. 같은 조각의 길·회색 지붕·유리를 걸러낸다.
const foliageSample = `
uniform vec3 uTile;
vec3 leafSample(vec3 rgb, vec2 uv, vec3 fallbackColor) {
  vec2 en = vec2(uTile.x + uv.x * uTile.z, uTile.y - uv.y * uTile.z);
  // vMapUv.y는 북쪽 경계에서 0이다.
  vec2 along = normalize(vec2(22.6, -1.95));
  vec2 off = en - vec2(139.6, 321.0);
  vec2 pane = vec2(dot(off, along), dot(off, vec2(-along.y, along.x)));
  if (pane.x > -0.2 && pane.x < 22.9 && pane.y > -0.2 && pane.y < 5.4) return fallbackColor;
  float leafWeight = smoothstep(0.01, 0.12, (rgb.g - max(rgb.r, rgb.b * 1.32)) / max(rgb.g, 0.01));
  return mix(fallbackColor, rgb, leafWeight);
}`;
function treeMaterial(map, uTile, kind) {
  const mat = seasonal(new THREE.MeshLambertMaterial({ color: 0xffffff, map }), true);
  const seas = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTile, uBare, uKind: { value: kind } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTile;\n#ifndef USE_INSTANCING\nattribute vec3 crownCenter;\n#endif\nvarying vec3 vWp;\nvarying vec2 vCUv;\nvarying float vH;\nvarying float vSeed;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        {
          #ifdef USE_INSTANCING
          vec4 wq = modelMatrix * instanceMatrix * vec4( position, 1.0 );
          vec4 c0 = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          vH = position.y;
          #else
          vec4 wq = modelMatrix * vec4(position, 1.0);
          vec4 c0 = vec4(crownCenter.x, 0.0, crownCenter.y, 1.0);
          vH = crownCenter.z;
          #endif
          vWp = wq.xyz;
          vMapUv = vec2( ( wq.x - uTile.x ) / uTile.z, ( uTile.y + wq.z ) / uTile.z );
          vCUv = vec2( ( c0.x - uTile.x ) / uTile.z, ( uTile.y + c0.z ) / uTile.z );
          vSeed = fract( sin( dot( c0.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }`);
    seas(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
${foliageSample}
uniform float uBare; uniform float uKind;
varying vec3 vWp; varying vec2 vCUv; varying float vH; varying float vSeed;
float h3( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float n3( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( h3( i ), h3( i + vec3( 1, 0, 0 ) ), f.x ), mix( h3( i + vec3( 0, 1, 0 ) ), h3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( h3( i + vec3( 0, 0, 1 ) ), h3( i + vec3( 1, 0, 1 ) ), f.x ), mix( h3( i + vec3( 0, 1, 1 ) ), h3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`)
      .replace('#include <map_fragment>', `
{
  // 잎 뭉치 무늬(0.5 m 와 0.18 m 두 크기)
  float leaf = n3( vWp * 2.0 ) * 0.6 + n3( vWp * 5.5 ) * 0.4;
  // 잎이 성긴 윤곽: 시선과 거의 나란한 가장자리 면은 잎 무늬가 옅은 곳을 뚫음. 잎 진 활엽수는 대부분 뚫음
  vec3 vd = normalize( cameraPosition - vWp );
  float edge = 1.0 - abs( dot( normalize( vNormal ), normalize( ( viewMatrix * vec4( vd, 0.0 ) ).xyz ) ) );
  float bare = ( uKind < 0.5 || uKind > 2.5 ) ? uBare * ( 0.55 + 0.45 * vSeed ) : 0.0;
  if (vd.y < 0.96 && bare > 0.0 && leaf < edge * 0.30 + bare * 0.75) discard;
  vec4 top = texture2D( map, vMapUv );
  vec4 own = texture2D( map, vCUv );                       // 이 나무의 대표 색(수관 가운데)
  vec3 inner = texture2D(map, mix(vCUv, vMapUv, 0.79)).rgb;
  own.rgb = leafSample(own.rgb, vCUv, vec3(0.09, 0.22, 0.048));
  top.rgb = leafSample(top.rgb, vMapUv, own.rgb);
  inner = leafSample(inner, mix(vCUv, vMapUv, 0.79), own.rgb);
  vec3 side = mix(own.rgb, inner, 0.82) * (0.65 + 0.48 * leaf) * (0.65 + 0.35 * vH);                         // 옆면 = 대표 색 + 잎 무늬 + 아래쪽 그늘
  float overhead = smoothstep(0.74, 0.96, vd.y);
  vec3 c = mix(side, top.rgb, max(overhead, smoothstep(0.15, 0.65, vH)));
  c = mix( c, vec3( 0.38, 0.31, 0.25 ) * ( 0.7 + 0.5 * leaf ), bare * 0.85 );           // 잎 진 가지 색
  diffuseColor.rgb *= c;
}`);
  };
  mat.side = THREE.DoubleSide;
  return mat;
}
// ---------------------------------------------------------------- Sand3D 나무 모델
// scripts/31_sand3d_trees.py 가 만든 trees3d/<이름>_lod0|1.glb (Sand3D Nature, Sandflow, CC BY 4.0).
// 자리·높이·수관 반지름·종류는 trees.bin(지면 그림 속 나무) 그대로, 모양만 모델로 바꾼다.
// 잎 색은 지면 그림의 그 나무를 위에서 비춰 입혀(위에서 보면 그림과 같은 색), 모델의 면 색 밝기로 잎 덩어리 명암만 남긴다.
// 줄기·가지는 모델 색. 멀리서는 가벼운 모델(약 360 삼각형), 가까이서는 자세한 모델(약 1,400 삼각형)로 바꿔 그린다.
var sandLods = [];
function sandTreeMaterial(map, uTile, kind, leafLum, crownBase) {
  // 예전 나무(그림 윤곽 덩어리)와 같은 결: 매끈한 덩어리 + 위는 지면 그림 그대로 + 옆은 그 나무 색에 잎 뭉치 무늬와 속 그늘.
  // 모양만 sand3d 로 만든 수종별 실루엣(scripts/33_sand3d_author.py). 꼭짓점 색 밝기 = 수관 속 그늘, A = 잎(1)/줄기(0)
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, map });   // 계절 색은 아래에서 수종별로 직접(상록수가 가을·겨울에 물들지 않게)
  mat.onBeforeCompile = (sh) => {
    const autumn = [0, 0, 0, 0, 0, 0.12, 0.88, 1, 0];
    Object.assign(sh.uniforms, { uTile, uBare, uSnow, uKind: { value: kind }, uLeafLum: { value: leafLum }, uCrownBase: { value: crownBase },
      uAutumn: { get value() { const s = env.season; return s ? THREE.MathUtils.lerp(autumn[s.a], autumn[s.b], s.t) : 0; } } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTile;\nuniform float uCrownBase;\nattribute vec4 tcol;\nvarying vec4 vTcol;\nvarying vec2 vCUv;\nvarying float vH;\nvarying float vLeafUp;\nvarying float vSeed;\nvarying vec3 vInst;\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
          // 잎 덩어리는 수관 아래쪽을 더 내려 붙임(예전 나무처럼 수관이 키의 절반 넘게): 숲에서 줄기 사이가 덜 비어 보이게
          if ( tcol.a > 0.5 && uCrownBase > 0.2 ) {
            float nb = uCrownBase * 0.68;
            transformed.y = nb + ( transformed.y - uCrownBase ) * ( 1.0 - nb ) / ( 1.0 - uCrownBase );
          }`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        {
          #ifdef USE_INSTANCING_COLOR
          vInst = instanceColor;
          #else
          vInst = vec3( 0.45, 0.6, 0.22 );
          #endif
          vec4 wq = modelMatrix * instanceMatrix * vec4( position, 1.0 );   // 그림 좌표는 가로 위치만 쓰므로 원래 위치로 충분
          vec4 c0 = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          vec3 scale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vLeafUp = normalize(normal / max(scale, vec3(.001))).y;
          vH = clamp( ( position.y - uCrownBase ) / max( 1.0 - uCrownBase, 0.05 ), 0.0, 1.0 ); vTcol = tcol; vWp = wq.xyz;
          vMapUv = vec2( ( wq.x - uTile.x ) / uTile.z, ( uTile.y + wq.z ) / uTile.z );
          vCUv = vec2( ( c0.x - uTile.x ) / uTile.z, ( uTile.y + c0.z ) / uTile.z );
          vSeed = fract( sin( dot( c0.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
${foliageSample}
uniform float uBare; uniform float uSnow; uniform float uKind; uniform float uLeafLum; uniform float uAutumn;
varying float vLeafUp;
varying vec4 vTcol; varying vec2 vCUv; varying float vH; varying float vSeed; varying vec3 vInst; varying vec3 vWp;
float h3s( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float n3s( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( h3s( i ), h3s( i + vec3( 1, 0, 0 ) ), f.x ), mix( h3s( i + vec3( 0, 1, 0 ) ), h3s( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( h3s( i + vec3( 0, 0, 1 ) ), h3s( i + vec3( 1, 0, 1 ) ), f.x ), mix( h3s( i + vec3( 0, 1, 1 ) ), h3s( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`)
      .replace('#include <color_fragment>', '')
      .replace('#include <map_fragment>', `
{
  float leafRole = step( 0.5, vTcol.a );
  float leaf = n3s( vWp * 2.0 ) * 0.6 + n3s( vWp * 5.5 ) * 0.4;              // 잎 뭉치 무늬(0.5 m, 0.18 m)
  vec3 vd = normalize( cameraPosition - vWp );
  // 잎 진 때: 상록 침엽수(종류 1)와 잣나무꼴(지면 kind 2 중 낙엽송 아닌 것은 uKind 1 로 들어옴)는 그대로, 나머지는 잎 무늬가 옅은 곳부터 지움
  // 한겨울(uBare 0.9 넘음)에는 낙엽수 잎을 모두 지우고, 잎이 지는 동안에는 나무마다 조금씩 다르게 듬성듬성 지움
  float bare = uKind == 1.0 ? 0.0 : uBare * ( 0.55 + 0.45 * vSeed );
  if ( leafRole > 0.5 && bare > 0.0 && ( uBare >= 0.9 || leaf < 0.25 + bare * 0.75 ) ) discard;
  vec3 inst = pow( vInst, vec3( 2.2 ) );                   // 이 나무 대표 색(지면 그림에서 잰 값)
  vec4 top = texture2D( map, vMapUv );                     // 이 자리를 위에서 본 그림
  vec3 own = texture2D( map, vCUv ).rgb;                   // 수관 가운데 그림 색
  vec3 inner = texture2D( map, mix( vCUv, vMapUv, 0.79 ) ).rgb;
  own = leafSample(own, vCUv, inst);
  vec3 topc = leafSample(top.rgb, vMapUv, own);
  inner = leafSample(inner, mix(vCUv, vMapUv, 0.79), own);
  float ao = clamp( dot( vTcol.rgb, vec3( 0.299, 0.587, 0.114 ) ) / max( uLeafLum, 0.04 ), 0.6, 1.08 );
  vec3 side = mix( own, inner, 0.82 ) * ( 0.65 + 0.48 * leaf ) * ( 0.65 + 0.35 * vH ) * ao;   // 옆면 = 그림 색 + 잎 무늬 + 아래쪽·속 그늘
  float overhead = smoothstep( 0.74, 0.96, vd.y );
  vec3 leafC = mix( side, topc * ( 0.72 + 0.4 * leaf ), max( overhead, smoothstep( 0.35, 0.85, vH ) ) ) * 0.94;
  {
    // 밝은 연두·노랑 그림 조각이 수관 전체를 물들이지 않게: 노란 기운을 초록 쪽으로, 밝기는 상한까지만
    leafC.r = mix( leafC.r, min( leafC.r, leafC.g * 0.6 ), 0.5 );
    float Lc = dot( leafC, vec3( 0.3, 0.59, 0.11 ) );
    leafC *= min( 1.0, 0.22 / max( Lc, 1e-3 ) );
  }
  vec3 fall = uKind == 4.0 ? vec3( 1.82, 1.22, 0.12 ) : uKind == 5.0 ? vec3( 1.22, 0.59, 0.24 ) : uKind == 2.0 ? vec3( 1.65, 1.17, 0.07 ) :
              uKind == 3.0 ? vec3( 1.8, 0.34, 0.12 ) : mix( vec3( 1.08, 0.88, 0.25 ), vec3( 1.72, 0.46, 0.1 ), vSeed );
  if ( uKind != 1.0 ) leafC = mix( leafC, fall * dot( leafC, vec3( 0.3, 0.59, 0.11 ) ), uAutumn );
  else leafC = leafC * 0.84 * ( 1.0 - 0.18 * uBare );                 // 상록수: 조금 짙게, 겨울엔 더 짙은 초록
  float coat = smoothstep(.12, .78, vLeafUp) * (.32 + .68 * smoothstep(.12, .82, vH));
  float pockets = smoothstep(.28,.72,leaf + .19 * (n3s(vWp*.7)-.5));
  leafC = mix(leafC,vec3(.82,.86,.90) * (.73+.27*leaf),uSnow * coat * (.13+.78*pockets));
  vec3 wood = pow( vTcol.rgb, vec3( 2.2 ) ) * ( 0.8 + 0.4 * leaf );
  diffuseColor.rgb *= mix( wood, leafC, leafRole );
}`);
  };
  mat.side = THREE.DoubleSide;
  return mat;
}
async function loadSandGeo(file, ranges) {
  const gl = await new GLTFLoader(manager).loadAsync(new URL('trees3d/' + file, BASE).href + ver());
  let geo = null;
  gl.scene.updateMatrixWorld(true);
  gl.scene.traverse((o) => { if (o.isMesh && !geo) { geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld); } });
  if (!geo) throw new Error(file + ' 에 모양이 없습니다');
  const col = geo.getAttribute('color');
  if (!col || col.itemSize !== 4) throw new Error(file + ' 에 잎/줄기 표시(꼭짓점 색 A)가 없습니다');
  geo.setAttribute('tcol', col); geo.deleteAttribute('color');
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const [visible, trunk, crown] = ranges.map(n => 3 * n);
  if (visible + trunk + crown !== geo.index.count) throw new Error(file + ' 면 수 불일치');
  geo.userData.ranges = { visible, trunk, crown };
  geo.setDrawRange(0, visible);
  geo.computeBoundingSphere();
  return geo;
}
async function buildSandTrees(a, ST, n) {
  const idx = await getJSON('trees3d/index.json');
  const byKind = [[], [], [], []];
  const variants = idx.assets.flatMap(A => A.variant ? [A.variant] : []);
  const assets = await Promise.all([...idx.assets, ...variants].map(async A => {
    const [g0, g1] = await Promise.all(['lod0', 'lod1'].map(lod => loadSandGeo(A.key + '_' + lod + '.glb', A.ranges[lod])));
    const t = g1.getAttribute('tcol'); let s = 0, m = 0;
    for (let i = 0; i < t.count; i++) if (t.getW(i) > 0.5) { s += 0.299 * t.getX(i) + 0.587 * t.getY(i) + 0.114 * t.getZ(i); m++; }
    return { ...A, g: [g0, g1], leafLum: m ? s / m : 0.25 };
  }));
  idx.assets.forEach((A, i) => byKind[A.kind].push(i));
  const variantsByTree = new Map();
  variants.forEach((A, i) => A.treeIds.forEach(id => variantsByTree.set(id, idx.assets.length + i)));
  let species = null;
  // 같은 개수라도 순서가 바뀌면 종류별 기본값을 쓴다.
  const fingerprint = bytes => {
    let hash = 2166136261;
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
    return (hash >>> 0).toString(16).padStart(8, '0');
  };
  if (idx.species && fingerprint(new Uint8Array(a.buffer)) === idx.species.treesHash) {
    try {
      const bytes = new Uint8Array(await getBuf('trees3d/species.bin'));
      if (bytes.length === n && fingerprint(bytes) === idx.species.binHash &&
          bytes.every(v => v === 255 || v < idx.assets.length)) species = bytes;
    } catch { /* 자료가 없으면 기존 종류로 고른다. */ }
  }
  for (let k = 0; k < 4; k++) if (!byKind[k].length) byKind[k] = byKind[0];
  if (!byKind[0].length) return false;
  treeCount = n;
  const NT = meta.ground.tiles, TM = meta.ground.tile_m, pat = meta.trees.canopy || 'canopy/c_{r}_{c}.jpg';
  const tileOf = (e, nn) => [clamp(Math.floor((HALF - nn) / TM), 0, NT - 1), clamp(Math.floor((e + HALF) / TM), 0, NT - 1)];
  const lists = {};
  for (let i = 0; i < n; i++) {
    const o = i * ST, [r, c] = tileOf(a[o], a[o + 1]);
    const kind = ST > 8 ? Math.round(a[o + 8]) : (a[o + 3] < 2.5 ? 3 : 0);
    const sd = Math.sin(a[o] * 12.9898 + a[o + 1] * 78.233) * 43758.5453, rnd = sd - Math.floor(sd);
    let v = species && species[i] !== 255 ? species[i] : byKind[kind][Math.floor(rnd * byKind[kind].length)];
    if (species && idx.assets[v].variant && variantsByTree.has(i)) v = variantsByTree.get(i);
    (lists[`${r}_${c}_${v}`] ||= { r, c, v, idx: [] }).idx.push(o);
  }
  const g = new THREE.Group(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  const maps = {};
  sandLods = [];
  for (const L of Object.values(lists)) {
    const key = `${L.r}_${L.c}`;
    if (!maps[key]) {
      let map, pad = meta.trees.canopy_pad_m || 0; try { map = await loadTex(pat.replace('{r}', L.r).replace('{c}', L.c)); } catch (e) { map = groundMats[L.r][L.c].userData.baseMap; pad = 0; }
      maps[key] = { map, uTile: { value: new THREE.Vector3(-HALF + L.c * TM - pad, HALF - L.r * TM + pad, TM + 2 * pad) }, mats: {} };
    }
    const A = assets[L.v], T = maps[key];
    const seasonKind = A.key === 'larch' ? 4 : A.key === 'oak' ? 5 : A.kind !== 0 ? 1 : A.key === 'ginkgo' ? 2 : A.key === 'cherry' ? 3 : 0;
    const mat = sandTreeMaterial(T.map, T.uTile, seasonKind, A.leafLum, A.crown_base || 0.4);
    tintedMats.push(mat);
    const im = new THREE.InstancedMesh(A.g[1], mat, L.idx.length);
    L.idx.forEach((o, j) => {
      const e = a[o], nn = a[o + 1], zg = a[o + 2], h = Math.max(a[o + 3], 0.5), r = Math.max(a[o + 4], 0.5);
      const sd = Math.sin(e * 12.9898 + nn * 78.233) * 43758.5453, rnd = sd - Math.floor(sd);
      Q.setFromAxisAngle(Y, rnd * 6.283);
      const sx = 1.12 * (A.cover_k || 1) * r / Math.max(A.crown_r, 0.1);   // 위에서 본 잎 넓이가 그림 속 수관만큼 되게(cover_k) + 이웃과 살짝 겹치게   // 수관이 그림 속 나무를 다 덮게 조금 넉넉히
      im.setMatrixAt(j, M.compose(P.set(e, zg - 0.05, -nn), Q, S.set(sx, h, sx)));
      im.setColorAt(j, C.setRGB(a[o + 5], a[o + 6], a[o + 7]));
    });
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.computeBoundingSphere();
    im.castShadow = true; im.receiveShadow = true;
    im.onBeforeShadow = (_r, _o, _c, _s, geo) => {
      const { visible, trunk, crown } = geo.userData.ranges;
      geo.setDrawRange(visible, trunk + (seasonKind !== 1 && uBare.value >= 0.9 ? 0 : crown));
    };
    im.onAfterShadow = (_r, _o, _c, _s, geo) => geo.setDrawRange(0, geo.userData.ranges.visible);
    sandLods.push({ im, g: A.g, e: -HALF + (L.c + 0.5) * TM, n: HALF - (L.r + 0.5) * TM, half: TM / 2 });
    g.add(im);
  }
  g.visible = layerState.trees; scene.add(g); groups.trees = g;
  seasonTrees = null;
  applySeason();
  return true;
}

let treeCount = 0;
async function buildTrees() {
  const a = new Float32Array(await getBuf(meta.trees.file));
  const ST = (meta.trees.fields || []).length || 8;
  // 기본은 sand3d 로 직접 만든 수종별 나무(scripts/33·34). 주소에 ?trees=classic 이면 예전 그림 윤곽 나무
  if (new URLSearchParams(location.search).get('trees') !== 'classic') {   // (이 함수 안 Q 는 회전값이라 주소 값은 따로 읽음)
    try { if (await buildSandTrees(a, ST, Math.floor(a.length / ST))) return; }
    catch (err) { console.warn('Sand3D 나무를 불러오지 못해 예전 나무로 그립니다', err); }
  }
  const rings = meta.trees.outline ? new Float32Array(await getBuf(meta.trees.outline)) : null;
  const rays = meta.trees.rays || 0;
  const stepN = LITE && !rings ? 2 : 1, n = Math.floor(a.length / ST / stepN);
  if (rings && rings.length !== n * rays) throw new Error('수관 윤곽과 나무 수가 다릅니다.');
  treeCount = n;
  const NT = meta.ground.tiles, TM = meta.ground.tile_m, pat = meta.trees.canopy || 'canopy/c_{r}_{c}.jpg';
  const tileOf = (e, nn) => [clamp(Math.floor((HALF - nn) / TM), 0, NT - 1), clamp(Math.floor((e + HALF) / TM), 0, NT - 1)];
  const GEO = rings ? null : [0, 1, 2, 3].map(crownVariants);
  const lists = {};
  for (let i = 0; i < n; i++) {
    const o = i * stepN * ST, [r, c] = tileOf(a[o], a[o + 1]);
    const kind = ST > 8 ? Math.round(a[o + 8]) : (a[o + 3] < 2.5 ? 3 : 0), v = (i * 7 + (i >> 3)) % 3;
    (lists[`${r}_${c}_${kind}_${v}`] ||= { r, c, kind, v, idx: [] }).idx.push(o);
  }
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.6, 1, 6, 1, true); trunkGeo.translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a4636 }), pineTrunkMat = new THREE.MeshLambertMaterial({ color: 0x8a5a3c });
  const g = new THREE.Group(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
  const maps = {}, trunks = [[], []];
  for (const L of Object.values(lists)) {
    const key = `${L.r}_${L.c}`;
    if (!maps[key]) {
      let map, pad = meta.trees.canopy_pad_m || 0; try { map = await loadTex(pat.replace('{r}', L.r).replace('{c}', L.c)); } catch (e) { map = groundMats[L.r][L.c].userData.baseMap; pad = 0; }
      maps[key] = { map, uTile: { value: new THREE.Vector3(-HALF + L.c * TM - pad, HALF - L.r * TM + pad, TM + 2 * pad) }, mats: {} };
    }
    const T = maps[key], mat = T.mats[L.kind] ||= treeMaterial(T.map, T.uTile, L.kind);
    if (!T.mats['_' + L.kind]) { tintedMats.push(mat); T.mats['_' + L.kind] = 1; }
    const im = rings ? new THREE.Mesh(new THREE.BufferGeometry(), mat)
                     : new THREE.InstancedMesh(GEO[L.kind][L.v], mat, L.idx.length);
    const pos = [], center = [], indices = [];
    L.idx.forEach((o, j) => {
      const e = a[o], nn = a[o + 1], zg = a[o + 2], r = Math.max(a[o + 4], 0.5), kind = L.kind;
      const h = Math.max(a[o + 3], 0.5);
      const ch = kind === 3 ? h + 0.1 : kind === 1 ? Math.min(h * 0.45, Math.max(r * 1.1, 2.2)) : kind === 2 ? h * 0.82 : Math.min(Math.max(r * 1.4, h * 0.5), h * 0.8);
      const sd = Math.sin(e * 12.9898 + nn * 78.233) * 43758.5453, rnd = sd - Math.floor(sd);
      Q.setFromAxisAngle(Y, rnd * 6.283);
      const rr = kind === 2 ? r * 0.85 : r;
      if (rings) {
        // 같은 윤곽을 위로 갈수록 좁혀, 위에서는 원화의 외곽선이 그대로 보인다.
        const base = pos.length / 3, start = o / ST * rays;
        const profile = kind === 2 ? [[0.65, 0], [1, 0.20], [0.57, 0.65], [0.18, 0.90]]
                                  : [[0.62, 0], [1, 0.32], [0.80, 0.72], [0.42, 0.94]];
        for (const [width, lift] of profile) {
          for (let k = 0; k < rays; k++) {
            const angle = 2 * Math.PI * k / rays, d = rings[start + k] * width;
            const relief = 0.048 * Math.sin(Math.PI * lift) * Math.sin(5 * angle + rnd * 6.283);
            pos.push(e + d * Math.cos(angle), zg + h - ch + ch * (lift + relief), -nn + d * Math.sin(angle));
            center.push(e, -nn, lift);
          }
        }
        const tip = pos.length / 3;
        pos.push(e, zg + h, -nn); center.push(e, -nn, 1);
        pos.push(e, zg + h - ch, -nn); center.push(e, -nn, 0);
        for (let k = 0; k < rays; k++) {
          const next = (k + 1) % rays;
          for (let level = 0; level < 3; level++) {
            const lo = base + level * rays, hi = lo + rays;
            indices.push(lo+k, hi+k, lo+next, lo+next, hi+k, hi+next);
          }
          indices.push(base+3*rays+k, tip, base+3*rays+next, base+k, base+next, tip+1);
        }
      } else {
        im.setMatrixAt(j, M.compose(P.set(e, zg + h - ch - (kind === 3 ? 0.1 : 0), -nn), Q, S.set(rr, ch, rr)));
      }
      if (kind !== 3) {
        const tr = kind === 1 ? Math.min(0.45, Math.max(0.18, h * 0.022)) : Math.min(0.5, Math.max(0.15, r * 0.08));
        trunks[kind === 1 ? 1 : 0].push([e, nn, zg, h - ch + ch * 0.3, tr, kind === 1 ? (rnd - 0.5) * 0.18 : 0, rnd]);
      }
    });
    if (rings) {
      im.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      im.geometry.setAttribute('crownCenter', new THREE.Float32BufferAttribute(center, 3));
      im.geometry.setIndex(indices);
      im.geometry.computeVertexNormals();
      im.geometry.computeBoundingSphere();
    } else {
      im.instanceMatrix.needsUpdate = true;
    }
    im.castShadow = true; im.receiveShadow = true;
    g.add(im);
  }
  trunks.forEach((list, k) => {
    if (!list.length) return;
    const tm = new THREE.InstancedMesh(trunkGeo, k ? pineTrunkMat : trunkMat, list.length), Q2 = new THREE.Quaternion(), A = new THREE.Vector3();
    list.forEach(([e, nn, zg, th, tr, lean, rnd], i) => {
      Q2.setFromAxisAngle(A.set(Math.cos(rnd * 6.283), 0, Math.sin(rnd * 6.283)), lean);   // 소나무 줄기는 조금 기울게
      tm.setMatrixAt(i, M.compose(P.set(e, zg - 0.2, -nn), Q2, S.set(tr, th, tr)));
    });
    tm.instanceMatrix.needsUpdate = true; tm.castShadow = true; tm.frustumCulled = false; g.add(tm);
  });
  g.visible = layerState.trees; scene.add(g); groups.trees = g;
  seasonTrees = null;
  applySeason();
}

// ---------------------------------------------------------------- 길: 자동차(가상) + 가로등
let lampCount = 0;
const CAR_COLORS = [0xf4f2ee, 0xf4f2ee, 0xf4f2ee, 0x2a2c30, 0x2a2c30, 0xb9bcc0, 0xb9bcc0, 0x8a2f2a, 0x2f4f7a, 0xe9c54a, 0x6c7a70];
async function buildRoads() {
  const roads = await getJSON('roads.json');
  // 선분 끝점을 3 m 로 묶어 이어지는 길 찾기
  const key = (p) => `${Math.round(p[0] / 3)}_${Math.round(p[1] / 3)}`;
  const ends = new Map();
  const lines = roads.map((pts, i) => {
    const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    for (const [end, p] of [[0, pts[0]], [1, pts[pts.length - 1]]]) { const kk = key(p); (ends.get(kk) || ends.set(kk, []).get(kk)).push({ line: i, end }); }
    return { pts, cum, len: cum[cum.length - 1] };
  });
  roadGraph = { lines, ends, key };
  const total = lines.reduce((s, l) => s + l.len, 0);
  // 자동차
  const nCars = LITE ? 60 : Math.min(160, Math.round(total / 150));
  const body = new THREE.BoxGeometry(1.75, 0.95, 4.2); body.translate(0, 0.72, 0);
  const cab = new THREE.BoxGeometry(1.55, 0.62, 2.2); cab.translate(0, 1.42, -0.15);
  const merged = mergeBoxes(body, cab);
  cars = new THREE.InstancedMesh(merged, new THREE.MeshLambertMaterial({ vertexColors: true }), nCars);
  cars.castShadow = true; cars.frustumCulled = false;
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const C = new THREE.Color();
  for (let i = 0; i < nCars; i++) {
    let pick = rnd() * total, li = 0;
    while (li < lines.length - 1 && pick > lines[li].len) pick -= lines[li++].len;
    carData.push({ line: li, s: Math.min(pick, lines[li].len), dir: rnd() < 0.5 ? 1 : -1, v: 4.5 + rnd() * 5, wait: 0 });
    cars.setColorAt(i, C.setHex(CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)], THREE.SRGBColorSpace));
  }
  cars.instanceColor.needsUpdate = true;
  cars.visible = layerState.cars; scene.add(cars); groups.cars = cars;
  stepCars(0);
  // 가로등: 길 따라 36 m 마다 따뜻한 빛 웅덩이 (밤에만 보임)
  const pts = [];
  for (const l of lines) for (let s = 12; s < l.len; s += 36) { const q = along(l, s); pts.push(q); }
  lampCount = pts.length;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const cx = cv.getContext('2d'), gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,214,150,1)'); gr.addColorStop(0.25, 'rgba(255,190,110,.55)'); gr.addColorStop(1, 'rgba(255,170,90,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  // 지형과 같은 2 m 꼭짓점과 대각선을 써서 비탈에서도 빛이 도로에 붙게 한다.
  const pos = [], uv = [], indices = [], step = meta.dem.step, radius = 13;
  for (const q of pts) {
    const onDeck = deckAt(q.e, q.n, true) !== null;
    const west = Math.max(-HALF, step * Math.floor((q.e - radius) / step));
    const east = Math.min(HALF, step * Math.ceil((q.e + radius) / step));
    const north = Math.min(HALF, step * Math.ceil((q.n + radius) / step));
    const south = Math.max(-HALF, step * Math.floor((q.n - radius) / step));
    if (east <= west || north <= south) continue;
    const cols = (east - west) / step + 1, start = pos.length / 3, visible = [];
    for (let n = north; n >= south; n -= step) for (let e = west; e <= east; e += step) {
      const deck = onDeck ? deckAt(e, n, true) : null, terrain = ground(e, n);
      visible.push(!onDeck || deck !== null);
      pos.push(e, Math.max(terrain, deck ?? terrain) + 0.055, -n);
      uv.push(.5 + (e - q.e) / (2 * radius), .5 + (n - q.n) / (2 * radius));
      if (e > west && n < north) {
        const end = visible.length - 1, a = end - cols - 1, b = end - cols, d = end - 1;
        if (visible[a] && visible[d] && visible[b]) indices.push(start + a, start + d, start + b);
        if (visible[b] && visible[d] && visible[end]) indices.push(start + b, start + d, start + end);
      }
    }
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); pg.setIndex(indices);
  lampMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const pools = new THREE.Mesh(pg, lampMat);
  pools.frustumCulled = false; pools.renderOrder = 5;
  lamps = new THREE.Group(); lamps.add(pools); lamps.visible = false; scene.add(lamps);
}
function mergeBoxes(a, b) {
  const g = new THREE.BufferGeometry(), A = a.toNonIndexed(), B = b.toNonIndexed();
  const pos = new Float32Array(A.attributes.position.count * 3 + B.attributes.position.count * 3);
  pos.set(A.attributes.position.array, 0); pos.set(B.attributes.position.array, A.attributes.position.count * 3);
  const nor = new Float32Array(pos.length);
  nor.set(A.attributes.normal.array, 0); nor.set(B.attributes.normal.array, A.attributes.normal.count * 3);
  const col = new Float32Array(pos.length);
  for (let i = 0; i < pos.length / 3; i++) { const cabin = i >= A.attributes.position.count; const s = cabin ? 0.42 : 1; col[i * 3] = s; col[i * 3 + 1] = s * (cabin ? 1.1 : 1); col[i * 3 + 2] = s * (cabin ? 1.25 : 1); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
function along(l, s) {
  s = Math.min(Math.max(s, 0), l.len);
  let k = 1; while (k < l.cum.length - 1 && l.cum[k] < s) k++;
  const a = l.pts[k - 1], b = l.pts[k], t = (s - l.cum[k - 1]) / Math.max(l.cum[k] - l.cum[k - 1], 1e-6);
  return { e: a[0] + (b[0] - a[0]) * t, n: a[1] + (b[1] - a[1]) * t, de: b[0] - a[0], dn: b[1] - a[1] };
}
const carM = new THREE.Matrix4(), carQ = new THREE.Quaternion(), carP = new THREE.Vector3(), carS = new THREE.Vector3(1, 1, 1), carE = new THREE.Euler();
function stepCars(dt) {
  if (!cars || !roadGraph) return;
  const { lines, ends, key } = roadGraph;
  for (let i = 0; i < carData.length; i++) {
    const c = carData[i]; let l = lines[c.line];
    c.s += c.dir * c.v * dt;
    if (c.s > l.len || c.s < 0) {                               // 길 끝: 이어지는 길로 넘어가거나 돌아섬
      const endIdx = c.s > l.len ? 1 : 0, p = endIdx ? l.pts[l.pts.length - 1] : l.pts[0];
      const opts = (ends.get(key(p)) || []).filter((o) => o.line !== c.line);
      if (opts.length) {
        const o = opts[(i * 7 + Math.floor(performance.now() / 997)) % opts.length];
        c.line = o.line; l = lines[c.line]; c.dir = o.end === 0 ? 1 : -1; c.s = o.end === 0 ? 0 : l.len;
      } else { c.dir = -c.dir; c.s = Math.min(Math.max(c.s, 0), l.len); }
    }
    const q = along(l, c.s), il = 1 / Math.max(Math.hypot(q.de, q.dn), 1e-6);
    const de = q.de * il * c.dir, dn = q.dn * il * c.dir;
    const e = q.e + dn * 1.6, n = q.n - de * 1.6;               // 진행 방향 오른쪽 차로
    const h0 = roadZ(e, n), h1 = roadZ(e + de * 2, n + dn * 2);
    carE.set(-Math.atan2(h1 - h0, 2), Math.atan2(-de, dn) + Math.PI, 0, 'YXZ');
    cars.setMatrixAt(i, carM.compose(carP.set(e, h0 + 0.05, -n), carQ.setFromEuler(carE), carS));
  }
  cars.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- 고르기(건물 클릭·호버)
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pickBuilding(x, y) {
  if (!pickMeshes.length) return null;
  ndc.set(x / W * 2 - 1, -(y / H * 2 - 1));
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(pickMeshes, false)[0];
  if (!hit) return null;
  const bi = Math.round(hit.object.geometry.attributes._building.getX(hit.face.a));
  return byIndex[bi] || null;
}
const pub = (b) => b && ({ id: b.id, name: b.name, campus: b.campus, floors: b.floors, height: b.height, top: b.top, ground: b.ground, roofType: b.roofType, use: b.use, year: b.year, area: b.area, e: b.e, n: b.n, heightSource: b.heightSource, facade: b.facade });
let selected = null, hovered = null;
Small.select = (id, opt = {}) => {
  const b = id == null ? null : (byId.get(id) ?? byId.get(+id) ?? null);
  selected = b; showHighlight(b);
  emit('select', { building: pub(b) });
  if (b && opt.fly) {
    const size = Math.sqrt(b.area || 100);
    Small.flyTo({ e: b.e, n: b.n, mpp: Math.min(Math.max((size * 5 + b.height * 2) / Math.min(W, H), 0.09), 0.45) }, 1.3);
  }
};

// ---------------------------------------------------------------- 조작
// 구글 어스와 같은 조작
//  마우스: 왼쪽 끌기 = 지도를 잡고 이동(놓으면 미끄러짐) · Shift+끌기 또는 가운데 버튼 끌기 = 화면 가운데를 기준으로 돌리고(좌우) 기울이기(상하)
//          Ctrl+끌기 = 누른 자리를 기준으로 돌리고 기울이기 · 오른쪽 끌기 = 누른 자리로 확대(아래로)·축소(위로)
//          휠 = 커서 자리로 확대·축소 · 왼쪽 두 번 누르기 = 그 자리로 확대 · 오른쪽 두 번 누르기 = 그 자리에서 축소
//  터치:   한 손가락 = 이동 · 두 손가락 벌리기 = 확대 · 두 손가락 비틀기 = 회전 · 두 손가락 함께 위아래 = 기울이기
//          두 번 누르기 = 확대 · 두 번 누르고 누른 채 위아래로 밀기 = 확대·축소
//  키보드: 화살표 = 이동 · Shift+←→ = 회전 · Shift+↑↓ = 기울이기 · PageUp/PageDown = 확대·축소 (누르고 있으면 계속)
//          n = 북쪽 위로 · u = 위에서 내려다보기 · r = 시점 초기화 · o = 2D/3D 전환 · Space = 움직임 멈춤 (ui.js 가 받아 넘김)
const ptrs = new Map();
let drag = null, anim = null, orbit = 0;
const cam = { vx: 0, vy: 0, glide: false, zoomTo: null, zx: 0, zy: 0, samples: [], vb: 0, vt: 0, spin: false };
const wheelAcc = { dx: 0, dy: 0, zl: 0, x: 0, y: 0 };
const SOFT = HALF + 30, HARD = HALF + 420;
const outside = () => Math.abs(view.e) > SOFT || Math.abs(view.n) > SOFT;
const clampView = () => {
  view.e = clamp(view.e, -HARD, HARD); view.n = clamp(view.n, -HARD, HARD);
  if (!(anim && anim.free)) view.mpp = clamp(view.mpp, LIM.mppMin, LIM.mppMax);
  view.tilt = clamp(view.tilt, LIM.tiltMin, LIM.tiltMax);
  camDirty = true;
};
const stopCam = () => { cam.glide = false; cam.vx = cam.vy = 0; cam.zoomTo = null; cam.spin = false; cam.vb = cam.vt = 0; };
const endIntro = () => { if (anim && anim.free) Small.skipIntro?.(); };       // 내려오는 도중이면 도착 자리로 옮긴 뒤에 다음 조작을 받는다
let held = false;                                                             // 화면 층이 지도를 붙잡고 있는 동안(이름표 위에서 끌기)
const panPx = (dx, dy) => { const g = screenToGround(-dx, -dy); view.e += g.e; view.n += g.n; };   // 화면 속 지도가 (dx, dy) 만큼 손을 따라옴
function dragBy(dx, dy) {
  cam.glide = false; cam.zoomTo = null;
  panPx(dx, dy); clampView();
  const now = performance.now();
  cam.samples.push({ t: now, x: dx, y: dy });
  while (cam.samples.length && now - cam.samples[0].t > 90) cam.samples.shift();
}
function release() {
  const now = performance.now(), S = cam.samples.filter((q) => now - q.t < 90);
  cam.samples = [];
  if (S.length < 2) return;
  const span = Math.max(16, now - S[0].t) / 1000;
  cam.vx = S.reduce((a, q) => a + q.x, 0) / span; cam.vy = S.reduce((a, q) => a + q.y, 0) / span;
  const sp = Math.hypot(cam.vx, cam.vy), max = 4200;
  if (sp > max) { cam.vx *= max / sp; cam.vy *= max / sp; }
  cam.glide = sp > 60;
}
function zoomAt(f, x, y) {
  const m0 = view.mpp, m1 = clamp(m0 * f, LIM.mppMin, LIM.mppMax);
  const g = screenToGround(x - W / 2, y - H / 2), k = 1 - m1 / m0;   // 커서 아래 지점이 제자리에 있도록
  view.e += g.e * k; view.n += g.n * k; view.mpp = m1; camDirty = true;
}
function zoomStep(f, x = W / 2, y = H / 2) {           // f > 1: 확대. 목표를 정해 두고 매 프레임 부드럽게 다가감
  endIntro(); anim = null;
  cam.zoomTo = clamp((cam.zoomTo ?? view.mpp) / f, LIM.mppMin, LIM.mppMax); cam.zx = x; cam.zy = y;
}
// 한 점(P)을 기준으로 돌리고 기울이기: P 가 화면의 같은 자리에 머물도록 화면 가운데를 옮긴다. P 가 없으면 화면 가운데가 기준.
function orbitBy(db, dt, P) {
  const t0 = view.tilt, t1 = clamp(t0 + dt, LIM.tiltMin, LIM.tiltMax);
  if (!P) { view.bearing += db; view.tilt = t1; clampView(); return; }
  if (db) {                                              // 방위: 기준점 둘레로 가운데를 시계 방향으로 돌림
    const a = rad(db), ve = view.e - P.e, vn = view.n - P.n;
    view.e = P.e + ve * Math.cos(a) + vn * Math.sin(a); view.n = P.n - ve * Math.sin(a) + vn * Math.cos(a);
    view.bearing += db;
  }
  if (t1 !== t0) {                                       // 기울기: 기준점의 화면 높이(앞쪽 거리·높이차로 정해짐)를 그대로 둠
    const f = fwd(), r = right();
    const de = P.e - view.e, dn = P.n - view.n, fe = f.x, fn = -f.z, re = r.x, rn = -r.z;
    const df = de * fe + dn * fn, dr = de * re + dn * rn, dh = P.h - view.h;
    const Y = df * Math.sin(rad(t0)) + dh * Math.cos(rad(t0));
    const df1 = (Y - dh * Math.cos(rad(t1))) / Math.sin(rad(t1));
    view.e = P.e - fe * df1 - re * dr; view.n = P.n - fn * df1 - rn * dr;
    view.tilt = t1;
  }
  clampView();
}
// 키를 누르고 있는 동안 움직임(속도는 부드럽게 붙고 놓으면 부드럽게 멈춤)
const keysHeld = new Set(); let keyShift = false;
const keyVel = { x: 0, y: 0, b: 0, t: 0, z: 0 };
function stepKeys(dt) {
  const k = (c) => keysHeld.has(c);
  const tx = (k('ArrowLeft') ? 1 : 0) - (k('ArrowRight') ? 1 : 0), ty = (k('ArrowUp') ? 1 : 0) - (k('ArrowDown') ? 1 : 0);
  const pan = Math.min(W, H) * 0.8;                        // 화면 짧은 변의 80% / 초
  const tgt = { x: keyShift ? 0 : tx * pan, y: keyShift ? 0 : ty * pan, b: keyShift ? -tx * 55 : 0, t: keyShift ? -ty * 35 : 0, z: (k('PageUp') ? 1 : 0) - (k('PageDown') ? 1 : 0) };
  const a = 1 - Math.exp(-dt / 0.16);
  let any = false;
  for (const c of ['x', 'y', 'b', 't', 'z']) { keyVel[c] += (tgt[c] - keyVel[c]) * a; if (Math.abs(keyVel[c]) < (c === 'z' ? 0.01 : 0.5)) keyVel[c] = tgt[c] === 0 ? 0 : keyVel[c]; if (keyVel[c]) any = true; }
  if (!any) return;
  endIntro(); anim = null;
  if (keyVel.x || keyVel.y) panPx(keyVel.x * dt, keyVel.y * dt);
  if (keyVel.b || keyVel.t) orbitBy(keyVel.b * dt, keyVel.t * dt, null);
  if (keyVel.z) zoomAt(Math.exp(-keyVel.z * 1.6 * dt), W / 2, H / 2);
  clampView();
}
const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']);
Small.navKey = (key, down, shift) => {                    // 화면 층(ui.js)이 키 입력을 넘겨줌
  keyShift = !!shift;
  if (!NAV_KEYS.has(key)) return false;
  if (down) { keysHeld.add(key); cam.glide = false; } else keysHeld.delete(key);
  return true;
};
addEventListener('blur', () => { keysHeld.clear(); keyShift = false; });

const pinchState = (a, b) => ({ d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, ay: a.y, by: b.y });
let lastTap = null, lastRight = null, lastPtrType = 'mouse';                    // 두 번 누르기(터치)·오른쪽 두 번 누르기를 알아보려고
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });   // 가운데 버튼의 자동 스크롤 막기
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); lastPtrType = e.pointerType;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  endIntro(); anim = null; stopCam(); cam.samples = [];
  const rect = canvas.getBoundingClientRect(), x = e.clientX - rect.left, y = e.clientY - rect.top;
  let mode = 'pan', pivot = null;
  if (e.pointerType !== 'touch') {
    if (e.button === 2) mode = 'zoom';
    else if (e.button === 1 || e.shiftKey) mode = 'orbit';
    else if (e.ctrlKey || e.metaKey) { mode = 'orbit'; const p = Small.pick(x, y); if (p) pivot = { e: p.e, n: p.n, h: p.h }; }
  } else if (ptrs.size === 1 && lastTap && performance.now() - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
    mode = 'tapzoom';                                      // 두 번째 누름: 떼면 확대, 누른 채 밀면 확대·축소
  }
  drag = { x: e.clientX, y: e.clientY, x0: x, y0: y, mode, pivot, button: e.button, moved: drag ? drag.moved : 0, pinched: !!drag, pinch: null, gesture: null, acc: 0 };
  if (ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; drag.pinch = pinchState(a, b); drag.mode = 'pan'; }
  canvas.style.cursor = mode === 'orbit' ? 'move' : mode === 'zoom' ? 'ns-resize' : 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  if (!ptrs.has(e.pointerId)) { hoverAt(e.clientX - rect.left, e.clientY - rect.top); return; }
  if (e.pointerType === 'mouse' && e.buttons === 0) { endPtr(e); return; }   // 창 밖에서 놓아 pointerup 을 못 받은 경우
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!drag) return;
  if (ptrs.size >= 2 && drag.pinch) {
    // 두 손가락: 처음 조금 움직인 모양으로 "기울이기"(둘이 같이 위아래) 또는 "벌리기·비틀기·이동"을 정한다
    const [a, b] = [...ptrs.values()], p1 = pinchState(a, b), p0 = drag.pinch;
    const dya = p1.ay - p0.ay, dyb = p1.by - p0.by, dmx = p1.cx - p0.cx, dmy = p1.cy - p0.cy;
    if (!drag.gesture) {
      drag.acc += Math.abs(dmx) + Math.abs(dmy) + Math.abs(p1.d - p0.d);
      drag.sum = drag.sum || { dya: 0, dyb: 0, mx: 0, dd: 0, da: 0 };
      drag.sum.dya += dya; drag.sum.dyb += dyb; drag.sum.mx += dmx; drag.sum.dd += p1.d - p0.d; drag.sum.da += p1.a - p0.a;
      if (drag.acc > 14) {
        const s = drag.sum, vertical = Math.sign(s.dya) === Math.sign(s.dyb) && Math.min(Math.abs(s.dya), Math.abs(s.dyb)) > 6 && Math.abs(s.mx) < Math.abs(s.dya + s.dyb) * 0.35;
        drag.gesture = vertical && Math.abs(s.dd) < 18 && Math.abs(s.da) < 0.12 ? 'tilt' : 'pinch';
      }
    }
    if (drag.gesture === 'tilt') orbitBy(0, dmy * 0.25, null);
    else if (drag.gesture === 'pinch') {
      panPx(dmx, dmy);
      zoomAt(p0.d / Math.max(p1.d, 1), p1.cx - rect.left, p1.cy - rect.top);
      view.bearing -= (p1.a - p0.a) * 180 / Math.PI;
      clampView();
    }
    drag.pinch = p1; drag.pinched = true;
    return;
  }
  if (ptrs.size > 1) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.mode === 'orbit') {
    const db = dx * 0.25, dt = dy * 0.2;          // 오른쪽으로 끌면 오른쪽으로 돈다(구글 어스와 같은 쪽)
    orbitBy(db, dt, drag.pivot);
    const now = performance.now();                        // 놓은 뒤 조금 더 돌도록 속도를 기억
    cam.vb = lerp(cam.vb, db / Math.max((now - (drag.tm || now - 16)) / 1000, 0.008), 0.5); drag.tm = now;
  } else if (drag.mode === 'zoom' || (drag.mode === 'tapzoom' && drag.moved > 6)) {
    zoomAt(Math.exp(-dy * 0.006), drag.x0, drag.y0); clampView();   // 아래로 밀면 확대(누른 자리를 향해)
  } else if (drag.mode === 'pan') dragBy(dx, dy);
  if (hovered) { hovered = null; emit('hover', { building: null, x: 0, y: 0 }); }
});
const endPtr = (e) => {
  const rect = canvas.getBoundingClientRect();
  ptrs.delete(e.pointerId);
  if (!drag) return;
  if (ptrs.size === 0) {
    const x = e.clientX - rect.left, y = e.clientY - rect.top, now = performance.now(), tap = drag.moved < 5 && !drag.pinched && e.type === 'pointerup';
    if (tap && drag.mode === 'tapzoom') { zoomStep(2, x, y); lastTap = null; }
    else if (tap && drag.button === 2) {                  // 오른쪽 두 번 누르기: 그 자리에서 축소
      if (lastRight && now - lastRight.t < 420 && Math.hypot(x - lastRight.x, y - lastRight.y) < 12) { zoomStep(0.5, x, y); lastRight = null; }
      else lastRight = { t: now, x, y };
    } else if (tap && drag.button === 0) {
      if (e.pointerType === 'touch') lastTap = { t: now, x: e.clientX, y: e.clientY };
      const ev = { x, y, shift: e.shiftKey, handled: false };
      emit('click', ev);                                   // 화면 층이 먼저 받아 쓸 수 있다(내 장소 목록에 핀 꽂기)
      if (!ev.handled) { const b = pickBuilding(x, y); Small.select(b ? b.id : null); }
    }
    if (drag.mode === 'orbit' && !drag.pinched && performance.now() - (drag.tm || 0) < 80 && Math.abs(cam.vb) > 8) { cam.spin = true; cam.spinPivot = drag.pivot; }
    else cam.vb = 0;
    if (drag.mode === 'pan' && !drag.pinched) release(); else cam.samples = [];
    drag = null; canvas.style.cursor = 'grab';
  } else {                                                 // 손가락이 남음: 둘 이상이면 처음 둘로 계속, 하나면 그 손가락으로 이어서 끈다
    const [a, b] = [...ptrs.values()];
    cam.samples = [];
    if (b) drag.pinch = pinchState(a, b);
    else { drag.pinch = null; drag.x = a.x; drag.y = a.y; drag.mode = 'pan'; }
  }
};
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('lostpointercapture', (e) => { if (ptrs.has(e.pointerId)) endPtr(e); });
addEventListener('blur', () => { ptrs.clear(); cam.samples = []; if (drag) { drag = null; canvas.style.cursor = 'grab'; } });
canvas.addEventListener('pointerleave', () => { if (hovered) { hovered = null; emit('hover', { building: null, x: 0, y: 0 }); canvas.style.cursor = 'grab'; } });
function onWheel(e) {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect(), x = e.clientX - rect.left, y = e.clientY - rect.top;
  const unit = e.deltaMode === 1 ? 100 / 3 : e.deltaMode === 2 ? 400 : 1;          // 줄 단위로 오는 휠(Firefox)은 세 줄이 한 칸
  const notch = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));   // 마우스 휠 한 칸
  if (e.ctrlKey && !notch) { endIntro(); anim = null; stopCam(); wheelAcc.zl += -e.deltaY * unit * 0.011; wheelAcc.x = x; wheelAcc.y = y; }   // 트랙패드 벌리기: 손가락을 그대로 따라감
  else if (e.shiftKey && !notch) { endIntro(); anim = null; cam.glide = false; wheelAcc.dx += e.deltaX * unit; wheelAcc.dy += e.deltaY * unit; }     // Shift+스크롤: 이동
  else if (e.deltaY) {                                                            // 마우스 휠과 두 손가락 스크롤: 커서 자리로 확대·축소
    cam.glide = false;
    zoomStep(notch ? Math.pow(1.45, -Math.sign(e.deltaY) * Math.min(3, Math.abs(e.deltaY * unit) / 100 || 1)) : Math.exp(-e.deltaY * unit * 0.004), x, y);
  }
}
canvas.addEventListener('wheel', onWheel, { passive: false });
// Safari 트랙패드의 벌리기는 휠이 아니라 gesture 이벤트로 온다(터치 화면에서는 위의 포인터 처리가 맡으므로 손가락이 없을 때만)
let gestureScale = 1;
canvas.addEventListener('gesturestart', (e) => { e.preventDefault(); if (ptrs.size) return; endIntro(); anim = null; stopCam(); gestureScale = e.scale || 1; });
canvas.addEventListener('gesturechange', (e) => {
  e.preventDefault(); if (ptrs.size || !e.scale) return;
  const rect = canvas.getBoundingClientRect();
  zoomAt(gestureScale / e.scale, e.clientX - rect.left, e.clientY - rect.top); gestureScale = e.scale; clampView();
});
canvas.addEventListener('gestureend', (e) => e.preventDefault());
canvas.addEventListener('dblclick', (e) => { if (e.button !== 0 || lastPtrType === 'touch') return; const rect = canvas.getBoundingClientRect(); zoomStep(2, e.clientX - rect.left, e.clientY - rect.top); });
let hoverT = 0;
function hoverAt(x, y) {
  const now = performance.now();
  if (now - hoverT < 40 || anim) return;
  hoverT = now;
  const b = pickBuilding(x, y);
  canvas.style.cursor = b ? 'pointer' : 'grab';
  if (b !== hovered || b) { hovered = b; emit('hover', { building: pub(b), x, y }); }
}
canvas.style.cursor = 'grab';

// ---------------------------------------------------------------- 카메라 API
const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
Small.flyTo = (to, seconds = 1.2) => {
  endIntro();
  const from = { ...view }, tgt = { ...view, ...Object.fromEntries(Object.entries(to || {}).filter(([k, v]) => k in view && Number.isFinite(v))) };
  tgt.bearing = from.bearing + ((((tgt.bearing - from.bearing) % 360) + 540) % 360 - 180);       // 가까운 쪽으로 회전
  stopCam();
  if (seconds <= 0) { anim = null; Object.assign(view, tgt); clampView(); return; }
  anim = { from, to: tgt, t: 0, dur: seconds };
};
Small.zoomBy = (f, x, y) => zoomStep(f, x ?? W / 2, y ?? H / 2);
Small.panBy = (dx, dy) => { endIntro(); anim = null; cam.vx = clamp(cam.vx + dx * 3.2, -4200, 4200); cam.vy = clamp(cam.vy + dy * 3.2, -4200, 4200); cam.glide = true; };   // 화면 속 지도를 (dx, dy) 쯤 밀기
Small.dragBy = (dx, dy) => { endIntro(); anim = null; dragBy(dx, dy); };
Small.hold = (on) => { held = !!on; if (held) { endIntro(); anim = null; stopCam(); cam.samples = []; } }; Small.release = release; Small.wheel = onWheel; Small.stop = stopCam;
Small.orbit = (degPerSec) => { orbit = +degPerSec || 0; };            // 천천히 도는 카메라(TV 모드)
Small.toLL = toLL; Small.fromLL = fromLL;
Small.viewAt = () => { const ll = toLL(view.e, view.n); return { lat: ll.lat, lon: ll.lon, across: W * view.mpp, bearing: ((view.bearing % 360) + 360) % 360, tilt: view.tilt }; };
// 화면의 한 점 아래에 있는 것: 건물이면 그 건물과 맞은 자리, 아니면 땅 위의 자리
Small.pick = (x, y) => {
  ndc.set(x / W * 2 - 1, -(y / H * 2 - 1)); ray.setFromCamera(ndc, camera);
  const o = ray.ray.origin, d = ray.ray.direction, at = (t) => ({ e: o.x + d.x * t, n: -(o.z + d.z * t), h: o.y + d.y * t });
  const hit = pickMeshes.length ? ray.intersectObjects(pickMeshes, false)[0] : null;
  let tg = null, prev = 0;
  for (let t = 0; t < 9000; t += 8) { const q = at(t); if (q.h <= ground(q.e, q.n)) { tg = t; break; } prev = t; }
  if (tg != null) { let a = prev, b = tg; for (let i = 0; i < 12; i++) { const m = (a + b) / 2, q = at(m); if (q.h <= ground(q.e, q.n)) b = m; else a = m; } tg = b; }
  if (hit && (tg == null || hit.distance <= tg)) return { ...at(hit.distance), building: pub(byIndex[Math.round(hit.object.geometry.attributes._building.getX(hit.face.a))] || null) };
  return tg == null ? null : { ...at(tg), building: null };
};
Small.rotateBy = (deg) => Small.flyTo({ bearing: (anim && !anim.free ? anim.to.bearing : view.bearing) + deg }, 0.5);
Small.setBearing = (deg) => Small.flyTo({ bearing: deg }, 0.6);
Small.setTilt = (deg) => Small.flyTo({ tilt: deg }, 0.5);
Small.is2D = () => view.tilt > 80;
Small.toggle2D = () => Small.flyTo({ tilt: view.tilt > 80 ? 45 : 90 }, 0.8);      // 구글 어스의 2D/3D 단추
Small.resetView = () => Small.flyTo({ bearing: 0, tilt: 90 }, 0.9);               // 북쪽 위로, 위에서 내려다보기
Small.stopAll = () => { endIntro(); anim = null; stopCam(); orbit = 0; keysHeld.clear(); for (const c in keyVel) keyVel[c] = 0; };
Small.home = () => Small.flyTo({ ...home }, 1.4);
Small.project = (e, n, h) => {
  const v = new THREE.Vector3(e, h, -n).project(camera);
  return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, visible: Math.abs(v.x) <= 1.05 && Math.abs(v.y) <= 1.05 };
};
Small.ground = ground;
Small.heightAt = (e, n) => {                       // 그 자리의 지붕(건물이 있으면)·다리 상판 또는 땅 높이
  const g = Math.max(ground(e,n),deckAt(e,n) ?? -Infinity); if (!pickMeshes.length) return g;
  ray.set(new THREE.Vector3(e, 3000, -n), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObjects(pickMeshes, false)[0];
  return hit ? Math.max(hit.point.y, g) : g;
};
Small.search = (q) => { q = String(q || '').trim().toLowerCase(); return q ? Small.places.filter((p) => p.name.toLowerCase().includes(q)) : []; };
Small.getBuilding = (id) => pub(byId.get(id) ?? byId.get(+id));
Small._debug = { scene, camera, renderer, view, groups, env, light, fx };

// ---------------------------------------------------------------- 그리기
let last = performance.now(), lastCamKey = '', envTick = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  if (anim && anim.delay > 0) anim.delay -= dt;
  else if (anim) {
    anim.t = Math.min(1, anim.t + dt / anim.dur);
    const k = ease(anim.t), a = anim.from, b = anim.to;
    view.e = lerp(a.e, b.e, k); view.n = lerp(a.n, b.n, k); view.bearing = lerp(a.bearing, b.bearing, k); view.tilt = lerp(a.tilt, b.tilt, k);
    view.mpp = Math.exp(lerp(Math.log(a.mpp), Math.log(b.mpp), k));
    clampView();
    if (anim.t >= 1) anim = null;
  } else {
    if (wheelAcc.dx || wheelAcc.dy) { panPx(-wheelAcc.dx, -wheelAcc.dy); wheelAcc.dx = wheelAcc.dy = 0; clampView(); }
    if (wheelAcc.zl) { zoomAt(Math.exp(-wheelAcc.zl), wheelAcc.x, wheelAcc.y); wheelAcc.zl = 0; clampView(); }
    if (cam.zoomTo != null) {                                   // 단계 확대: 목표로 부드럽게
      const m = view.mpp, nm = m * Math.pow(cam.zoomTo / m, 1 - Math.exp(-dt / 0.085));
      zoomAt((Math.abs(Math.log(cam.zoomTo / nm)) < 0.002 ? cam.zoomTo : nm) / m, cam.zx, cam.zy);
      if (view.mpp === cam.zoomTo || Math.abs(Math.log(cam.zoomTo / view.mpp)) < 0.002) cam.zoomTo = null;
      clampView();
    }
    stepKeys(dt);
    if (!drag && !held) {
      if (cam.spin) {                                           // 돌리기를 놓은 뒤 조금 더 돌다가 멈춤
        orbitBy(cam.vb * dt, 0, cam.spinPivot);
        cam.vb *= Math.exp(-dt / 0.3); if (Math.abs(cam.vb) < 2) cam.spin = false;
      }
      if (cam.glide) {                                          // 놓은 뒤 미끄러짐: 길고 자연스럽게, 지도 밖에서는 급히 멈춤
        panPx(cam.vx * dt, cam.vy * dt);
        const k = Math.exp(-dt / (outside() ? 0.08 : 0.34)); cam.vx *= k; cam.vy *= k;
        if (Math.hypot(cam.vx, cam.vy) < 12) cam.glide = false;
        clampView();
      } else if (outside()) {                                   // 지도 밖이면 되돌아옴
        const k = 1 - Math.exp(-dt / 0.14);
        view.e += (clamp(view.e, -SOFT, SOFT) - view.e) * k; view.n += (clamp(view.n, -SOFT, SOFT) - view.n) * k;
        if (Math.abs(view.e) - SOFT < 0.2) view.e = clamp(view.e, -SOFT, SOFT);
        if (Math.abs(view.n) - SOFT < 0.2) view.n = clamp(view.n, -SOFT, SOFT);
        camDirty = true;
      }
      if (orbit) { view.bearing += orbit * dt; camDirty = true; }
    }
  }
  uFogT.value += dt;
  {  // 화면 가운데 기준점을 시선을 따라 땅 위로 옮김: 그림은 그대로이고(직교 투영), 돌리기·기울이기·확대의 기준이 늘 땅에 붙는다
    const t = rad(view.tilt), sn = Math.sin(t), ct = Math.cos(t), f = fwd();
    for (let k = 0; k < 4; k++) {
      const gap = view.h - ground(view.e, view.n); if (Math.abs(gap) < 0.01) break;
      const s = clamp(gap / Math.max(sn, 0.25), -60, 60) * 0.8;
      view.e += f.x * ct * s; view.n += -f.z * ct * s; view.h -= sn * s; camDirty = true;
      if (sn > 0.999) { view.h = ground(view.e, view.n); break; }
    }
  }
  envTick += dt;
  if (envTick > 1) { envTick = 0; refreshEnv(false); if (env.weatherMode === 'live' && Date.now() - env.liveAt > 600000) { env.liveAt = Date.now(); loadWeather(); } }
  stepLight(dt);
  stepWeather(dt);
  if (layerState.cars && cars) stepCars(dt);
  if (camDirty) { applyCamera(); camDirty = false; shadowDirty = true; }
  if (shadowDirty) { updateShadow(); shadowDirty = false; }
  if (measureTrees) renderer.info.reset();
  renderer.render(scene, camera);
  const key = `${view.e.toFixed(2)},${view.n.toFixed(2)},${view.bearing.toFixed(2)},${view.tilt.toFixed(2)},${view.mpp.toFixed(4)},${W},${H}`;
  if (key !== lastCamKey) { lastCamKey = key; Small.camera = cameraInfo(); emit('camera', Small.camera); }
  emit('frame', {});
}
new ResizeObserver(resize).observe(host);
resize(); applyCamera(); refreshEnv(true); Object.assign(light, structuredClone(lightTarget)); applyLight(); buildWeatherFx(); if (env.weatherMode === 'live') loadWeather(); Small.camera = cameraInfo();
requestAnimationFrame(frame);
init().catch((err) => { console.error(err); progress(0, '장면을 불러오지 못했습니다: ' + (err?.message || err)); emit('error', { message: String(err?.message || err) }); });
