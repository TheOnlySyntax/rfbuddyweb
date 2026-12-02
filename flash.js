// RF Buddy web flasher: writes a .bin to the ESP32-C3 over Web Serial with esptool-js.
import { ESPLoader, Transport } from 'https://unpkg.com/esptool-js@0.7.1/bundle.js';

const $ = id => document.getElementById(id);
const binInput = $('bin'), binName = $('binname'), addrInput = $('addr'), erase = $('erase');
const btn = $('flashbtn'), bar = $('bar'), status = $('status'), logEl = $('log');
const MAX = 4 * 1024 * 1024;           // RF Buddy has 4 MB of flash
let file = null, busy = false;

const log = (t) => { logEl.textContent += t; logEl.scrollTop = logEl.scrollHeight; };
const terminal = { clean() { logEl.textContent = ''; }, writeLine(t) { log(t + '\n'); }, write(t) { log(t); } };
const setStatus = (t, kind) => { status.textContent = t; status.dataset.kind = kind || ''; };

if (!('serial' in navigator)) {
  setStatus('This browser cannot talk to USB devices. Open the page in Chrome or Edge on a computer.', 'err');
  binInput.disabled = true;
}

function parseAddr(v) {
  const s = v.trim().toLowerCase();
  const n = s.startsWith('0x') ? parseInt(s, 16) : parseInt(s, 10);
  return Number.isFinite(n) && n >= 0 && n < MAX && n % 0x1000 === 0 ? n : null;
}
function validate() {
  const addr = parseAddr(addrInput.value);
  addrInput.setAttribute('aria-invalid', addr === null ? 'true' : 'false');
  btn.disabled = busy || !file || addr === null || !('serial' in navigator);
  if (file && addr === null) setStatus('The address must be a multiple of 0x1000 inside 4 MB, for example 0x0 or 0x10000.', 'err');
  else if (file && file.size + addr > MAX) { btn.disabled = true; setStatus('The image does not fit into 4 MB at that address.', 'err'); }
  else if (file) setStatus(`${file.name} is ready (${(file.size / 1024).toFixed(0)} kB).`);
}
binInput.addEventListener('change', () => {
  file = binInput.files[0] || null;
  binName.textContent = file ? file.name : 'Choose a .bin file…';
  validate();
});
addrInput.addEventListener('input', validate);

btn.addEventListener('click', async () => {
  if (!file || busy) return;
  const address = parseAddr(addrInput.value);
  let transport = null;
  busy = true; btn.disabled = true; bar.style.width = '0%';
  try {
    setStatus('Choose the RF Buddy port in the browser dialog…');
    const port = await navigator.serial.requestPort({
      filters: [{ usbVendorId: 0x303a }, { usbVendorId: 0x10c4 }, { usbVendorId: 0x1a86 }, { usbVendorId: 0x0403 }],
    });
    transport = new Transport(port, false);
    const loader = new ESPLoader({ transport, baudrate: 921600, terminal });
    setStatus('Connecting to the chip…');
    const chip = await loader.main();
    log(`\nChip: ${chip}\n`);
    if (!/ESP32-C3/i.test(chip)) throw new Error(`This is ${chip}, not the ESP32-C3 inside RF Buddy.`);
    const data = new Uint8Array(await file.arrayBuffer());
    if (erase.checked) { setStatus('Erasing the flash…'); await loader.eraseFlash(); }
    setStatus('Writing…');
    await loader.writeFlash({
      fileArray: [{ data, address }], flashMode: 'keep', flashFreq: 'keep', flashSize: 'keep',
      eraseAll: false, compress: true,
      reportProgress: (_i, written, total) => {
        const pct = Math.round((written / total) * 100);
        bar.style.width = pct + '%'; setStatus(`Writing… ${pct}%`);
      },
    });
    await loader.after('hard_reset');
    bar.style.width = '100%';
    setStatus('Done. RF Buddy is restarting into the new firmware.', 'ok');
  } catch (e) {
    const msg = e && e.name === 'NotFoundError' ? 'No port was chosen.' : (e && e.message) || String(e);
    setStatus('Flashing stopped: ' + msg, 'err');
    log('\n' + msg + '\n');
  } finally {
    if (transport) { try { await transport.disconnect(); } catch (_) {} }
    busy = false; validate();
  }
});
