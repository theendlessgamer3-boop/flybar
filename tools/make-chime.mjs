// Writes the chime, a cabin-style "bing-bong" (A5 then F5, soft and ringing), made here rather than downloaded,
// at three loudnesses for the "Chime volume" setting: src/sounds/chime_soft.snd, chime_medium.snd, chime_loud.snd.
// (An app cannot set the loudness of one sound: the bar has a single volume for everything, which applies on top.)
// The BUSY Bar's .snd, as its firmware's own converter (scripts/audio.py) writes it: raw 16-bit signed little-endian
// mono samples at 44.1 kHz, no header.
//   node tools/make-chime.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src", "sounds");
const RATE = 44100;
const LENGTH = 2.6;
const notes = [
  { at: 0, hz: 880 }, // bing
  { at: 0.85, hz: 698.5 }, // bong, after a pause as in a cabin
];
/** Peak level of each file, of the loudest a sample can be: each step is about half as loud as the one above. */
const LEVELS = { loud: 0.95, medium: 0.45, soft: 0.2 };

const n = Math.round(RATE * LENGTH);
const wave = new Float64Array(n);
let peak = 0;
for (let i = 0; i < n; i++) {
  const t = i / RATE;
  let v = 0;
  for (const note of notes) {
    const dt = t - note.at;
    if (dt < 0) continue;
    const attack = Math.min(1, dt / 0.008);
    const decay = Math.exp(-dt * 1.8);
    // A soft, round tone like a cabin chime: the note, with faint overtones that fade faster than it does.
    const ring = 0.12 * Math.exp(-dt * 4) * Math.sin(4 * Math.PI * note.hz * dt) + 0.05 * Math.exp(-dt * 6) * Math.sin(6 * Math.PI * note.hz * dt);
    v += attack * decay * (Math.sin(2 * Math.PI * note.hz * dt) + ring);
  }
  v *= Math.min(1, (LENGTH - t) / 0.3);
  wave[i] = v;
  peak = Math.max(peak, Math.abs(v));
}

fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (/^chime.*\.snd$/.test(f)) fs.unlinkSync(path.join(OUT, f));
for (const [name, level] of Object.entries(LEVELS)) {
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round((wave[i] / peak) * level * 32767), i * 2);
  fs.writeFileSync(path.join(OUT, `chime_${name}.snd`), data);
  console.log(`src/sounds/chime_${name}.snd: ${data.length} bytes`);
}
