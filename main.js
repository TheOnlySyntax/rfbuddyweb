import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const UI = ['receiver', 'passport', 'frequency-analyzer', 'spectrum', 'read-raw', 'signal-hunter', 'weather-station',
  'tpms-sensors', 'pocsag-pager', 'sub-ghz-chat', 'wifi-recon'];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------- page bits (no WebGL needed) ---------------- */
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.15 });
document.querySelectorAll('.reveal').forEach(el => io.observe(el));

// UI tiles in the bento card
const tiles = document.getElementById('tiles');
if (tiles) UI.slice(0, 8).forEach((u, i) => {
  const im = new Image(); im.src = `assets/ui/${u}.png`; im.alt = u.replace(/-/g, ' ') + ' screen';
  im.style.left = `${(i % 3) * 205}px`; im.style.top = `${Math.floor(i / 3) * 118 - (i % 3) * 22}px`;
  tiles.appendChild(im);
});

// OOK pulse trains: a scrolling scope trace in the hero and a decoded frame in the signal card
const FRAMES = [
  { name: 'Princeton', bits: '0101100110100101101001100' },
  { name: 'Nexus-TH', bits: '1001011010011001011001101010' },
  { name: 'CAME 12bit', bits: '110010101101' },
];
function pulses(bits, te) {                // PWM: 1 = long high/short low, 0 = short high/long low
  const out = [[te, 1], [te * 31, 0]];
  for (const b of bits) out.push(b === '1' ? [te * 3, 1] : [te, 1], b === '1' ? [te, 0] : [te * 3, 0]);
  return out;
}
(function scope() {
  const c = document.getElementById('scope'); if (!c) return;
  const g = c.getContext('2d'); let off = 0, last = performance.now();
  const seq = []; FRAMES.forEach(f => { seq.push(...pulses(f.bits, 6)); seq.push([90, 0]); });
  const total = seq.reduce((a, p) => a + p[0], 0);
  function draw(now) {
    const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(devicePixelRatio, 2);
    if (c.width !== w * dpr) { c.width = w * dpr; c.height = h * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(239,234,224,.06)'; g.lineWidth = 1;
    for (let x = 0; x < w; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    if (!reduce) off = (off + (now - last) * 0.09) % total; last = now;
    const hi = 22, lo = h - 16;
    g.strokeStyle = '#7ef2c0'; g.lineWidth = 1.6; g.shadowColor = 'rgba(126,242,192,.7)'; g.shadowBlur = 8;
    g.beginPath();
    let x = -off, i = 0, lvl = null;
    while (x < w) {
      const [d, l] = seq[i % seq.length]; const y = l ? hi : lo;
      if (lvl === null) g.moveTo(x, y); else g.lineTo(x, y);
      g.lineTo(x + d, y); x += d; lvl = l; i++;
    }
    g.stroke(); g.shadowBlur = 0;
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
})();
(function signalCard() {
  const svg = document.getElementById('traces'); if (!svg) return;
  let k = 0;
  function render() {
    const f = FRAMES[k % FRAMES.length]; k++;
    const seq = pulses(f.bits, 1).slice(2), W = 600, H = 260, total = seq.reduce((a, p) => a + p[0], 0);
    const sx = (W - 60) / total; let x = 30, d = `M${x} 190`;
    for (const [dur, l] of seq) { const y = l ? 110 : 190; d += ` L${x.toFixed(1)} ${y} L${(x + dur * sx).toFixed(1)} ${y}`; x += dur * sx; }
    let grid = ''; for (let gx = 30; gx <= W - 30; gx += 45) grid += `<line x1="${gx}" y1="90" x2="${gx}" y2="210"/>`;
    const len = Math.ceil(x * 3);
    svg.innerHTML = `<g class="grid">${grid}</g>
      <path class="wave" d="${d}" style="stroke-dasharray:${len};stroke-dashoffset:${len}"><animate attributeName="stroke-dashoffset" from="${len}" to="0" dur="1.6s" fill="freeze"/></path>
      <text x="30" y="240">433.920 MHz · ${f.bits.length} bit · OOK PWM</text>
      <text class="proto" x="${W - 30}" y="240" text-anchor="end">→ ${f.name}</text>`;
  }
  render(); if (!reduce) setInterval(render, 3200);
})();

/* ---------------- three.js stage ---------------- */
const canvas = document.getElementById('stage');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); }
catch (e) { canvas.hidden = true; document.getElementById('fallback').hidden = false; throw e; }
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 10); camera.position.set(0, 0, 0.36);
const pm = new THREE.PMREMGenerator(renderer);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const key = new THREE.DirectionalLight(0xfff3e6, 2.2); key.position.set(-0.3, 0.4, 0.5); scene.add(key);
const rimC = new THREE.PointLight(0x7ef2c0, 0.32, 0, 1.2); rimC.position.set(0.25, 0.12, -0.2); scene.add(rimC);
const rimB = new THREE.PointLight(0xffb547, 0.22, 0, 1.2); rimB.position.set(-0.25, -0.1, -0.15); scene.add(rimB);
scene.add(new THREE.HemisphereLight(0xf3eadb, 0x0a0b0a, 0.35));

const rig = new THREE.Group(); scene.add(rig);      // pose (scroll) transforms
const tilt = new THREE.Group(); rig.add(tilt);       // mouse parallax + idle float
const device = new THREE.Group(); tilt.add(device);  // centred model
const parts = {}; const base = {};

