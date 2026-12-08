// 시험용 가짜 장면: index.html?mock 일 때만 scene.js 대신 불린다.
// window.Small API 를 흉내 내고, #map 안의 2D 캔버스에 상자 건물을 기울여 그린다 (three.js 없이).
// 좌표: e 동쪽(m), n 북쪽(m), 범위 -800..800. 화면 투영: 카메라 방위 bearing 이 화면 위, tilt 로 깊이를 눌러 그린다.

const listeners = new Map();
const emit = (type, data) => { for (const fn of listeners.get(type) || []) { try { fn(data); } catch (e) { console.error(e); } } };

// ---- 가짜 건물 ----
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const CAMPUS = ["대학본부", "중앙도서관", "학생회관", "공학관", "제2공학관", "인문사회관", "디자인관", "체육관", "국제교류관", "산학협력관", "기숙사 A동", "기숙사 B동", "교수연구동", "실험실습동", "보건소"];
const NEAR = ["충주시 주민센터", "푸른마을아파트 101동", "푸른마을아파트 102동", "새한빌딩", "중앙교회", "충주 우체국", "꽃가람 초등학교", "한빛상가", "동산빌라", "교통병원"];
const ROOFS = ["flat", "gable", "hip", "flat", "flat"];
const USES = ["교육연구시설", "업무시설", "공동주택", "근린생활시설", "종교시설"];
const buildings = [];
let id = 1;
function add(name, campus, e, n) {
  const floors = 1 + Math.floor(rnd() * (campus ? 7 : 12));
  const w = 14 + rnd() * (campus ? 40 : 22), d = 12 + rnd() * 20, ground = 60 + (e + n) * 0.01;
  const height = floors * 3.6 + 1;
  buildings.push({ id: id++, name, campus, floors, height, ground, top: ground + height, roofType: ROOFS[Math.floor(rnd() * 5)], use: campus ? "교육연구시설" : USES[Math.floor(rnd() * 5)],
    year: 1975 + Math.floor(rnd() * 48), area: Math.round(w * d), e, n, w, d, rot: (rnd() - 0.5) * 0.5, heightSource: rnd() < 0.6 ? "건축물대장 높이" : "항공사진 측정" });
}
CAMPUS.forEach((nm) => add(nm, true, (rnd() - 0.5) * 520, (rnd() - 0.5) * 420));
NEAR.forEach((nm) => add(nm, false, (rnd() < 0.5 ? -1 : 1) * (300 + rnd() * 420), (rnd() - 0.5) * 1400));
for (let i = 0; i < 160; i++) add(null, false, (rnd() - 0.5) * 1560, (rnd() - 0.5) * 1560);
buildings.forEach((b) => { if (Math.abs(b.e) < 260 && Math.abs(b.n) < 210 && !b.name) b.campus = rnd() < 0.5; });
const places = buildings.filter((b) => b.name).map(({ id, name, campus, e, n, top, floors }) => ({ id, name, campus, e, n, top, floors }));

// ---- 카메라 ----
const view = { e: 0, n: 0, bearing: 20, tilt: 50, mpp: 1.0 };
let time = "day", selectedId = null, hoverId = null;
const layers = [
  { key: "trees", label: "나무", on: true, count: 2400 },
  { key: "cars", label: "자동차", on: true, count: 310 },
  { key: "outlines", label: "윤곽선", on: true, count: null },
  { key: "shadows", label: "그림자", on: true, count: null },
  { key: "lights", label: "가로등", on: false, count: 186 },
];

const box = document.getElementById("map");
const cv = document.createElement("canvas"); cv.style.cssText = "width:100%;height:100%;touch-action:none;cursor:grab";
box.appendChild(cv);
const ctx = cv.getContext("2d");
let W = 0, H = 0, dpr = 1;
function resize() { dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; }
resize(); addEventListener("resize", () => { resize(); camChanged(); });

