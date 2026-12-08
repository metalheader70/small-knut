import { seoulClock } from './env.js';
// 작은 교통대: 3D 장면(window.Small) 위에 얹는 화면 층.
// 왼쪽 위 메뉴 막대와 그 아래 패널(검색·장소·레이어·소개) 또는 선택 카드, 오른쪽 위 버튼 열과 나침반,
// 왼쪽 아래 상태 줄, 오른쪽 아래 미니맵, 건물 이름표, 호버 툴팁, 처음 로딩 화면.
// 장면 조작(끌기·휠·터치)은 scene.js 가 #map 에서 직접 받는다. 여기 요소들은 자기 면 위에서만 포인터를 받는다.

const S = window.Small;
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fmt = (n) => Number(n).toLocaleString("ko-KR");
const el = (tag, attrs = {}, html = "") => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (html) e.innerHTML = html; return e; };
const narrow = matchMedia("(max-width: 700px)");

// ---------------------------------------------------------------- 로딩 화면
const loader = $("#loader"), loadFill = $("#loadfill"), loadMsg = $("#loadmsg");
function loadError(text) { loader.classList.add("err"); loadMsg.textContent = text; }
if (!S) {
  loadError("장면을 불러오지 못했습니다. " + (window.__sceneError ? "(" + window.__sceneError + ")" : "small/scene.js 를 확인해 주세요."));
  throw new Error("window.Small 이 없습니다");
}

