// RF Buddy firmware simulator front-end: OLED canvas, joystick, air log, serial CLI.
// Back = hold OK (>= 700 ms), exactly like on the device.
const BUILD = '?v=2'; // bump with every simulator build so js, wasm and data stay in step
const KEYS = { up: 0, down: 1, left: 2, right: 3, ok: 4 };
const root = document.getElementById('sim');
if (root) init();

function init() {
  const canvas = root.querySelector('#oled');
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(128, 64);
  const status = root.querySelector('.sim-status');
  const airLog = root.querySelector('#airlog');
  const term = root.querySelector('#term');
  const termIn = root.querySelector('#termin');
  let mod = null, started = false;

  const ON = [214, 236, 255], OFF = [4, 6, 10];
  ctx.fillStyle = '#04060a'; ctx.fillRect(0, 0, 128, 64);
  function drawFrame(ptr) {
    const fb = mod.HEAPU8, d = img.data;
    for (let page = 0; page < 8; page++) for (let x = 0; x < 128; x++) {
      const b = fb[ptr + page * 128 + x];
      for (let bit = 0; bit < 8; bit++) {
        const i = ((page * 8 + bit) * 128 + x) * 4, c = (b >> bit) & 1 ? ON : OFF;
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function log(el, text, cls) {
    const line = document.createElement('span'); if (cls) line.className = cls; line.textContent = text;
    el.appendChild(line); while (el.childNodes.length > 200) el.removeChild(el.firstChild); el.scrollTop = el.scrollHeight;
  }

  function start() {
    if (started) return; started = true;
    status.textContent = 'Booting firmware…';
    const script = document.createElement('script');
    script.src = 'sim/rfbuddy_sim.js' + BUILD;
    script.onload = async () => {
      let serialBuf = '';
      try {
        mod = await window.RFBuddySim({
          locateFile: f => 'sim/' + f + BUILD,
          onFrame: ptr => drawFrame(ptr),
          onSerial: s => {
            serialBuf += s; let k;
            while ((k = serialBuf.indexOf('\n')) >= 0) {
              const line = serialBuf.slice(0, k).replace(/\r$/, ''); serialBuf = serialBuf.slice(k + 1);
              log(term, line, line.startsWith('>>') ? 'reply' : '');
            }
          },
          onAir: (name, khz) => {
            const t = new Date().toLocaleTimeString([], { hour12: false });
            log(airLog, `${t}  ${(khz / 1000).toFixed(3)} MHz  ${name}`);
            root.classList.add('rx'); setTimeout(() => root.classList.remove('rx'), 600);
          },
          onRestart: () => location.reload(),
          print: t => console.log('[sim]', t), printErr: t => console.warn('[sim]', t),
        });
        status.textContent = 'Running real RF Buddy firmware (WebAssembly)';
        root.classList.add('live');
      } catch (e) { console.error(e); status.textContent = 'Simulator failed to start'; started = false; }
    };
    script.onerror = () => { status.textContent = 'Simulator build not found (sim/rfbuddy_sim.js)'; started = false; script.remove(); };
    document.head.appendChild(script);
  }

  new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { start(); o.disconnect(); } }, { rootMargin: '300px' }).observe(root);

  // ---- input
  const press = (k, down) => {
    root.querySelector(`.pad [data-key="${k}"]`)?.classList.toggle('down', down);
    if (mod) mod._sim_key(KEYS[k], down ? 1 : 0);
  };
  root.querySelectorAll('.pad [data-key]').forEach(btn => {
    const k = btn.dataset.key;
    btn.addEventListener('pointerdown', e => { e.preventDefault(); btn.setPointerCapture(e.pointerId); press(k, true); });
    btn.addEventListener('pointerup', () => press(k, false));
    btn.addEventListener('pointercancel', () => press(k, false));
  });

  const keyMap = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', ' ': 'ok' };
  let hover = false;
  root.addEventListener('pointerenter', () => hover = true);
  root.addEventListener('pointerleave', () => hover = false);
  const inView = () => { const r = root.getBoundingClientRect(); return r.top < innerHeight * 0.6 && r.bottom > innerHeight * 0.4; };
  addEventListener('keydown', e => {
    if (e.target === termIn || document.activeElement === termIn || !(hover || inView())) return;
    const k = keyMap[e.key]; if (!k) return;
    e.preventDefault(); if (!e.repeat) press(k, true);
  });
  addEventListener('keyup', e => { const k = keyMap[e.key]; if (k) press(k, false); });

  termIn.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !mod) return;
    const cmd = termIn.value.trim(); termIn.value = ''; if (!cmd) return;
    log(term, '$ ' + cmd, 'cmd');
    const s = cmd + '\n', n = s.length * 4 + 1, ptr = mod._malloc(n);
    mod.stringToUTF8(s, ptr, n); mod._sim_serial_in(ptr); mod._free(ptr);
  });
  root.querySelectorAll('[data-cmd]').forEach(b => b.addEventListener('click', () => { termIn.value = b.dataset.cmd; termIn.focus(); }));
}