const rad = (d) => d * Math.PI / 180;
function basis() { const b = rad(view.bearing); return { fe: Math.sin(b), fn: Math.cos(b), re: Math.cos(b), rn: -Math.sin(b), st: Math.sin(rad(view.tilt)), ct: Math.cos(rad(view.tilt)) }; }
function project(e, n, h = 0) {
  const B = basis(), de = e - view.e, dn = n - view.n, x = de * B.re + dn * B.rn, y = de * B.fe + dn * B.fn;
  const sx = W / 2 + x / view.mpp, sy = H / 2 - (y * B.st + (h - 60) * B.ct) / view.mpp;
  return { x: sx, y: sy, visible: sx > -200 && sy > -200 && sx < W + 200 && sy < H + 200, depth: y };
}
function unproject(sx, sy) {
  const B = basis(), x = (sx - W / 2) * view.mpp, y = ((H / 2 - sy) * view.mpp) / Math.max(0.2, B.st);
  return [view.e + x * B.re + y * B.fe, view.n + x * B.rn + y * B.fn];
}
function camState() {
  return { bearing: ((view.bearing % 360) + 360) % 360, tilt: view.tilt, mpp: view.mpp, center: { e: view.e, n: view.n }, quad: [unproject(0, 0), unproject(W, 0), unproject(W, H), unproject(0, H)] };
}
let camDirty = true;
const camChanged = () => { camDirty = true; };
const clamp = () => { view.e = Math.max(-800, Math.min(800, view.e)); view.n = Math.max(-800, Math.min(800, view.n)); view.mpp = Math.max(0.08, Math.min(3, view.mpp)); view.tilt = Math.max(25, Math.min(90, view.tilt)); };