// ---------------------------------------------------------------- 아이콘 (직접 그린 단순한 선 아이콘)
const ICON = {
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>',
  day: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" class="fill"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/></svg>',
  golden: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 16a5.5 5.5 0 0 1 11 0z" class="fill"/><path d="M2.5 16h19M5 19.5h14M12 4.5v3M4.6 8.6l2 2M19.4 8.6l-2 2"/></svg>',
  night: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 14.6A7.6 7.6 0 0 1 9.4 4.5a7.8 7.8 0 1 0 10.1 10.1z" class="fill"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  rotL: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5H4.5V2"/><path d="M4.8 5.5A8 8 0 1 1 4 13"/></svg>',
  rotR: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5.5h3.5V2"/><path d="M19.2 5.5A8 8 0 1 0 20 13"/></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>',
  sndOff: '<svg viewBox="0 0 24 24" aria-hidden="true" class="i-snd-off"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  sndOn: '<svg viewBox="0 0 24 24" aria-hidden="true" class="i-snd-on"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.3a8 8 0 0 1 0 11.4"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
const TIME = {
  day: { name: "한낮", next: "golden", label: "시간대: 낮 (누르면 노을)" },
  golden: { name: "해 질 녘", next: "night", label: "시간대: 노을 (누르면 밤)" },
  night: { name: "밤", next: "day", label: "시간대: 밤 (누르면 낮)" },
};

// ---------------------------------------------------------------- 뼈대
const bar = el("header", { class: "bar paper", id: "bar" }, `
  <span class="title">작은 교통대</span>
  <nav class="tools" aria-label="지도 메뉴">
    <button type="button" data-act="search" aria-expanded="false" title="검색 (/)">검색</button>
    <button type="button" data-act="places" aria-expanded="false">장소</button>
    <button type="button" data-act="layers" aria-expanded="false">레이어</button>
    <button type="button" data-act="sky" aria-expanded="false">하늘</button>
    <button type="button" data-act="tv" aria-expanded="false">TV</button>
    <button type="button" data-act="share" title="지금 보는 화면의 링크 복사">공유</button>
    <button type="button" data-act="about" aria-expanded="false">소개</button>
  </nav>`);
const drop = el("div", { class: "drop", id: "drop", hidden: "" });
const card = el("div", { class: "card", id: "card", hidden: "", role: "dialog", "aria-label": "선택한 건물" });
const sq = el("div", { class: "sq", id: "sq" }, `
  <button type="button" data-act="theme" aria-label="화면을 밝게 또는 어둡게" title="화면을 밝게 또는 어둡게"><span class="i-sun">${ICON.day}</span><span class="i-moon">${ICON.night}</span></button>
  <button type="button" data-act="in" aria-label="확대 (+)" title="확대 (+)">${ICON.plus}</button>
  <button type="button" data-act="out" aria-label="축소 (−)" title="축소 (−)">${ICON.minus}</button>
  <button type="button" data-act="rotl" aria-label="왼쪽으로 돌기" title="왼쪽으로 돌기">${ICON.rotL}</button>
  <button type="button" data-act="rotr" aria-label="오른쪽으로 돌기" title="오른쪽으로 돌기">${ICON.rotR}</button>
  <button type="button" data-act="full" aria-label="전체 화면" title="전체 화면">${ICON.full}</button>
  <button type="button" data-act="dim" class="dim" aria-label="2D 로 보기 (o)" title="2D 로 보기 (o)">2D</button>
  <button type="button" data-act="sound" aria-pressed="false" aria-label="소리 꺼짐" title="소리 꺼짐">${ICON.sndOff}${ICON.sndOn}</button>
  <button type="button" class="compass" data-act="north" aria-label="나침반: 누르면 북쪽이 위로" title="북쪽을 위로">
    <svg viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="17.5" class="ring"/>
      <g class="needle"><path d="M21 7.5l4 13.5h-8z" class="n"/><path d="M21 34.5l-4-13.5h8z" class="s"/><text x="21" y="3.6" class="lbl">N</text></g></svg>
  </button>`);
const status = el("div", { class: "status paper", id: "status", "aria-live": "off" }, `
  <span class="when" id="when"></span><span id="now"><span class="g loading">캠퍼스를 불러오는 중…</span></span>
  <span class="hint" id="hint">끌어서 이동 · 휠로 확대 · Shift+끌기로 돌리고 기울이기 · 오른쪽 끌기로 확대 · ? 단축키</span>`);
const credit = el("div", { class: "credit" }, `자료: 국토지리정보원 항공사진·수치지도 · 건축물대장 · <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> · 나무 모델 <a href="https://github.com/Sandflow-ai/sand3d" target="_blank" rel="noopener">sand3d</a>로 제작`);
const mini = el("div", { class: "minimap", id: "minimap", title: "누르거나 끌어서 이동" }, `<canvas width="392" height="392" aria-label="미니맵"></canvas><span class="cap">N ↑</span>`);
const labels = el("div", { id: "labels", "aria-hidden": "false" });
const tip = el("div", { class: "tip", hidden: "" });
document.body.append(labels, bar, drop, card, sq, status, mini, credit, tip);
// 손가락으로 쓰는 화면에서는 조작 안내도 손가락 기준으로
if (matchMedia("(pointer: coarse)").matches) $("#hint").textContent = "한 손가락으로 이동 · 두 손가락을 벌려 확대, 비틀어 회전, 함께 위아래로 밀어 기울이기";
// 이 요소들 위의 휠은 장면으로 넘기지 않는다 (패널 안에서는 스크롤)
for (const e of [bar, drop, card, sq, status, mini, credit]) e.addEventListener("wheel", (ev) => ev.stopPropagation(), { passive: true });

// ---------------------------------------------------------------- 상태
let cam = S.camera || null;          // 마지막 'camera' 값 (scene.js 가 Small.camera 를 주면 처음부터 씀)
let ready = false, stats = null, selected = null;
// 학교 누리집 캠퍼스지도의 층별 학과·시설(scripts/30_campus_info.py -> campus_info.json). 없으면 카드에서 빠질 뿐
let CI = {};
fetch(new URL("campus_info.json", import.meta.url), { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => { CI = (d && d.buildings) || {}; if (selected && !card.hidden) showCard(selected); })
  .catch(() => {});
// 학과·시설 이름으로 건물 찾기: [{...건물, hit: "컴퓨터공학전공 · 3층"}]
function searchDept(v) {
  const q = v.toLowerCase(), out = [];
  for (const [nm, ci] of Object.entries(CI)) {
    const p = (S.places || []).find((x) => x.name === nm);
    if (!p) continue;
    for (const f of ci.floors) {
      const it = f.items.find((x) => x.toLowerCase().includes(q));
      if (it) { out.push({ ...p, hit: `${it} · ${f.floor}` }); break; }
    }
  }
  return out;
}
let openPage = null;
const labelsOn = { v: true };

// ---------------------------------------------------------------- 밝기: 해가 지면 어두운 종이, 직접 고르면 그대로(기억해 둠)
let chosenTheme = store.get("kt-ui-theme");
function applyTheme() {
  const night = S.time === "night";
  document.body.dataset.night = night ? "1" : "0";
  document.body.dataset.time = TIME[S.time] ? S.time : "day";
  const ui = chosenTheme || (night ? "dark" : "light");
  if (document.body.dataset.ui !== ui) { document.body.dataset.ui = ui; drawMini(); }
}
function toggleTheme() {
  const next = document.body.dataset.ui === "dark" ? "light" : "dark";
  chosenTheme = next === (S.time === "night" ? "dark" : "light") ? null : next;   // 자동과 같아지면 다시 자동으로
  store.set("kt-ui-theme", chosenTheme); applyTheme();
}

// ---------------------------------------------------------------- 메뉴 막대와 패널
const tool = (n) => $(`.tools [data-act="${n}"]`, bar);
function openDrop(name, html, after) {
  if (openPage === name) return closeDrop();
  hideCard(true);   // 패널과 카드는 한 자리: 패널을 열면 선택도 푼다
  drop.innerHTML = html; drop.hidden = false; drop.scrollTop = 0; openPage = name;
  for (const n of ["search", "places", "layers", "sky", "tv", "about"]) tool(n).setAttribute("aria-expanded", String(n === name));
  after && after();
}
function closeDrop() {
  drop.hidden = true; drop.innerHTML = ""; openPage = null;
  for (const n of ["search", "places", "layers", "sky", "tv", "about"]) tool(n).setAttribute("aria-expanded", "false");
}
const sub = (b) => [b.campus ? "캠퍼스 건물" : "주변 건물", b.floors ? `${b.floors}층` : ""].filter(Boolean).join(" · ");
const pick = (id) => { closeDrop(); S.select(id, { fly: true }); };

// 검색: 로컬 건물 이름만
function searchPage() {
  openDrop("search", `
    <label class="find">${ICON.search}<input id="q" type="search" placeholder="건물·학과·시설 이름으로 찾기" aria-label="건물·학과·시설 이름으로 찾기" autocomplete="off" enterkeyhint="search"></label>
    <ul class="list results" id="sr"></ul><p class="note" id="sn" hidden></p>`, () => {
    const q = $("#q", drop), sr = $("#sr", drop), sn = $("#sn", drop);
    let res = [], hi = 0;
    const render = () => {
      const v = q.value.trim();
      const byName = v ? S.search(v) || [] : [];
      const byDept = v ? searchDept(v).filter((p) => !byName.some((b) => b.id === p.id)) : [];
      res = byName.concat(byDept).slice(0, 40);
      hi = 0;
      sr.innerHTML = res.map((b, i) => `<li><button type="button" data-i="${i}" class="${i === hi ? "hi" : ""}">${esc(b.name)}<small>${esc(b.hit || sub(b))}</small></button></li>`).join("");
      sn.textContent = !ready ? "건물 목록을 불러오는 중입니다." : "그런 건물이나 학과가 없습니다.";
      sn.hidden = !v || res.length > 0;
    };
    q.addEventListener("input", render);
    q.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); if (!res.length) return;
        hi = (hi + (e.key === "ArrowDown" ? 1 : res.length - 1)) % res.length;
        sr.querySelectorAll("button").forEach((b, i) => b.classList.toggle("hi", i === hi));
        sr.querySelectorAll("button")[hi]?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && res[hi]) { e.preventDefault(); pick(res[hi].id); }
    });
    sr.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) pick(res[+b.dataset.i].id); });
    setTimeout(() => q.focus(), 0);
  });
}

