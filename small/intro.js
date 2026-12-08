// 처음 열 때: 화면을 덮은 구름을 뚫고 캠퍼스로 내려온다.
// 구름은 지도 둘레를 덮은 구름(scene.js 의 buildEdgeFog)과 같은 색이고, 카메라는 scene.js 가 높은 곳에서 내려 보낸다.
// 누르거나, 굴리거나, 키를 누르면 바로 도착한다. 움직임을 줄이도록 설정한 기기와 ?nointro, TV 모드(?tv)에서는 하지 않는다.
const S = window.Small;
const q = new URLSearchParams(location.search);
const skip = !S || S.ready === true || q.has("nointro") || q.has("tv") || matchMedia("(prefers-reduced-motion: reduce)").matches;

if (!skip) {
  const cv = document.createElement("canvas");
  cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:45;pointer-events:none;transition:opacity .25s";
  const k = Math.min(1, 1100 / Math.max(innerWidth, innerHeight));          // 구름은 흐릿해서 낮은 해상도로 충분하다
  cv.width = Math.max(2, Math.round(innerWidth * k)); cv.height = Math.max(2, Math.round(innerHeight * k));
  const gl = cv.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
  let draw = null, setColors = () => {};
  if (gl) {
    // 깊이가 다른 구름 여섯 겹 사이로 떨어진다: 가까워진 겹일수록 크게 퍼지며 지나가고, 처음 한순간은 온통 구름이다.
    const FS = `precision highp float;
uniform vec2 uRes; uniform float uT; uniform vec3 uLit, uBody, uShade;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int k = 0; k < 5; k++) { s += a * vnoise(p); p = p * 2.03 + vec2(11.3, 7.9); a *= 0.5; } return s; }
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 col = vec3(0.0); float A = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i), z = 0.5 + fi * 0.55 - uT * 3.9;                    // 이 겹까지 남은 깊이
    if (z < 0.04) continue;
    vec2 p = uv * z * 1.9 + vec2(fi * 17.1, fi * 9.7);
    float n = fbm(p), cover = 0.47 + 0.07 * uT;
    float d = smoothstep(cover, cover + 0.2, n) * smoothstep(0.04, 0.45, z);
    float l = clamp(0.6 + (n - fbm(p + vec2(-0.12, 0.16))) * 3.4, 0.0, 1.0);  // 왼쪽 위에서 비친 빛
    col += (1.0 - A) * d * mix(uShade, uLit, l); A += (1.0 - A) * d;
  }
  float veil = 1.0 - smoothstep(0.0, 0.2, uT);
  col += (1.0 - A) * veil * uBody; A += (1.0 - A) * veil;
  gl_FragColor = vec4(col, A);
}`;
    const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return gl.getShaderParameter(o, gl.COMPILE_STATUS) ? o : null; };
    const vs = sh(gl.VERTEX_SHADER, "attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }"), fs = sh(gl.FRAGMENT_SHADER, FS);
    const pr = vs && fs && gl.createProgram();
    if (pr) { gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr); }
    if (pr && gl.getProgramParameter(pr, gl.LINK_STATUS)) {
      gl.useProgram(pr);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(pr, "a"); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      const U = (n) => gl.getUniformLocation(pr, n), uT = U("uT");
      gl.uniform2f(U("uRes"), cv.width, cv.height); gl.viewport(0, 0, cv.width, cv.height);
      setColors = (body) => {
        const mix = (c, to, t) => c.map((v, i) => v + (to[i] - v) * t);
        gl.uniform3fv(U("uBody"), body); gl.uniform3fv(U("uLit"), mix(body, [1, 1, 1], 0.45)); gl.uniform3fv(U("uShade"), mix(body, [0.35, 0.38, 0.5], 0.3));
      };
      draw = (t) => { gl.uniform1f(uT, t); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    }
  }
  if (draw) {
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const bodyNow = () => { const h = S.env && S.env.bg; return /^#[0-9a-f]{6}$/i.test(h || "") ? hex(h) : [0.925, 0.906, 0.867]; };
    setColors(bodyNow()); draw(0);
    document.body.appendChild(cv);
    let T0 = 0, done = false;
    const DUR = 2500;
    const events = ["pointerdown", "wheel", "keydown"];
    function finish(byUser) {
      if (done) return; done = true;
      for (const ev of events) removeEventListener(ev, onUser, true);
      if (byUser) S.skipIntro?.();
      cv.style.opacity = "0"; setTimeout(() => cv.remove(), 300);
    }
    const onUser = () => finish(true);
    function frame(now) {
      if (done) return;
      const p = Math.min(1, (now - T0) / DUR);
      draw(Math.pow(p, 1.12));
      if (p >= 1) return finish(false);
      requestAnimationFrame(frame);
    }
    S.on("intro", (e) => {
      if (!e || !e.seconds) return finish(false);
      const loader = document.getElementById("loader");
      if (loader) { loader.style.transition = "opacity .3s ease, visibility 0s linear .3s"; loader.classList.add("gone"); }
      setColors(bodyNow());
      for (const ev of events) addEventListener(ev, onUser, true);
      T0 = performance.now() + 120; requestAnimationFrame(frame);
    });
    S.on("error", () => finish(false));
  }
}
