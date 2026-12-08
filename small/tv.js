import { seoulClock } from './env.js';
// TV 모드 (?tv=tour 또는 ?tv=<건물 id>): 복도 모니터나 남는 태블릿에 띄워 두는 화면.
// 메뉴와 버튼이 없고, 지도가 캠퍼스 건물을 차례로 돌며(또는 한 건물 둘레를 돌며) 큰 시계와 날씨, 지금 비추는 건물을 보여 준다.
// 가만히 두면 커서가 숨고 화면이 꺼지지 않게 붙잡는다. Esc 로 돌아간다. 메뉴의 TV 에서 고른다.
const S = window.Small, UI = window.SmallUI;
const tvId = new URLSearchParams(location.search).get("tv");
if (S && UI && tvId) {
  document.body.classList.add("tv");
  const css = document.createElement("style");
  css.textContent = `
  body.tv .bar, body.tv .drop, body.tv .status, body.tv .sq, body.tv .minimap, body.tv .card, body.tv .credit, body.tv .listpanel, body.tv .tip { display: none !important; }
  body.tv.idle, body.tv.idle * { cursor: none !important; }
  #tvboard { position: fixed; right: 3vw; top: 4vh; z-index: 22; width: min(31vw, 500px); min-width: 300px; box-sizing: border-box; padding: 2.2vh 1.8vw 2vh;
    background: var(--card); color: var(--text); border: 1px solid rgba(0,0,0,.06); border-radius: 14px; box-shadow: 0 18px 44px -18px var(--shadow); font-family: var(--serif-ko); }
  #tvboard .clock { font: 500 clamp(54px, 7.4vw, 124px)/.95 var(--serif); color: var(--ink); font-variant-numeric: lining-nums tabular-nums; letter-spacing: -.01em; }
  #tvboard .clock small { font: 500 .26em/1 var(--serif-ko); color: var(--soft); margin-left: .35em; letter-spacing: 0; }
  #tvboard .date { margin-top: .8vh; font-size: clamp(17px, 1.7vw, 28px); color: var(--ink); }
  #tvboard .wx { margin-top: .5vh; font-size: clamp(15px, 1.35vw, 23px); color: var(--soft); }
  #tvboard .place { margin-top: 2.2vh; padding-top: 1.8vh; border-top: 1px solid var(--line); transition: opacity .6s; }
  #tvboard .place.swap { opacity: 0; }
  #tvboard .kicker { font: 600 clamp(10px, .8vw, 13px)/1 var(--sans); letter-spacing: .14em; color: var(--coral); }
  #tvboard h2 { margin: .9vh 0 .5vh; font: 600 clamp(24px, 2.6vw, 44px)/1.15 var(--serif-ko); color: var(--ink); }
  #tvboard .place p { margin: 0; font-size: clamp(14px, 1.25vw, 21px); color: var(--soft); }
  @media (max-width: 700px) { #tvboard { right: 10px; left: 10px; top: 10px; width: auto; } }`;
  document.head.appendChild(css);
  const board = UI.el("div", { id: "tvboard" }, `<div class="clock" id="tvclock"></div><div class="date" id="tvdate"></div><div class="wx" id="tvwx"></div>
    <div class="place" id="tvplace"><div class="kicker">지금 보는 곳</div><h2></h2><p></p></div>`);
  document.body.appendChild(board);
  const $ = (id) => document.getElementById(id), fmt = (n) => Number(n).toLocaleString("ko-KR");
  const DOW = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"], WDIR = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];

  function paintClock() {
    const e = S.env, d = e ? seoulClock(e.date) : seoulClock(Date.now()), h = d.getUTCHours();
    $("tvclock").innerHTML = `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, "0")}<small>${h < 12 ? "오전" : "오후"}</small>`;
    $("tvdate").textContent = `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${DOW[d.getUTCDay()]}`;
    if (!e) return;
    const w = e.weather, dir = WDIR[Math.round((w.windDir || 0) / 45) % 8];
    const wind = w.wind < 1 ? "바람 잔잔" : w.wind < 4 ? `약한 ${dir}풍` : w.wind < 8 ? `${dir}풍` : `센 ${dir}풍`;
    const temp = w.mode === "live" && w.ok && w.temp != null ? `${Math.round(w.temp)}° `.replace("-", "−") : "";
    $("tvwx").textContent = `${temp}${w.label}${w.mode === "live" && w.ok ? ", " + wind : ""} · ${e.season.label || ""}`;
  }
  S.on("env", paintClock); setInterval(paintClock, 5000); paintClock();

  let bearing = 24;
  function show(b, first) {
    const pl = $("tvplace");
    const fill = () => {
      pl.querySelector("h2").textContent = b.name || "한국교통대학교";
      pl.querySelector("p").textContent = [b.floors ? `${b.floors}층` : "", b.height ? `높이 약 ${fmt(Math.round(b.height))} m` : "", b.year ? `${b.year}년 준공` : "", b.use || ""].filter(Boolean).join(" · ");
      pl.classList.remove("swap");
    };
    if (first) fill(); else { pl.classList.add("swap"); setTimeout(fill, 600); }
    S.select(b.id);
    const size = Math.sqrt(b.area || 400), mpp = Math.min(Math.max((size * 3.4 + (b.height || 10) * 2.2) / Math.min(innerWidth, innerHeight), 0.1), 0.34);
    bearing += 55;
    S.orbit(0);
    S.flyTo({ e: b.e, n: b.n, mpp, bearing, tilt: 40 }, first ? 0 : 5);
    setTimeout(() => S.orbit(2.6), first ? 100 : 5100);
  }
  function begin() {
    const campus = (S.places || []).filter((p) => p.campus);
    if (!campus.length) return;
    const full = (p) => S.getBuilding(p.id) || p;
    const one = campus.find((p) => String(p.id) === tvId);
    if (one) { show(full(one), true); return; }
    // 캠퍼스 한 바퀴: 가운데를 기준으로 시계 방향 차례
    const ce = campus.reduce((s, p) => s + p.e, 0) / campus.length, cn = campus.reduce((s, p) => s + p.n, 0) / campus.length;
    const order = campus.slice().sort((a, b) => Math.atan2(a.e - ce, a.n - cn) - Math.atan2(b.e - ce, b.n - cn));
    let i = 0;
    show(full(order[0]), true);
    setInterval(() => { i = (i + 1) % order.length; bearing = (S.camera?.bearing ?? bearing); show(full(order[i]), false); }, 26000);
  }
  if (S.ready === true) begin(); else S.on("ready", begin);

  // 가만히 두면 커서를 숨기고, 화면이 꺼지지 않게 붙잡는다
  let idleT = 0;
  const wake = () => { document.body.classList.remove("idle"); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add("idle"), 3000); };
  addEventListener("pointermove", wake); wake();
  const lock = () => { try { navigator.wakeLock?.request("screen").catch(() => {}); } catch {} };
  lock(); document.addEventListener("visibilitychange", () => { if (!document.hidden) lock(); });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const q = new URLSearchParams(location.search); q.delete("tv");
    location.href = location.pathname + (q.toString() ? "?" + q : "");
  });
}
