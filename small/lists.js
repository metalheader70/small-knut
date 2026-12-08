// 내 장소 목록: 전부 링크 안에 담긴다(계정도 없고 어디에도 저장하지 않는다).
//   만들기: 장소 > 내 장소 목록 만들기, 그다음 지도를 눌러 핀을 꽂는다(건물을 누르면 건물 이름이 붙는다).
//   링크:   ?list=목록+이름&p=위도,경도,장소+이름&p=...   (둘째 쉼표 뒤가 모두 이름이라 이름에 쉼표가 들어가도 된다)
//   받은 링크를 열면 핀이 모두 보이게 화면을 맞추고, 왼쪽에 번호가 붙은 목록을 보여 준다.
const S = window.Small, UI = window.SmallUI;
if (S && UI && !new URLSearchParams(location.search).has("tv")) {
  const { esc, el } = UI;
  const L = { name: "", pins: [], editing: false };
  let panel = null, pinEls = [];
  const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f~]/g, " ").trim().slice(0, n);
  const inMap = (e, n) => Math.abs(e) <= 800 && Math.abs(n) <= 800;

  function drawPins() {
    for (const p of pinEls) p.remove();
    pinEls = L.pins.map((pin, i) => {
      const t = el("button", { type: "button", class: "listpin", tabindex: "-1" }, `<span class="num">${i + 1}</span><span class="nm">${esc(pin.name)}</span>`);
      t.addEventListener("click", (ev) => { ev.stopPropagation(); if (t.dataset.dragged) return; S.flyTo({ e: pin.e, n: pin.n, mpp: Math.min(S.camera?.mpp ?? 0.3, 0.3) }, 1.1); });
      UI.labels.appendChild(t); return t;
    });
    place();
  }
  function place() {
    L.pins.forEach((pin, i) => {
      const t = pinEls[i]; if (!t) return;
      const s = S.project(pin.e, pin.n, pin.h + 1.5);
      t.style.transform = `translate(${Math.round(s.x - 14)}px, ${Math.round(s.y - t.offsetHeight - 11)}px)`;
      t.style.visibility = s.visible ? "" : "hidden";
    });
  }
  S.on("frame", () => { if (pinEls.length) place(); });

  function render() {
    if (!panel) { panel = el("div", { class: "listpanel", id: "listpanel" }); document.body.appendChild(panel); panel.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true }); wire(); }
    const rows = L.pins.map((p, i) => L.editing
      ? `<li><span class="num">${i + 1}</span><input type="text" data-i="${i}" value="${esc(p.name)}" maxlength="60" aria-label="${i + 1}번 장소 이름"><button type="button" class="rm" data-rm="${i}" aria-label="${i + 1}번 빼기">×</button></li>`
      : `<li><span class="num">${i + 1}</span><button type="button" class="go" data-go="${i}">${esc(p.name)}</button><span></span></li>`).join("");
    panel.innerHTML = `<button type="button" class="x" aria-label="닫기">×</button>
      <div class="kicker">${L.editing ? "내 장소 목록 만들기" : "장소 목록"}</div>
      ${L.editing ? `<input type="text" class="ttl" value="${esc(L.name)}" maxlength="80" placeholder="목록 이름" aria-label="목록 이름">` : `<h2>${esc(L.name || "이름 없는 목록")}</h2>`}
      ${rows ? `<ol>${rows}</ol>` : ""}
      ${L.editing ? `<p class="note">지도를 누르면 그 자리에 핀이 꽂힙니다. 건물을 누르면 건물 이름이 붙고, 이름은 여기서 고칠 수 있습니다.</p>` : ""}
      <div class="row">${L.pins.length ? `<button type="button" class="link" data-copy>링크 복사</button>` : ""}<button type="button" class="link" data-mode>${L.editing ? "다 됐어요" : "고치기"}</button></div>
      <p class="note">목록은 링크 안에만 담깁니다. 링크를 받은 사람은 같은 핀을 봅니다.</p>`;
    document.body.classList.toggle("listing", L.editing);
    drawPins();
  }
  function link() {
    return UI.viewLink((q) => {
      q.delete("at"); q.delete("list"); q.delete("p");
      q.set("list", L.name || "이름 없는 목록");
      for (const p of L.pins) { const ll = S.toLL(p.e, p.n); q.append("p", `${ll.lat.toFixed(5)},${ll.lon.toFixed(5)},${p.name}`); }
    });
  }
  function wire() {
    panel.addEventListener("input", (e) => {
      const t = e.target;
      if (t.classList.contains("ttl")) L.name = clean(t.value, 80);
      else if (t.dataset.i != null) { const p = L.pins[+t.dataset.i]; if (p) { p.name = clean(t.value, 60) || `장소 ${+t.dataset.i + 1}`; const nm = pinEls[+t.dataset.i]?.querySelector(".nm"); if (nm) nm.textContent = p.name; } }
    });
    panel.addEventListener("click", async (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.classList.contains("x")) return close();
      if (b.dataset.rm != null) { L.pins.splice(+b.dataset.rm, 1); return render(); }
      if (b.dataset.go != null) { const p = L.pins[+b.dataset.go]; if (p) S.flyTo({ e: p.e, n: p.n, mpp: 0.28 }, 1.2); return; }
      if (b.hasAttribute("data-mode")) { L.editing = !L.editing; return render(); }
      if (b.hasAttribute("data-copy")) { const url = link(); try { history.replaceState(null, "", url); } catch {} UI.toast((await UI.copyText(url)) ? "목록 링크를 복사했습니다." : "링크를 주소창에 넣어 두었습니다.", b); }
    });
  }
  function close() {
    L.editing = false; L.pins = []; L.name = "";
    for (const p of pinEls) p.remove(); pinEls = [];
    panel?.remove(); panel = null; document.body.classList.remove("listing");
    const q = new URLSearchParams(location.search);
    if (q.has("list") || q.has("p")) { q.delete("list"); q.delete("p"); try { history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q.toString().replace(/%2C/g, ",") : "")); } catch {} }
  }
  // 만드는 중에는 지도를 누르면 선택 대신 핀이 꽂힌다
  S.on("click", (ev) => {
    if (!L.editing) return;
    ev.handled = true;
    const p = S.pick(ev.x, ev.y);
    if (!p || !inMap(p.e, p.n)) return;
    L.pins.push({ e: p.e, n: p.n, h: p.h, name: clean(p.building?.name, 60) || `장소 ${L.pins.length + 1}` });
    render();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && L.editing && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !UI.isOpen()) { L.editing = false; render(); } }, true);

  function fromLink() {
    const q = new URLSearchParams(location.search), ps = q.getAll("p");
    if (!q.has("list") && !ps.length) return;
    L.name = clean(q.get("list"), 80);
    for (const x of ps.slice(0, 40)) {
      const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(.*))?$/s.exec(x); if (!m) continue;
      const g = S.fromLL(+m[1], +m[2]); if (!inMap(g.e, g.n)) continue;
      L.pins.push({ e: g.e, n: g.n, h: S.heightAt ? S.heightAt(g.e, g.n) : S.ground(g.e, g.n), name: clean(m[3], 60) || `장소 ${L.pins.length + 1}` });
    }
    render();
    if (q.has("at") || !L.pins.length) return;
    // 핀이 모두 보이게: 왼쪽 목록 자리(360 px)를 비우고 맞춘다
    const es = L.pins.map((p) => p.e), ns = L.pins.map((p) => p.n), side = innerWidth > 700 ? 380 : 0;
    const w = Math.max(...es) - Math.min(...es) + 160, h = (Math.max(...ns) - Math.min(...ns)) * 0.75 + 160;
    const mpp = Math.min(Math.max(w / Math.max(innerWidth - side - 80, 200), h / Math.max(innerHeight - 160, 200), 0.12), 1.8);
    return { e: (Math.max(...es) + Math.min(...es)) / 2, n: (Math.max(...ns) + Math.min(...ns)) / 2, mpp, bearing: 0, tilt: 50, side };
  }
  let introMs = 0;
  S.on("intro", (e) => { introMs = (e?.seconds || 0) * 1000; });
  const begin = () => {
    const f = fromLink(); if (!f) return;
    setTimeout(() => {
      // 왼쪽 목록이 가리는 만큼 핀을 오른쪽에 두려면 화면 가운데를 그만큼 서쪽으로(방위 0 이므로 화면 오른쪽 = 동쪽)
      S.flyTo({ e: f.e - (f.side / 2) * f.mpp, n: f.n, mpp: f.mpp, bearing: f.bearing, tilt: f.tilt }, 1.6);
    }, introMs + 150);
  };
  if (S.ready === true) begin(); else S.on("ready", () => setTimeout(begin, 0));

  window.SmallLists = {
    start() { UI.closeDrop(); S.select(null); if (!panel) { L.name = ""; L.pins = []; } L.editing = true; render(); panel.querySelector(".ttl")?.focus(); },
    get editing() { return L.editing; },
  };
}
