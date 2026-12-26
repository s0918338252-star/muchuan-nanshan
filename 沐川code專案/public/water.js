// 主視覺的水面：滑過或點擊會起漣漪，只有藍色的水會動，白石和金脈不動。
// 不支援 WebGL 或使用者關閉動態效果時，自動維持靜態圖片。
const W = 160, H = 44;
export function startWater(hero) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const cv = document.createElement('canvas'); cv.className = 'water'; cv.setAttribute('aria-hidden', 'true');
  const gl = cv.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' }); if (!gl) return;
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `precision mediump float;varying vec2 v;uniform sampler2D img,wave;uniform vec4 box;
    void main(){vec2 g=(texture2D(wave,v).rg-.5)*2.;vec2 u=box.xy+v*box.zw;vec3 c=texture2D(img,u).rgb;float m=smoothstep(.08,.2,c.b-c.r);
    vec3 r=texture2D(img,u+g*vec2(.018,.07)*m).rgb;float k=smoothstep(.04,.16,r.b-r.r);r=mix(c,r,k);float s=clamp(dot(g,vec2(-.6,-.8)),0.,1.);
    r+=m*(pow(s,1.6)*vec3(.62,.78,.82)-clamp(dot(g,vec2(.6,.8)),0.,1.)*.12);gl_FragColor=vec4(r,1.);}`));
  gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = (unit) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, x] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, x); return t; };
  tex(0); tex(1); gl.uniform1i(gl.getUniformLocation(pr, 'img'), 0); gl.uniform1i(gl.getUniformLocation(pr, 'wave'), 1);
  const box = gl.getUniformLocation(pr, 'box'), px = new Uint8Array(W * H * 4);
  let a = new Float32Array(W * H), b = new Float32Array(W * H), run = false, seen = true, energy = 0, last = 0, idle = 0;
  const img = new Image();
  const fit = () => {
    const r = hero.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); if (!r.width) return;
    cv.width = r.width * d; cv.height = r.height * d; gl.viewport(0, 0, cv.width, cv.height);
    const k = Math.max(r.width / img.width, r.height / img.height), w = r.width / (img.width * k), h = r.height / (img.height * k);
    gl.uniform4f(box, (1 - w) * (parseFloat(getComputedStyle(hero).backgroundPositionX) || 50) / 100, (1 - h) / 2, w, h); draw();
  };
  const drop = (x, y, f) => { const cx = x * W, cy = y * H; for (let j = Math.max(1, cy - 3 | 0); j < Math.min(H - 1, cy + 4); j++) for (let i = Math.max(1, cx - 3 | 0); i < Math.min(W - 1, cx + 4); i++) { const q = 1 - Math.hypot(i - cx, j - cy) / 3; if (q > 0) a[j * W + i] -= f * q; } energy = 1; wake(); };
  function draw() {
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const n = j * W + i; px[n * 4] = 128 + Math.max(-127, Math.min(127, (a[n - 1] - a[n + 1]) * 60)); px[n * 4 + 1] = 128 + Math.max(-127, Math.min(127, (a[n - W] - a[n + W]) * 60)); }
    for (let i = 0; i < W; i++) for (const n of [i, (H - 1) * W + i]) px[n * 4] = px[n * 4 + 1] = 128;
    for (let j = 0; j < H; j++) for (const n of [j * W, j * W + W - 1]) px[n * 4] = px[n * 4 + 1] = 128;
    gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function step(t) {
    if (!seen || document.hidden || !cv.isConnected) { run = false; return; }
    if (t - last > 30) {
      last = t; energy = 0;
      for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const n = j * W + i, v = ((a[n - 1] + a[n + 1] + a[n - W] + a[n + W]) / 2 - b[n]) * 0.975; b[n] = v; energy += v < 0 ? -v : v; }
      [a, b] = [b, a]; draw();
      if (t > idle) { idle = t + 2600; drop(0.08 + Math.random() * 0.5, 0.15 + Math.random() * 0.7, 1.3); }
    }
    requestAnimationFrame(step);
  }
  const wake = () => { if (!run && seen && !document.hidden) { run = true; requestAnimationFrame(step); } };
  let lx = 0, ly = 0;
  const at = (e) => { const r = hero.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  hero.addEventListener('pointermove', (e) => { const [x, y] = at(e); if (Math.hypot(x - lx, (y - ly) / 4) > 0.012) { lx = x; ly = y; drop(x, y, 0.9); } });
  hero.addEventListener('pointerdown', (e) => drop(...at(e), 3.4));
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(); }).observe(hero);
  document.addEventListener('visibilitychange', wake);
  img.onload = () => { gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); hero.prepend(cv); fit(); new ResizeObserver(fit).observe(hero); wake(); };
  img.src = new URL('img/hero.jpg', import.meta.url).href;
  cv.addEventListener('webglcontextlost', () => cv.remove());
}
