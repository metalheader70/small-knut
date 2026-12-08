import { seoulClock } from './env.js';
// 지도의 소리. 오른쪽 위 스피커 버튼을 켜기 전에는 아무 소리도 내지 않고 오디오 장치도 열지 않는다(켠 것은 기억해 둔다).
// 들리는 것: 바람(풍속에 따라), 비 오는 날의 빗소리, 맑은 낮의 새소리, 여름·가을 밤의 풀벌레, 실시간 시계의 정각 종소리.
// 모두 Web Audio 로 그 자리에서 만든 소리이고 음원 파일은 없다. 날씨·시각·계절은 장면(Small.env)을 따른다.
const S = window.Small, UI = window.SmallUI;
const btn = document.querySelector('.sq [data-act="sound"]');
if (S && UI && btn) {
  let on = UI.store.get("kt-sound") === "1", ac = null, master = null, air = null, airLP = null, rain = null, rumble = null, timer = 0, lastHour = -1;
  const rnd = (a, b) => a + Math.random() * (b - a);
  function paint() {
    btn.setAttribute("aria-pressed", String(on));
    const t = on ? "소리 켜짐" : "소리 꺼짐"; btn.setAttribute("aria-label", t); btn.title = t;
  }
  function noiseSource() {
    const len = ac.sampleRate * 3, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true; src.start();
    return src;
  }
  const gain = (v, to) => { const g = ac.createGain(); g.gain.value = v; g.connect(to); return g; };
  const filter = (type, f, q, to) => { const n = ac.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };
  function start() {
    if (ac) { ac.resume(); if (!timer) timer = setInterval(tick, 700); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ac = new AC();
    master = gain(0, ac.destination);
    master.gain.linearRampToValueAtTime(0.9, ac.currentTime + 1.5);
    const noise = noiseSource();
    air = gain(0, master); airLP = filter("lowpass", 380, 0.4, air); noise.connect(airLP);          // 바람: 낮게 깔린 소리
    const lfo = ac.createOscillator(), lfoG = ac.createGain(); lfo.frequency.value = 0.07; lfoG.gain.value = 120; lfo.connect(lfoG); lfoG.connect(airLP.frequency); lfo.start();   // 돌풍처럼 천천히 오르내림
    rain = gain(0, master); noise.connect(filter("highpass", 2200, 0.5, filter("lowpass", 9000, 0.5, rain)));   // 빗소리: 잘게 부서지는 높은 소리
    rumble = gain(0, master); noise.connect(filter("bandpass", 520, 0.6, rumble));                               // 땅과 지붕에 떨어지는 소리
    timer = setInterval(tick, 700);
    tick();
  }
  function stop() { if (ac) ac.suspend(); }
  // 새 한 마리의 지저귐: 짧게 휘어 오르는 음을 두세 번
  function chirp() {
    const t0 = ac.currentTime + 0.02, f0 = rnd(2600, 4600), n = 2 + Math.floor(Math.random() * 3), pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    const out = gain(rnd(0.018, 0.05), master); if (pan) { pan.pan.value = rnd(-0.8, 0.8); out.disconnect(); out.connect(pan); pan.connect(master); }
    for (let i = 0; i < n; i++) {
      const o = ac.createOscillator(), g = ac.createGain(), t = t0 + i * rnd(0.11, 0.17);
      o.type = "sine"; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * rnd(1.15, 1.5), t + 0.05); o.frequency.exponentialRampToValueAtTime(f0 * 0.92, t + 0.1);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.12);
    }
  }
  // 풀벌레: 높은 음이 잘게 떨리며 이어짐
  function cricket() {
    const t = ac.currentTime + 0.02, o = ac.createOscillator(), g = ac.createGain(), am = ac.createOscillator(), amG = ac.createGain(), dur = rnd(0.5, 1.1);
    o.frequency.value = rnd(4000, 4700); am.frequency.value = rnd(24, 32); am.type = "square"; amG.gain.value = 0.5;
    g.gain.value = 0.5; am.connect(amG); amG.connect(g.gain);
    const env = gain(0, master); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(rnd(0.006, 0.014), t + 0.08); env.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); g.connect(env); o.start(t); am.start(t); o.stop(t + dur + 0.05); am.stop(t + dur + 0.05);
  }
  // 정각 종: 맑은 두 음
  function bell() {
    [[659.25, 0], [523.25, 0.7]].forEach(([f, dt]) => {
      const t = ac.currentTime + 0.05 + dt, g = gain(0, master);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + 3.2);
      for (const [m, a] of [[1, 1], [2.76, 0.35], [5.4, 0.12]]) { const o = ac.createOscillator(), og = ac.createGain(); o.frequency.value = f * m; og.gain.value = a; o.connect(og); og.connect(g); o.start(t); o.stop(t + 3.3); }
    });
  }
  function tick() {
    if (!ac || !on || ac.state !== "running") return;
    const e = S.env; if (!e) return;
    const w = e.weather, t = ac.currentTime, raining = w.kind === "rain", snowing = w.kind === "snow";
    const wind = Math.min(w.wind || 0, 12);
    air.gain.setTargetAtTime((0.02 + wind * 0.011) * (snowing ? 0.6 : 1), t, 1.5);
    rain.gain.setTargetAtTime(raining ? 0.035 + 0.075 * (w.intensity || 0.5) : 0, t, 1.2);
    rumble.gain.setTargetAtTime(raining ? 0.03 + 0.06 * (w.intensity || 0.5) : 0, t, 1.2);
    const day = e.sun.el > 2, season = e.season.key, quiet = raining || snowing || w.kind === "fog";
    if (day && !quiet && Math.random() < (season === "winter" ? 0.03 : season === "spring" ? 0.3 : 0.2)) chirp();
    if (e.sun.el < -4 && !quiet && (season === "summer" || season === "autumn") && (w.temp == null || w.temp > 8) && Math.random() < 0.4) cricket();
    if (e.clock === "live") { const d = seoulClock(Date.now()), h = d.getUTCHours(); if (d.getUTCMinutes() === 0 && h !== lastHour) { lastHour = h; bell(); } }
  }
  btn.addEventListener("click", () => { on = !on; UI.store.set("kt-sound", on ? "1" : null); paint(); if (on) start(); else stop(); });
  // 켜 둔 채로 다시 열었으면: 브라우저는 첫 누름 뒤에야 소리를 허락하므로 그때 시작한다
  if (on) {
    const EV = ["pointerup", "click", "keydown", "touchend"];
    const first = (ev) => {
      if (ev.target.closest && ev.target.closest('[data-act="sound"]')) return;
      if (on) start();
      if (!on || (ac && ac.state === "running")) for (const n of EV) removeEventListener(n, first, true);   // 실제로 소리가 열릴 때까지 다음 동작에서 다시 시도
      else if (ac) ac.resume().then(() => { if (ac.state === "running") for (const n of EV) removeEventListener(n, first, true); }).catch(() => {});
    };
    for (const n of EV) addEventListener(n, first, true);
  }
  document.addEventListener("visibilitychange", () => { if (!ac) return; if (document.hidden) ac.suspend(); else if (on) ac.resume(); });
  paint();
}