// 장소: 캠퍼스 건물 / 주변 건물
function placesPage() {
  const list = (S.places || []).slice().sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const group = (title, arr) => arr.length ? `<h3>${title} <span style="color:var(--mute);letter-spacing:0">${fmt(arr.length)}</span></h3><ul class="list inline">${arr.map((b) => `<li><button type="button" data-id="${esc(b.id)}">${esc(b.name)}${b.floors ? `<small>${b.floors}층</small>` : ""}</button></li>`).join("")}</ul>` : "";
  const html = list.length ? `<p class="mk"><button type="button" class="link" data-mklist>내 장소 목록 만들기</button></p>` + group("캠퍼스 건물", list.filter((b) => b.campus)) + group("주변 건물", list.filter((b) => !b.campus))
    : `<p class="note">${ready ? "이름이 있는 건물이 없습니다." : "건물 목록을 불러오는 중입니다."}</p>`;
  openDrop("places", html);
}
const idOf = (s) => (S.places || []).find((p) => String(p.id) === s)?.id ?? s;   // data-id 는 문자열: 원래 형(숫자/문자) 으로

// 레이어: 장면 레이어 + 이름표(화면 층이 직접)
function layersHTML() {
  const rows = (S.layers || []).map((l) => `<button type="button" data-layer="${esc(l.key)}" aria-pressed="${l.on ? "true" : "false"}"><span>${esc(l.label)}</span><small>${l.count != null ? fmt(l.count) : ""}</small></button>`);
  const named = (S.places || []).length;
  rows.push(`<button type="button" data-layer="__labels" aria-pressed="${labelsOn.v}"><span>이름표</span><small>${named ? fmt(named) : ""}</small></button>`);
  return `<section class="layers" aria-label="레이어">${rows.join("")}</section><p class="note">누를 때마다 켜고 끕니다.</p>`;
}
function layersPage() {
  openDrop("layers", layersHTML());
}
// 패널 안의 누름은 한 곳에서 받는다 (패널 내용은 열 때마다 새로 그린다)
drop.addEventListener("click", (e) => {
  if (openPage === "places") {
    if (e.target.closest("[data-mklist]")) { closeDrop(); window.SmallLists?.start(); return; }
    const b = e.target.closest("[data-id]"); if (b) pick(idOf(b.dataset.id));
  }
  else if (openPage === "tv") { const b = e.target.closest("[data-tv]"); if (b) location.href = location.pathname + "?tv=" + encodeURIComponent(b.dataset.tv); }
  else if (openPage === "layers") onLayerClick(e);
  else if (openPage === "sky") onSkyClick(e);
});
function onLayerClick(e) {
  const b = e.target.closest("[data-layer]"); if (!b) return;
  const on = b.getAttribute("aria-pressed") !== "true", k = b.dataset.layer;
  b.setAttribute("aria-pressed", String(on));
  if (k === "__labels") { labelsOn.v = on; document.body.classList.toggle("nolabels", !on); }
  else S.setLayer(k, on);
  renderStatus();
}

// 하늘: 시각(실시간/지정), 날씨(실시간/지정), 계절(실시간/지정)
const WEATHERS = [["live", "실시간"], ["clear", "맑음"], ["cloudy", "흐림"], ["rain", "비"], ["snow", "눈"], ["fog", "안개"]];
const SEASONS = [["live", "실시간"], ["spring", "봄"], ["summer", "여름"], ["autumn", "가을"], ["winter", "겨울"]];
const hm = (h) => { const m = Math.round(h * 60), hh = Math.floor(m / 60) % 24, mm = m % 60; return `${hh < 12 ? "오전" : "오후"} ${hh % 12 === 0 ? 12 : hh % 12}:${String(mm).padStart(2, "0")}`; };
const compass8 = (az) => ["북", "북동", "동", "남동", "남", "남서", "서", "북서"][Math.round(az / 45) % 8];
function skyHTML() {
  const e = S.env; if (!e) return `<p class="note">이 장면은 하늘 설정을 지원하지 않습니다.</p>`;
  const chips = (list, cur, attr) => list.map(([k, n]) => `<button type="button" data-${attr}="${k}" aria-pressed="${cur === k}">${n}</button>`).join("");
  const w = e.weather;
  const wNote = w.mode !== "live" ? "지정한 날씨입니다." : w.ok
    ? `충주 지금 날씨: ${esc(w.label)}${w.temp != null ? `, ${Math.round(w.temp)}°C` : ""}, 구름 ${Math.round((w.cloud || 0) * 100)}%, 바람 ${(w.wind || 0).toFixed(1)} m/s${w.updated ? ` (${hm(seoulClock(w.updated).getUTCHours() + seoulClock(w.updated).getUTCMinutes() / 60)} 확인)` : ""}`
    : "실시간 날씨를 가져오지 못해 맑음으로 보여 줍니다.";
  return `<div class="sky">
    <h3>시각</h3>
    <div class="chips"><button type="button" data-clock="live" aria-pressed="${e.clock === "live"}">실시간</button><span class="val" id="skyclock">${esc(e.clockText)}</span></div>
    <input type="range" id="skyhour" min="0" max="23.75" step="0.25" value="${(Math.round(e.hour * 4) / 4).toFixed(2)}" aria-label="시각">
    <p class="note" id="skysun">해: ${e.sun.el > 0 ? `${compass8(e.sun.az)}쪽 하늘, 높이 ${Math.round(e.sun.el)}°` : `지평선 아래 ${Math.round(-e.sun.el)}°`}</p>
    <h3>날씨</h3>
    <div class="chips">${chips(WEATHERS, w.mode, "weather")}</div>
    <p class="note" id="skyw">${wNote}</p>
    <h3>계절</h3>
    <div class="chips">${chips(SEASONS, e.season.mode, "season")}</div>
    <p class="note">지금 보이는 계절: ${esc(e.season.label || "")}${e.season.mode === "live" ? " (오늘 날짜 기준)" : ""}</p>
    <p class="note">실시간으로 두면 지금 시각의 해 위치, 충주의 현재 날씨, 오늘 날짜의 계절을 따라갑니다. 날씨는 Open-Meteo 공개 예보에서 10분마다 받아 옵니다.</p>
  </div>`;
}
function skyPage() {
  openDrop("sky", skyHTML(), () => {
    const r = $("#skyhour", drop);
    if (r) r.addEventListener("input", () => S.setClock(+r.value));
  });
}
function onSkyClick(e) {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.clock) S.setClock("live");
  else if (b.dataset.weather) S.setWeather(b.dataset.weather);
  else if (b.dataset.season) S.setSeason(b.dataset.season);
}
function refreshSky(env) {            // 패널이 열려 있으면 값만 갱신(슬라이더를 끄는 중에는 다시 그리지 않음)
  renderStatus();
  if (openPage !== "sky") return;
  const r = $("#skyhour", drop);
  if (r && document.activeElement === r) {
    const c = $("#skyclock", drop), sn = $("#skysun", drop);
    if (c) c.textContent = env.clockText;
    if (sn) sn.textContent = `해: ${env.sun.el > 0 ? `${compass8(env.sun.az)}쪽 하늘, 높이 ${Math.round(env.sun.el)}°` : `지평선 아래 ${Math.round(-env.sun.el)}°`}`;
    $('[data-clock="live"]', drop)?.setAttribute("aria-pressed", String(env.clock === "live"));
    return;
  }
  const top = drop.scrollTop;
  drop.innerHTML = skyHTML(); drop.scrollTop = top;
  const r2 = $("#skyhour", drop);
  if (r2) r2.addEventListener("input", () => S.setClock(+r2.value));
}
S.on("env", refreshSky);