// ---- 그리기 ----
const PAL = {
  day: { ground: "#e8e0cc", grid: "rgba(90,80,60,.08)", roof: [236, 230, 218], wall: [205, 196, 180], campus: [230, 214, 196], edge: "rgba(40,34,28,.55)", tint: null },
  golden: { ground: "#eed9bb", grid: "rgba(110,70,40,.10)", roof: [245, 222, 190], wall: [212, 180, 150], campus: [244, 206, 170], edge: "rgba(60,36,20,.55)", tint: null },
  night: { ground: "#272c3a", grid: "rgba(200,210,255,.05)", roof: [92, 98, 124], wall: [62, 66, 88], campus: [104, 100, 126], edge: "rgba(0,0,0,.6)", tint: null },
};
function corners(b) {
  const c = Math.cos(b.rot), s = Math.sin(b.rot), hw = b.w / 2, hd = b.d / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => [b.e + x * c - y * s, b.n + x * s + y * c]);
}
let shapes = [];   // 화면에 그린 건물 다각형 (누름·호버 판정)
function draw() {
  const P = PAL[time];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = P.ground; ctx.fillRect(0, 0, W, H);
  // 50 m 격자와 범위 테두리
  ctx.strokeStyle = P.grid; ctx.lineWidth = 1; ctx.beginPath();
  for (let v = -800; v <= 800; v += 50) { let a = project(v, -800), b = project(v, 800); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); a = project(-800, v); b = project(800, v); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
  ctx.stroke();
  const list = buildings.map((b) => ({ b, d: project(b.e, b.n).depth })).sort((p, q) => q.d - p.d);
  shapes = [];
  for (const { b } of list) {
    const cs = corners(b), base = cs.map(([e, n]) => project(e, n, b.ground)), roof = cs.map(([e, n]) => project(e, n, b.top));
    if (roof.every((p) => !p.visible)) continue;
    const sel = b.id === selectedId, hov = b.id === hoverId;
    const col = sel ? [232, 93, 73] : b.campus ? P.campus : P.roof;
    for (let i = 0; i < 4; i++) {   // 벽
      const j = (i + 1) % 4, shade = 0.78 + 0.12 * Math.cos(i * 1.57 + rad(view.bearing));
      ctx.beginPath(); ctx.moveTo(base[i].x, base[i].y); ctx.lineTo(base[j].x, base[j].y); ctx.lineTo(roof[j].x, roof[j].y); ctx.lineTo(roof[i].x, roof[i].y); ctx.closePath();
      const w = P.wall.map((v, k) => Math.round((sel ? col[k] * 0.8 : v) * shade));
      ctx.fillStyle = `rgb(${w})`; ctx.fill(); if (layers[2].on) { ctx.strokeStyle = P.edge; ctx.lineWidth = 0.7; ctx.stroke(); }
    }
    ctx.beginPath(); roof.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
    ctx.fillStyle = `rgb(${col.map((v) => Math.round(v * (hov ? 1.04 : 1)))})`; ctx.fill();
    if (layers[2].on || sel) { ctx.strokeStyle = sel ? "#fff" : P.edge; ctx.lineWidth = sel ? 2 : 0.8; ctx.stroke(); }
    shapes.push({ b, poly: [...base, ...roof] });
  }
  if (time === "night" && layers[4].on) {   // 가로등 흉내
    ctx.globalCompositeOperation = "lighter";
    for (let v = -760; v <= 760; v += 80) for (const k of [-120, 120]) { const p = project(v, k, 60); const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 14 / Math.max(0.3, view.mpp)); g.addColorStop(0, "rgba(255,190,110,.5)"); g.addColorStop(1, "rgba(255,160,70,0)"); ctx.fillStyle = g; ctx.fillRect(p.x - 40, p.y - 40, 80, 80); }
    ctx.globalCompositeOperation = "source-over";
  }
}
function hit(sx, sy) {   // 앞쪽(나중에 그린) 건물부터: 바닥과 지붕 점들의 볼록 껍질 대신 바운딩 다각형 판정
  for (let i = shapes.length - 1; i >= 0; i--) {
    const pts = shapes[i].poly, xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    if (sx >= Math.min(...xs) && sx <= Math.max(...xs) && sy >= Math.min(...ys) && sy <= Math.max(...ys)) {
      const hull = convex(pts); if (inside(sx, sy, hull)) return shapes[i].b;
    }
  }
  return null;
}
function convex(pts) {
  const p = pts.map((q) => [q.x, q.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = []; for (const q of p) { while (lo.length >= 2 && cr(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up.at(-2), up.at(-1), q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function inside(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }

// ---- 비행 ----
let fly = null;
function flyTo(t, secs = 1.2) {
  const from = { ...view }, to = { e: t.e ?? view.e, n: t.n ?? view.n, mpp: t.mpp ?? view.mpp, bearing: t.bearing ?? view.bearing, tilt: t.tilt ?? view.tilt };
  let db = ((to.bearing - from.bearing) % 360 + 540) % 360 - 180; to.bearing = from.bearing + db;
  if (!secs) { Object.assign(view, to); clamp(); camChanged(); fly = null; return; }
  fly = { from, to, t0: performance.now(), dur: secs * 1000 };
}
function stepFly(now) {
  if (!fly) return;
  let f = Math.min(1, (now - fly.t0) / fly.dur); f = f < 0.5 ? 4 * f * f * f : 1 - Math.pow(-2 * f + 2, 3) / 2;
  for (const k of ["e", "n", "bearing", "tilt"]) view[k] = fly.from[k] + (fly.to[k] - fly.from[k]) * f;
  view.mpp = Math.exp(Math.log(fly.from.mpp) + (Math.log(fly.to.mpp) - Math.log(fly.from.mpp)) * f);
  clamp(); camChanged(); if (f >= 1) fly = null;
}

// ---- 조작 ----
let drag = null;
cv.addEventListener("contextmenu", (e) => e.preventDefault());
cv.addEventListener("pointerdown", (e) => { fly = null; drag = { x: e.clientX, y: e.clientY, rot: e.button === 2 || e.shiftKey, moved: 0 }; cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing"; });
cv.addEventListener("pointermove", (e) => {
  if (!drag) {
    const b = hit(e.clientX, e.clientY), nid = b ? b.id : null;
    if (nid !== hoverId) { hoverId = nid; }
    emit("hover", { building: b ? pub(b) : null, x: e.clientX, y: e.clientY });
    return;
  }
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.rot) { view.bearing -= dx * 0.3; view.tilt += dy * 0.25; }
  else { const B = basis(), x = -dx * view.mpp, y = (dy * view.mpp) / Math.max(0.2, B.st); view.e += x * B.re + y * B.fe; view.n += x * B.rn + y * B.fn; }
  clamp(); camChanged();
});
cv.addEventListener("pointerup", (e) => {
  cv.style.cursor = "grab";
  if (drag && drag.moved < 5) { const b = hit(e.clientX, e.clientY); select(b ? b.id : null, { fly: false }); }
  drag = null;
});
cv.addEventListener("pointerleave", () => { if (!drag && hoverId != null) { hoverId = null; emit("hover", { building: null, x: 0, y: 0 }); } });
cv.addEventListener("wheel", (e) => {
  e.preventDefault(); fly = null;
  const before = unproject(e.clientX, e.clientY);
  view.mpp *= Math.exp(e.deltaY * 0.0015); clamp();
  const after = unproject(e.clientX, e.clientY); view.e += before[0] - after[0]; view.n += before[1] - after[1];
  clamp(); camChanged();
}, { passive: false });

// ---- 공개 API ----
const pub = (b) => { const { w, d, rot, ...rest } = b; return { ...rest, name: b.name || null }; };
function select(idv, opt = {}) {
  const b = buildings.find((q) => q.id === idv) || null;
  selectedId = b ? b.id : null;
  if (b && opt.fly !== false) flyTo({ e: b.e, n: b.n, mpp: Math.min(view.mpp, 0.45) }, 1.0);
  emit("select", { building: b ? pub(b) : null });
}
const Small = {
  on: (t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
  off: (t, fn) => listeners.get(t)?.delete(fn),
  places: [],
  search: (q) => { const s = String(q).trim(); return s ? places.filter((p) => p.name.includes(s)) : []; },
  project: (e, n, h) => { const p = project(e, n, h); return { x: p.x, y: p.y, visible: p.visible }; },
  flyTo, select,
  zoomBy: (f) => flyTo({ mpp: view.mpp / f }, 0.35),
  rotateBy: (deg) => flyTo({ bearing: view.bearing + deg }, 0.45),
  setBearing: (deg) => flyTo({ bearing: deg }, 0.6),
  setTilt: (deg) => flyTo({ tilt: deg }, 0.6),
  home: () => flyTo({ e: 0, n: 0, mpp: 1.0, bearing: 20, tilt: 50 }, 1.2),
  setTime: (t) => { time = PAL[t] ? t : "day"; Small.time = time; emit("time", { time }); },
  time,
  layers,
  setLayer: (k, on) => { const l = layers.find((q) => q.key === k); if (l) l.on = !!on; },
  get camera() { return camState(); },
  ready: false,
  stats: null,
};
window.Small = Small;

// ---- 루프와 가짜 로딩 ----
function loop(now) {
  requestAnimationFrame(loop);
  stepFly(now);
  draw();
  if (camDirty) { camDirty = false; emit("camera", camState()); }
  emit("frame", { now });
}
requestAnimationFrame(loop);
const params = new URLSearchParams(location.search);
const steps = [[0.15, "지형을 불러오는 중…"], [0.4, "건물 1,119동을 세우는 중…"], [0.7, "나무와 자동차를 놓는 중…"], [0.92, "그림자를 드리우는 중…"]];
steps.forEach(([r, text], i) => setTimeout(() => emit("progress", { ratio: r, text }), 200 + i * 300));
setTimeout(() => {
  Small.places = places;
  Small.ready = true;
  Small.stats = { buildings: 1119, named: places.length, trees: 2400, cars: 310 };
  emit("ready", { stats: Small.stats });
  if (params.get("time")) Small.setTime(params.get("time"));
  if (params.get("sel")) select(+params.get("sel"), { fly: true });
}, 1500);
