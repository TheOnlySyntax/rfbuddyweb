// RF Buddy serial console: a real device over Web Serial, or the WebAssembly simulator.
// The OLED mirror uses the firmware's own `shot` command (>>OLED w h / hex / <<OLED).
const $ = id => document.getElementById(id);
const out = $('out'), cmd = $('cmd'), send = $('send'), state = $('state');
const btnConnect = $('connect'), btnDemo = $('demo'), btnOff = $('disconnect'), live = $('live'), fps = $('fps');
const canvas = $('oled'), ctx = canvas.getContext('2d'), img = ctx.createImageData(128, 64);
ctx.fillStyle = '#04060a'; ctx.fillRect(0, 0, 128, 64);

let link = null;          // { send(text), close() }
let rx = '', inShot = false, shotPending = false, shotAt = 0, frames = 0, lastFpsAt = performance.now();

/* ---------------- output ---------------- */
function print(text, cls) {
  const s = document.createElement('span'); if (cls) s.className = cls; s.textContent = text + '\n';
  out.appendChild(s); while (out.childNodes.length > 600) out.removeChild(out.firstChild);
  out.scrollTop = out.scrollHeight;
}
function drawShot(hex) {
  if (hex.length < 2048) return;
  const d = img.data;
  for (let page = 0; page < 8; page++) for (let x = 0; x < 128; x++) {
    const b = parseInt(hex.substr((page * 128 + x) * 2, 2), 16);
    for (let bit = 0; bit < 8; bit++) {
      const i = ((page * 8 + bit) * 128 + x) * 4, on = (b >> bit) & 1;
      d[i] = on ? 214 : 4; d[i + 1] = on ? 236 : 6; d[i + 2] = on ? 255 : 10; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  frames++;
}
function onText(chunk) {
  rx += chunk;
  let k;
  while ((k = rx.indexOf('\n')) >= 0) {
    const line = rx.slice(0, k).replace(/\r$/, ''); rx = rx.slice(k + 1);
    if (line.startsWith('>>OLED')) { inShot = true; continue; }
    if (inShot) {
      if (line.startsWith('<<OLED')) { inShot = false; shotPending = false; continue; }
      if (/^[0-9a-f]+$/i.test(line)) { drawShot(line.trim()); continue; }
    }
    if (line.length) print(line, line.startsWith('>>') ? 'reply' : '');
  }
}

/* ---------------- links ---------------- */
async function openSerial() {
  if (!('serial' in navigator)) { print('This browser cannot talk to USB devices. Use Chrome or Edge on a computer, or try the simulator.', 'err'); return; }
  try {
    const port = await navigator.serial.requestPort({ filters: [{ usbVendorId: 0x303a }, { usbVendorId: 0x10c4 }, { usbVendorId: 0x1a86 }, { usbVendorId: 0x0403 }] });
    await port.open({ baudRate: 115200 });
    const enc = new TextEncoder(), dec = new TextDecoder();
    const writer = port.writable.getWriter();
    let reader = port.readable.getReader(), open = true;
    (async () => {
      try { for (;;) { const { value, done } = await reader.read(); if (done) break; onText(dec.decode(value, { stream: true })); } }
      catch (e) { if (open) print('Connection lost: ' + e.message, 'err'); }
      finally { if (open) closeLink(); }
    })();
    setLink({
      send: t => writer.write(enc.encode(t)),
      close: async () => { open = false; try { await reader.cancel(); } catch (_) {} reader.releaseLock(); writer.releaseLock(); try { await port.close(); } catch (_) {} },
    }, 'Connected to RF Buddy over USB');
    linkSend('ping\n');
  } catch (e) {
    if (e.name !== 'NotFoundError') print('Could not open the port: ' + e.message, 'err');
  }
}

let simFactory = null;
async function openSim() {
  state.textContent = 'Booting the simulator…';
  if (!simFactory) simFactory = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'sim/rfbuddy_sim.js';
    s.onload = () => res(window.RFBuddySim); s.onerror = rej; document.head.appendChild(s);
  });
  try {
    const factory = await simFactory;
    const mod = await factory({ locateFile: f => 'sim/' + f, onSerial: onText, print: () => {}, printErr: () => {} });
    setLink({
      send: t => { const n = t.length * 4 + 1, p = mod._malloc(n); mod.stringToUTF8(t, p, n); mod._sim_serial_in(p); mod._free(p); },
      close: () => { try { mod._sim_quit(); } catch (_) {} },
    }, 'Connected to the simulator (same firmware, simulated radio)');
  } catch (e) { state.textContent = 'The simulator failed to load'; }
}