// TV: 복도 모니터에 띄워 두는 전광판 화면 (small/tv.js, 주소에 ?tv=...)
function tvPage() {
  const campus = (S.places || []).filter((b) => b.campus).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  openDrop("tv", `<p>시계와 날씨, 지금 비추는 건물을 크게 보여 주는 화면입니다. 복도 모니터나 남는 태블릿에 띄워 두면 지도가 캠퍼스를 천천히 돕니다.</p>
    <h3>보여 줄 곳</h3>
    <ul class="list"><li><button type="button" data-tv="tour">캠퍼스 한 바퀴<small>이름 있는 건물을 차례로 돌아봅니다</small></button></li></ul>
    <h3>한 건물만</h3>
    <ul class="list inline">${campus.map((b) => `<li><button type="button" data-tv="${esc(b.id)}">${esc(b.name)}</button></li>`).join("")}</ul>
    <p class="note">메뉴와 버튼이 사라지고, 가만히 두면 커서도 숨습니다. Esc 를 누르면 돌아옵니다.</p>`);
}

// 알림 말풍선: 누른 버튼 아래에서 내려온다
let toastEl = null, toastT = 0;
function toast(text, from) {
  if (!toastEl) { toastEl = el("div", { class: "toast gone", role: "status" }); document.body.appendChild(toastEl); }
  toastEl.innerHTML = ICON.check; toastEl.append(text);
  const b = from && from.getBoundingClientRect();
  if (b && b.width) {
    const w = toastEl.offsetWidth, cx = b.left + b.width / 2, x = Math.max(12 + w / 2, Math.min(innerWidth - 12 - w / 2, cx));
    toastEl.style.left = x + "px"; toastEl.style.top = Math.round(b.bottom + 22) + "px"; toastEl.style.setProperty("--ox", Math.round(cx - (x - w / 2)) + "px");
  } else { toastEl.style.left = ""; toastEl.style.top = ""; toastEl.style.removeProperty("--ox"); }
  requestAnimationFrame(() => toastEl.classList.remove("gone"));
  clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.add("gone"), 2200);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const t = el("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand("copy"); } catch {}
  t.remove(); return ok;
}
// 공유: 지금 보는 자리(위도, 경도, 화면 가로 미터, 방위, 기울기)와 직접 정한 하늘 상태를 주소에 담는다
function viewLink(extra) {
  const v = S.viewAt?.(); if (!v) return location.href;
  const q = new URLSearchParams(location.search);
  for (const k of ["at", "h", "w", "s", "tv", "nointro"]) q.delete(k);
  q.set("at", `${v.lat.toFixed(5)},${v.lon.toFixed(5)},${Math.round(v.across)}m,${Math.round(v.bearing)},${Math.round(v.tilt)}`);
  const e = S.env;
  if (e) { if (e.clock !== "live") q.set("h", (Math.round(e.hour * 4) / 4).toString()); if (e.weather.mode !== "live") q.set("w", e.weather.mode); if (e.season.mode !== "live") q.set("s", e.season.mode); }
  if (extra) extra(q);
  return location.origin + location.pathname + "?" + q.toString().replace(/%2C/g, ",");
}
async function shareView() {
  const url = viewLink(), btn = tool("share");
  try { history.replaceState(null, "", url); } catch {}
  toast((await copyText(url)) ? "지금 보는 화면의 링크를 복사했습니다." : "링크를 주소창에 넣어 두었습니다.", btn);
}