// screen textures
const texLoader = new THREE.TextureLoader();
const uiTex = Object.fromEntries(UI.map(u => {
  const t = texLoader.load(`assets/ui/${u}.png`); t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearFilter; t.flipY = false; return [u, t];
}));
const screenMat = new THREE.MeshBasicMaterial({ map: uiTex.receiver, color: new THREE.Color(0.85, 0.95, 1.0), toneMapped: false });
const glow = new THREE.PointLight(0x9fd8ff, 0.0, 0.08, 2); // screen spill

const draco = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
new GLTFLoader().setDRACOLoader(draco).load('assets/rfbuddy.glb', gltf => {
  const root = gltf.scene;
  root.traverse(o => {
    if (!o.isMesh) return;
    const n = o.name.split('.')[0].replace(/_\d+$/, '');
    if (/screen/i.test(o.name)) o.material = screenMat;
  });
  ['lid', 'bottom', 'cap', 'pcb', 'antenna', 'screen'].forEach(n => {
    const o = root.getObjectByName(n); if (o) { parts[n] = o; base[n] = o.position.clone(); }
  });
  // centre on the closed case
  const box = new THREE.Box3();
  ['lid', 'bottom'].forEach(n => parts[n] && box.expandByObject(parts[n]));
  const c = box.getCenter(new THREE.Vector3());
  root.position.sub(c);
  device.add(root);
  if (parts.screen) { parts.screen.add(glow); glow.position.set(0, 0.004, 0); }
  document.body.classList.add('model-ready');
}, undefined, err => { console.error(err); canvas.hidden = true; document.getElementById('fallback').hidden = false; });

function explode(e) {
  const k = easeInOut(e);
  const move = (n, dy, dz = 0) => { if (parts[n]) parts[n].position.set(base[n].x, base[n].y + dy * k, base[n].z + dz * k); };
  move('lid', 0.060, -0.02); move('cap', 0.086, -0.02);
  move('pcb', 0.024); move('screen', 0.024); move('antenna', 0.024);
}

/* ---------------- scroll choreography ---------------- */
const stops = [...document.querySelectorAll('[data-pose]')].map(el => ({ el, pose: JSON.parse(el.dataset.pose) }));
const KEYS = ['x', 'y', 'rx', 'ry', 'rz', 's', 'e', 'o'];
const easeInOut = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const isMobile = () => innerWidth < 1000;

function anchorY(el) {
  const r = el.getBoundingClientRect();
  // markers are 1px points; sections use their vertical centre
  return r.height <= 2 ? r.top + scrollY : r.top + scrollY + r.height / 2;
}
function poseAt(y) {
  const pts = stops.map(s => ({ y: anchorY(s.el), p: s.pose })).sort((a, b) => a.y - b.y);
  if (y <= pts[0].y) return pts[0].p;
  if (y >= pts[pts.length - 1].y) return pts[pts.length - 1].p;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (y >= a.y && y <= b.y) {
      const t = easeInOut((y - a.y) / Math.max(1, b.y - a.y));
      const p = {}; KEYS.forEach(k => p[k] = a.p[k] + (b.p[k] - a.p[k]) * t); return p;
    }
  }
}

const cur = { x: 0, y: 0, rx: 1.2, ry: -0.5, rz: 0, s: 1, e: 0, o: 1 };
const mouse = { x: 0, y: 0 };
const navEl = document.querySelector('.nav');
addEventListener('scroll', () => navEl && navEl.classList.toggle('solid', scrollY > innerHeight * 0.85), { passive: true });
addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth - .5; mouse.y = e.clientY / innerHeight - .5; });

// inside tags appear with the explode amount
const tags = [...document.querySelectorAll('.inside .tag')];

// app list drives the screen; auto-cycles otherwise
let uiIdx = 0, lastSwap = 0, manual = 0;
const list = [...document.querySelectorAll('#applist li')];
function setUI(name) {
  if (uiTex[name]) screenMat.map = uiTex[name];
  const now = document.getElementById('appnow'); const li = list.find(l => l.dataset.app === name);
  if (now && li) now.textContent = li.firstChild.textContent.trim();
  list.forEach(li => li.classList.toggle('on', li.dataset.app === name));
}
list.forEach(li => {
  li.addEventListener('mouseenter', () => { manual = performance.now(); setUI(li.dataset.app); });
  li.addEventListener('click', () => { manual = performance.now(); setUI(li.dataset.app); });
});

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  camera.position.z = isMobile() ? 0.46 : 0.36;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.5);
  const t = clock.elapsedTime;
  const target = poseAt(scrollY + innerHeight / 2) || cur;
  const k = reduce ? 1 : 1 - Math.exp(-dt * 5.5);
  KEYS.forEach(key => cur[key] += (target[key] - cur[key]) * k);

  const mx = isMobile() ? 0 : cur.x;
  rig.position.set(mx, cur.y + (isMobile() ? 0.03 : 0), 0);
  rig.rotation.set(cur.rx, cur.ry, cur.rz, 'YXZ');
  rig.scale.setScalar(cur.s);
  tilt.rotation.set(mouse.y * 0.12, mouse.x * 0.25, 0);
  tilt.position.y = reduce ? 0 : Math.sin(t * 1.1) * 0.0025;
  explode(cur.e);
  canvas.style.opacity = cur.o.toFixed(3);

  tags.forEach((tg, i) => tg.classList.toggle('on', cur.e > 0.25 + i * 0.15));

  if (t - lastSwap > 2.4 && performance.now() - manual > 6000) {
    lastSwap = t; uiIdx = (uiIdx + 1) % UI.length; setUI(UI[uiIdx]);
  }
  glow.intensity = 0.02 + 0.006 * Math.sin(t * 3);
  renderer.render(scene, camera);
});