function setLink(l, label) {
  link = l; rx = ''; inShot = false; shotPending = false;
  state.textContent = label; document.body.classList.add('linked');
  btnConnect.hidden = btnDemo.hidden = true; btnOff.hidden = false;
  cmd.disabled = send.disabled = false; cmd.focus();
}
async function closeLink() {
  if (!link) return;
  const l = link; link = null; await l.close();
  state.textContent = 'Not connected'; document.body.classList.remove('linked');
  btnConnect.hidden = btnDemo.hidden = false; btnOff.hidden = true;
  cmd.disabled = send.disabled = true;
}
function linkSend(t) { if (link) link.send(t); }
function runCommand(c) { if (!link || !c) return; print('$ ' + c, 'cmd'); linkSend(c + '\n'); }

btnConnect.addEventListener('click', openSerial);
btnDemo.addEventListener('click', openSim);
btnOff.addEventListener('click', closeLink);
$('form').addEventListener('submit', e => { e.preventDefault(); runCommand(cmd.value.trim()); cmd.value = ''; });
$('chips').addEventListener('click', e => { const b = e.target.closest('[data-cmd]'); if (b) runCommand(b.dataset.cmd); });

/* ---------------- live screen ---------------- */
function requestShot(force) {
  if (!link || !live.checked) return;
  const now = performance.now();
  if (shotPending && now - shotAt < 1500 && !force) return;
  shotPending = true; shotAt = now; linkSend('shot\n');
}
setInterval(() => requestShot(false), 350);
setInterval(() => {
  const now = performance.now(); fps.textContent = link && live.checked ? `${(frames * 1000 / (now - lastFpsAt)).toFixed(1)} fps` : '–';
  frames = 0; lastFpsAt = now;
}, 1000);

/* ---------------- joystick: tap OK = OK, hold OK = Back (like the device) ---------------- */
function key(k) { if (link) { linkSend(`key ${k}\n`); setTimeout(() => requestShot(true), 90); } }
document.querySelectorAll('.pad [data-key]').forEach(b => {
  const k = b.dataset.key; let t = null, long = false;
  b.addEventListener('pointerdown', e => {
    e.preventDefault(); b.classList.add('down'); b.setPointerCapture(e.pointerId);
    if (k !== 'O') { key(k); return; }
    long = false; t = setTimeout(() => { long = true; key('B'); }, 700);
  });
  const up = () => { b.classList.remove('down'); if (k === 'O' && t) { clearTimeout(t); t = null; if (!long) key('O'); } };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
});
const keyMap = { ArrowUp: 'U', ArrowDown: 'D', ArrowLeft: 'L', ArrowRight: 'R' };
let okTimer = null, okLong = false;
addEventListener('keydown', e => {
  if (document.activeElement === cmd) return;
  if (keyMap[e.key]) { e.preventDefault(); key(keyMap[e.key]); return; }
  if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); okLong = false; okTimer = setTimeout(() => { okLong = true; key('B'); }, 700); }
});
addEventListener('keyup', e => {
  if (e.key === 'Enter' && okTimer) { clearTimeout(okTimer); okTimer = null; if (!okLong) key('O'); }
});