// 소개
function aboutPage() {
  openDrop("about", `<div class="about">
    <h3>이 지도는</h3>
    <p>한국교통대학교 충주캠퍼스와 그 둘레 1.6 km 사방을 작은 모형처럼 다시 지은 3D 지도입니다. 끌고, 돌리고, 확대하며 건물을 눌러 보세요.</p>
    <h3>만든 방법</h3>
    <ul class="facts">
      <li><b>땅</b>국토지리정보원 항공사진 18장(2026년 5월 15일 촬영)으로 높이 모형과 정사영상을 만들고, 그 정사영상을 240 m 조각으로 나눠 이미지 모델이 일러스트로 다시 그렸습니다. 건물과 도로의 자리는 사진과 같지만, 나무 한 그루 한 그루의 모양이나 차의 색 같은 세부는 그림이 새로 정한 것입니다.</li>
      <li><b>지형</b>땅의 높낮이는 같은 항공사진을 사진측량해 얻은 높이에서 가져왔습니다. 도로·주차장·운동장·논밭·제방처럼 땅이 보이는 곳(전체의 약 30%)은 측정한 높이 그대로이고, 숲과 건물 아래처럼 땅이 보이지 않는 곳은 수치지도 등고선의 모양에 주변 땅의 높이를 이어 붙인 추정입니다.</li>
      <li><b>건물</b>수치지도(1:5,000)의 건물 외곽선 1,119동을 건축물대장의 높이·층수와 항공사진에서 잰 높이로 올려, 반듯한 블록으로 모델링했습니다.</li>
      <li><b>벽면</b>항공사진에서 각 벽이 비스듬히 찍힌 부분을 펴서, 창이 보이는 자리에만 창을 반듯하게 다시 그렸습니다. 사진에서 창이 확인되지 않은 벽은 창 없이 벽 색만 칠했습니다. 캠퍼스 주요 건물은 웹에서 찾은 사진으로 벽 재질과 색, 창 형태를 확인해 반영했습니다. 사진이 흐린 면은 같은 건물의 다른 면을 따라 그린 추정입니다.</li>
      <li><b>하늘</b>해의 방향과 높이는 지금 시각과 캠퍼스 위치로 계산하고, 날씨는 충주의 현재 값을 받아 비·눈·구름을 보여 줍니다. 계절은 오늘 날짜에 맞춰 나무와 풀의 색을 바꿉니다. 다만 땅 그림에 그려진 그림자는 5월 오전 촬영 때의 것이라 시각을 바꿔도 움직이지 않습니다.</li>
      <li><b>그려 넣은 것</b>나무는 높이 모형에서 찾은 자리에 세운 모형이고, 달리는 자동차와 밤의 불빛은 분위기를 위해 넣은 가상의 것입니다.</li>
    </ul>
    <h3>예전 뷰어</h3>
    <p>원본 자료를 겹쳐 보는 예전 화면은 <a href="./classic.html">여기</a>에 있습니다.</p>
    <p class="note">조작은 구글 어스와 같습니다: 끌어서 이동 · 휠로 확대 · Shift+끌기로 돌리고 기울이기 · 오른쪽 끌기로 확대·축소 · ? 를 누르면 단축키 목록</p>
  </div>`);
}

const acts = {
  search: searchPage, places: placesPage, layers: layersPage, sky: skyPage, tv: tvPage, share: shareView, about: aboutPage,
  theme: toggleTheme,
  in: () => S.zoomBy(1.6), out: () => S.zoomBy(1 / 1.6),
  rotl: () => S.rotateBy(-30), rotr: () => S.rotateBy(30),
  north: () => S.setBearing(0),
  dim: () => S.toggle2D?.(),
  full: () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen?.())?.catch?.(() => {}); },
};
document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest(".tools [data-act], .sq [data-act]"); if (b) acts[b.dataset.act]?.(); });
if (!(document.fullscreenEnabled)) $('[data-act="full"]', sq).hidden = true;

// ---------------------------------------------------------------- 선택 카드
const ROOF = { flat: "평지붕", gable: "박공지붕", hip: "모임지붕", hipped: "모임지붕", shed: "외쪽지붕", mansard: "맨사드 지붕", gambrel: "꺾인 박공지붕", dome: "돔", pyramid: "피라미드형 지붕", pyramidal: "피라미드형 지붕", round: "둥근 지붕", skillion: "외쪽지붕" };
function showCard(b) {
  closeDrop();
  const title = b.name || `건물 #${b.id}`;
  const lead = [b.floors ? `${b.floors}층` : "", b.height ? `높이 약 ${fmt(Math.round(b.height))} m` : "", b.year ? `${b.year}년 준공` : ""].filter(Boolean).join(" · ");
  const ci = b.name && CI[b.name];
  const dept = ci && ci.floors.length ? `<div class="kicker sec">학과·시설</div>
    <dl class="floors">${ci.floors.map((f) => `<dt>${esc(f.floor)}</dt><dd>${f.items.map(esc).join(", ")}</dd>`).join("")}</dl>` : "";
  const rows = [
    ["지붕", b.roofType ? ROOF[String(b.roofType).toLowerCase()] || b.roofType : ""],
    ["용도", b.use || ""],
    ["바닥 면적", b.area ? `${fmt(Math.round(b.area))} m²` : ""],
    ["높이 출처", b.heightSource || ""],
    ["벽면", b.facade || ""],
  ].filter(([, v]) => v);
  card.innerHTML = `<button type="button" class="x" aria-label="닫기">×</button>
    <div class="kicker">선택한 건물${ci ? ` · ${esc(ci.code)}` : ""}</div>
    <h2>${esc(title)}</h2>
    ${ci && ci.site_name.replace(/\s/g, "") !== title.replace(/\s/g, "") ? `<p class="aka">학교 안내 이름: ${esc(ci.site_name)}</p>` : ""}
    ${lead ? `<p class="lead">${esc(lead)}</p>` : ""}
    ${dept}
    ${rows.length ? `${dept ? `<div class="kicker sec">건물</div>` : ""}<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
    <p class="meta">${b.campus ? "캠퍼스 건물" : "주변 건물"}${b.name ? "" : " · 이름 정보 없음"}${ci ? ` · 학과·시설 출처 <a href="${esc(ci.url)}" target="_blank" rel="noopener">한국교통대학교 캠퍼스지도</a>${ci.guess ? "(이름이 달라 지도 위치로 맞춤)" : ""}` : ""}</p>`;
  card.hidden = false;
  $(".x", card).onclick = () => S.select(null);
}
function hideCard(tellScene = true) {
  if (card.hidden) return;
  card.hidden = true; card.innerHTML = "";
  if (tellScene && selected) S.select(null);
}
S.on("select", (e) => {
  selected = e && e.building || null;
  for (const L of tags) L.el.classList.toggle("sel", !!selected && L.p.id === selected.id);
  if (selected) showCard(selected); else hideCard(false);
});

// ---------------------------------------------------------------- 호버 툴팁
S.on("hover", (e) => {
  const b = e && e.building;
  if (!b) { tip.hidden = true; return; }
  tip.innerHTML = `${esc(b.name || `건물 #${b.id}`)}${b.floors ? `<br><span>${b.floors}층${b.campus ? " · 캠퍼스" : ""}</span>` : ""}`;
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  const x = Math.min(innerWidth - w - 8, e.x + 14), y = Math.min(innerHeight - h - 8, e.y + 16);
  tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
});

// ---------------------------------------------------------------- 상태 줄: 지금 캠퍼스가 어떤지 문장으로
const DOW = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];
const WDIR = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];
const dayPart = (h) => (h < 5 ? "새벽" : h < 9 ? "아침" : h < 12 ? "오전" : h < 17 ? "오후" : h < 21 ? "저녁" : "밤");
const deg = (t) => `${Math.round(t)}°`.replace("-", "−");
function weatherWords(w) {
  if (w.mode !== "live") return `${w.label}, 지정한 날씨`;
  if (!w.ok) return "날씨를 받아 오지 못했습니다";
  const dir = WDIR[Math.round((w.windDir || 0) / 45) % 8];
  const wind = w.wind < 1 ? "바람 잔잔" : w.wind < 4 ? `약한 ${dir}풍` : w.wind < 8 ? `${dir}풍` : `센 ${dir}풍`;
  return `${w.temp != null ? deg(w.temp) + " " : ""}${w.label}, ${wind}`;
}
let lastNow = "";
function renderStatus() {
  const e = S.env, g = (txt, cls = "") => (txt ? `<span class="g ${cls}">${txt}</span>` : "");
  let when = TIME[S.time]?.name || "", html = "";
  if (e) {
    const d = seoulClock(e.date), h = d.getUTCHours(), clock = `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
    when = e.clock === "live" ? `${DOW[d.getUTCDay()]} ${dayPart(h)}, ${clock}` : `${dayPart(h)} ${clock}, 지정한 시각`;
    html += g(esc(weatherWords(e.weather))) + g(esc((e.season.label || "") + (e.season.mode === "live" ? "" : ", 지정한 계절")), "soft");
  }
  if (!stats) html += g("캠퍼스를 불러오는 중…", "loading");
  else {
    const carsOn = (S.layers || []).find((l) => l.key === "cars")?.on !== false;
    if (carsOn && stats.cars) html += g(`<span class="live-n">${fmt(stats.cars)}</span>대의 자동차`);
    html += g(`건물 ${fmt(stats.buildings ?? 0)}동, 나무 ${fmt(stats.trees ?? 0)}그루`, "soft");
  }
  if ($("#when").textContent !== when) $("#when").textContent = when;
  if (html !== lastNow) $("#now").innerHTML = lastNow = html;
}
const renderCounts = renderStatus;
renderStatus();
function hideHintLater() {
  const h = $("#hint");
  setTimeout(() => { h.classList.add("gone"); setTimeout(() => (h.hidden = true), 900); }, 9000);
}

// ---------------------------------------------------------------- 나침반
const needle = $(".needle", sq);
function setCompass(bearing) {
  // 화면 위쪽이 카메라가 보는 방위이므로, 북쪽은 화면에서 -bearing 만큼 돌아간 쪽
  needle.style.transform = `rotate(${(-bearing).toFixed(1)}deg)`;
}

// ---------------------------------------------------------------- 미니맵
const mcv = $("canvas", mini), mctx = mcv.getContext("2d"), MW = 196, MH = 196, EXT = 800;
mctx.scale(2, 2);
let mImg = null;
{ const im = new Image(); im.onload = () => { mImg = im; drawMini(); }; im.onerror = () => { mImg = null; drawMini(); }; im.src = "./small/minimap.jpg"; }
const mx = (e) => ((e + EXT) / (2 * EXT)) * MW, my = (n) => ((EXT - n) / (2 * EXT)) * MH;
let miniQueued = 0;
function drawMini() {
  if (miniQueued || narrow.matches) return;
  miniQueued = requestAnimationFrame(() => {
    miniQueued = 0;
    const dark = document.body.dataset.ui === "dark";
    mctx.clearRect(0, 0, MW, MH);
    mctx.fillStyle = dark ? "#2b3036" : "#d9d2bf"; mctx.fillRect(0, 0, MW, MH);
    if (mImg) { mctx.globalAlpha = dark ? 0.7 : 1; mctx.drawImage(mImg, 0, 0, MW, MH); mctx.globalAlpha = 1; }
    else { // 그림이 없을 때: 옅은 격자 (200 m)
      mctx.strokeStyle = dark ? "rgba(255,255,255,.07)" : "rgba(60,50,30,.09)"; mctx.lineWidth = 1;
      for (let v = -EXT + 200; v < EXT; v += 200) { mctx.beginPath(); mctx.moveTo(mx(v), 0); mctx.lineTo(mx(v), MH); mctx.moveTo(0, my(v)); mctx.lineTo(MW, my(v)); mctx.stroke(); }
    }
    if (!mImg && S.places) {   // 그림이 없으면 이름 있는 건물을 점으로라도
      for (const p of S.places) { mctx.fillStyle = p.campus ? (dark ? "#f07a69" : "#e85d49") : (dark ? "rgba(255,255,255,.35)" : "rgba(60,50,30,.35)"); mctx.fillRect(mx(p.e) - 1.5, my(p.n) - 1.5, 3, 3); }
    }
    const q = cam && cam.quad;
    if (q && q.length === 4 && q.every((p) => p && isFinite(p[0]) && isFinite(p[1]))) {
      mctx.beginPath(); q.forEach(([e, n], i) => (i ? mctx.lineTo(mx(e), my(n)) : mctx.moveTo(mx(e), my(n)))); mctx.closePath();
      mctx.fillStyle = "rgba(255,255,255,.18)"; mctx.fill();
      mctx.lineJoin = "round";
      mctx.strokeStyle = "rgba(20,30,36,.7)"; mctx.lineWidth = 3.2; mctx.stroke();
      mctx.strokeStyle = "#fff"; mctx.lineWidth = 2; mctx.stroke();
    }
    if (cam && cam.center) { mctx.fillStyle = dark ? "#f07a69" : "#e85d49"; mctx.beginPath(); mctx.arc(mx(cam.center.e), my(cam.center.n), 2.5, 0, Math.PI * 2); mctx.fill(); }
  });
}
narrow.addEventListener?.("change", drawMini);
{
  let down = false;
  const go = (ev, secs) => {
    const r = mcv.getBoundingClientRect();
    const e = ((ev.clientX - r.left) / r.width) * 2 * EXT - EXT, n = EXT - ((ev.clientY - r.top) / r.height) * 2 * EXT;
    S.flyTo({ e: Math.max(-EXT, Math.min(EXT, e)), n: Math.max(-EXT, Math.min(EXT, n)) }, secs);
  };
  mcv.addEventListener("pointerdown", (e) => { down = true; mcv.setPointerCapture(e.pointerId); go(e, 0.6); });
  mcv.addEventListener("pointermove", (e) => { if (down) go(e, 0); });
  mcv.addEventListener("pointerup", () => { down = false; });
  mcv.addEventListener("pointercancel", () => { down = false; });
}

// ---------------------------------------------------------------- 이름표
let tags = [];
function buildTags() {
  labels.innerHTML = ""; tags = [];
  for (const p of S.places || []) {
    const t = el("button", { type: "button", class: "tag off" + (p.campus ? "" : " near"), tabindex: "-1" });
    t.textContent = p.name;
    t.addEventListener("click", (e) => { e.stopPropagation(); if (t.dataset.dragged) return; S.select(p.id, { fly: true }); });
    labels.appendChild(t);
    // 우선순위: 캠퍼스 > 주변, 그다음 큰(높은·층 많은) 건물
    tags.push({ p, el: t, w: 0, h: 0, pri: (p.campus ? 1e6 : 0) + (p.floors || 0) * 100 + (p.top || 0), shown: false });
  }
  tags.sort((a, b) => b.pri - a.pri);
  measureTags();
}
{
  let td = null;
  labels.addEventListener("pointerdown", (e) => {
    const t = e.target.closest(".tag, .listpin"); if (!t || e.button !== 0) return;
    td = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, el: t }; (S.hold || S.stop)?.(true);
    try { t.setPointerCapture(e.pointerId); } catch {}
  });
  labels.addEventListener("pointermove", (e) => {
    if (!td || e.pointerId !== td.id) return;
    const dx = e.clientX - td.x, dy = e.clientY - td.y; td.x = e.clientX; td.y = e.clientY; td.moved += Math.abs(dx) + Math.abs(dy);
    if (td.moved > 5) S.dragBy?.(dx, dy);
  });
  const up = (e) => {
    if (!td || e.pointerId !== td.id) return;
    S.hold?.(false);
    if (td.moved > 5) { const t = td.el; S.release?.(); t.dataset.dragged = "1"; setTimeout(() => delete t.dataset.dragged, 0); }
    td = null;
  };
  labels.addEventListener("pointerup", up); labels.addEventListener("pointercancel", up);
  labels.addEventListener("wheel", (e) => S.wheel?.(e), { passive: false });
}
function measureTags() { for (const L of tags) { L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; } }
document.fonts?.ready?.then(() => { measureTags(); });
const STEM = 8, PAD = 4;
let chromeAt = -1e9, chromeR = [];
function chromeRects() {          // 메뉴 막대·상태 줄·미니맵이 차지한 자리(0.4 초마다 다시 잼; 숨겨져 있으면 뺌)
  const now = performance.now();
  if (now - chromeAt > 400) { chromeAt = now; chromeR = [bar, status, mini].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => [r.left, r.top, r.right, r.bottom]); }
  return chromeR;
}
function layoutTags() {
  if (!tags.length || !labelsOn.v) return;
  const mpp = cam ? cam.mpp : Infinity, W = innerWidth, H = innerHeight, placed = [];
  for (const e of labels.querySelectorAll(".listpin")) { const r = e.getBoundingClientRect(); placed.push([r.left - PAD, r.top - PAD, r.right + PAD, r.bottom + STEM]); }   // 내 목록의 핀이 먼저
  for (const r of chromeRects()) placed.push(r);
  for (const L of tags) {
    let show = mpp <= (L.p.campus ? 1.2 : 0.35);
    let x = 0, y = 0;
    if (show) {
      const s = S.project(L.p.e, L.p.n, (L.p.top ?? 0) + 4);
      show = !!(s && s.visible);
      if (show) {
        x = s.x - L.w / 2; y = s.y - L.h - STEM;
        if (x + L.w < 0 || x > W || y + L.h < 0 || y > H) show = false;
      }
      if (show) {   // 먼저 놓인(우선순위 높은) 이름표와 겹치면 숨김
        const r = [x - PAD, y - PAD, x + L.w + PAD, y + L.h + STEM];
        for (const q of placed) if (r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]) { show = false; break; }
        if (show) placed.push(r);
      }
    }
    if (show) L.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    if (show !== L.shown) { L.el.classList.toggle("off", !show); L.shown = show; }
  }
}

// ---------------------------------------------------------------- 장면 이벤트
applyTheme();
S.on("time", () => { applyTheme(); renderStatus(); });
const dimBtn = $('[data-act="dim"]', sq);
S.on("camera", (c) => {
  cam = c; setCompass(c.bearing || 0); drawMini();
  const t = c.tilt > 80 ? "3D" : "2D";
  if (dimBtn.textContent !== t) { dimBtn.textContent = t; dimBtn.title = t + " 로 보기 (o)"; dimBtn.setAttribute("aria-label", dimBtn.title); }
});
S.on("frame", layoutTags);
S.on("progress", (p) => {
  if (ready) return;
  loadFill.style.width = Math.round(Math.max(0, Math.min(1, p.ratio || 0)) * 100) + "%";
  if (p.text) loadMsg.textContent = p.text;
});
function onReady(e) {
  if (ready) return;
  ready = true;
  stats = (e && e.stats) || S.stats || null;
  renderCounts();
  buildTags();
  drawMini();
  loadFill.style.width = "100%";
  setTimeout(() => loader.classList.add("gone"), 250);
  setTimeout(() => loader.remove(), 1400);
  hideHintLater();
  if (openPage === "places") { closeDrop(); placesPage(); }
  if (openPage === "layers") { closeDrop(); layersPage(); }
}
S.on("ready", onReady);
S.on("details", () => {
  stats = S.stats; renderCounts();
  if (openPage === "layers") { closeDrop(); layersPage(); }
});
if (S.ready === true || S.isReady === true) onReady({ stats: S.stats });
if (cam) { setCompass(cam.bearing || 0); drawMini(); }
addEventListener("resize", () => { drawMini(); });

// ---------------------------------------------------------------- 키보드: 구글 어스와 같은 단축키
//  화살표 이동 · Shift+←→ 회전 · Shift+↑↓ 기울이기 · PageUp/PageDown 확대·축소(누르고 있으면 계속) · +/- 한 단계
//  n 북쪽 위로 · u 위에서 내려다보기 · r 시점 초기화 · o 2D/3D · Space 멈춤 · / 검색 · ? 단축키 목록 · Esc 닫기
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.key === "Escape") {
    if (typing) e.target.blur();
    if (openPage) closeDrop(); else if (!card.hidden) S.select(null);
    return;
  }
  if (typing) return;
  if (S.navKey?.(e.key, true, e.shiftKey)) { e.preventDefault(); return; }
  if (e.key === "Shift") { S.navKey?.("Shift", true, true); return; }
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === "/") { e.preventDefault(); if (openPage !== "search") searchPage(); else $("#q", drop)?.focus(); }
  else if (k === "?") { e.preventDefault(); keysPage(); }
  else if (k === "+" || k === "=") { e.preventDefault(); S.zoomBy(1.6); }
  else if (k === "-" || k === "_") { e.preventDefault(); S.zoomBy(1 / 1.6); }
  else if (k === "n") S.setBearing(0);
  else if (k === "u") S.setTilt(90);
  else if (k === "r") S.resetView?.();
  else if (k === "o") S.toggle2D?.();
  else if (k === " ") { e.preventDefault(); S.stopAll?.(); }
  else if (k === "Home") { e.preventDefault(); S.home?.(); }
});
addEventListener("keyup", (e) => { S.navKey?.(e.key, false, e.shiftKey); });
function keysPage() {
  const rows = (list) => `<dl class="keys">${list.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
  openDrop("about", `<div class="about">
    <h3>마우스</h3>${rows([["끌기", "이동"], ["Shift+끌기, 가운데 버튼 끌기", "돌리기(좌우)·기울이기(상하)"], ["Ctrl+끌기", "누른 자리를 기준으로 돌리기·기울이기"], ["오른쪽 끌기", "아래로 확대, 위로 축소"], ["휠", "커서 자리로 확대·축소"], ["두 번 누르기", "그 자리로 확대"], ["오른쪽 두 번 누르기", "그 자리에서 축소"]])}
    <h3>키보드</h3>${rows([["화살표", "이동"], ["Shift+← →", "돌리기"], ["Shift+↑ ↓", "기울이기"], ["PageUp / PageDown", "확대·축소"], ["n", "북쪽을 위로"], ["u", "위에서 내려다보기"], ["r", "시점 초기화"], ["o", "2D / 3D"], ["Space", "움직임 멈추기"], ["/", "검색"]])}
    <h3>터치</h3>${rows([["한 손가락", "이동"], ["두 손가락 벌리기", "확대·축소"], ["두 손가락 비틀기", "돌리기"], ["두 손가락 함께 위아래", "기울이기"], ["두 번 누르기", "확대"], ["두 번 누르고 밀기", "확대·축소"]])}
    <p class="note">구글 어스와 같은 조작입니다.</p></div>`);
}
// 장면 빈 곳을 누르면 열린 패널을 닫는다 (선택 카드는 scene.js 의 select 가 정한다)
$("#map").addEventListener("pointerdown", () => { if (openPage) closeDrop(); });

// 손가락 화면에서 이름표 누르기: 지도가 받은 누름 자리에 이름표가 있으면 그 건물을 고른다
S.on("click", (ev) => {
  if (ev.handled || window.SmallLists?.editing || !matchMedia("(pointer: coarse)").matches) return;
  for (const L of tags) {
    if (!L.shown) continue;
    const r = L.el.getBoundingClientRect();
    if (ev.x >= r.left - 4 && ev.x <= r.right + 4 && ev.y >= r.top - 4 && ev.y <= r.bottom + 8) { ev.handled = true; S.select(L.p.id, { fly: true }); return; }
  }
});
window.SmallUI = { open: (n) => acts[n]?.(), openDrop, closeDrop, hideCard, layoutTags, toast, copyText, viewLink, esc, el, store, labels, isOpen: () => openPage };
