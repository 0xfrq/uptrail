// Original 96 BPM instrumental. The notes and envelopes are rendered offline.
import { writeFileSync } from 'node:fs'
export function music(file, clicks) {
  const sr = 44100,
    duration = 90,
    beat = 60 / 96,
    samples = sr * duration
  const buf = new Float32Array(samples)
  const twopi = 2 * Math.PI
  let seed = 43129
  function noise() {
    seed = (seed * 16807) % 2147483647
    return seed / 1073741824 - 1
  }
  function hit(start, len, fun) {
    const a = Math.floor(start * sr),
      b = Math.min(a + Math.floor(len * sr), samples)
    for (let i = a; i < b; i++) buf[i] += fun((i - a) / sr)
  }
  function note(at, midi, len, v, type) {
    const f = 440 * 2 ** ((midi - 69) / 12) * twopi
    const pad = type === 'pad',
      bass = type === 'bass'
    hit(at, len, (t) => {
      const a = f * t,
        attack = pad ? 0.35 : bass ? 0.013 : 0.007
      const wave = pad
        ? 0.6 * Math.sin(a) + 0.4 * Math.sin(a * 1.0034 + 0.2)
        : bass
          ? Math.sin(a) + 0.25 * Math.sin(2 * a)
          : Math.sin(a + 0.45 * Math.sin(2 * a) * Math.exp(-13 * t)) + 0.22 * Math.sin(2 * a)
      return (
        v *
        wave *
        Math.min(t / attack, 1) *
        Math.min((len - t) / (0.035 + attack), 1) *
        Math.exp(-(pad ? 0.32 : bass ? 2.7 : 4.6) * t)
      )
    })
  }
  const chords = [
    [50, 57, 61, 64, 66],
    [47, 54, 57, 61, 62],
    [43, 50, 54, 57, 59],
    [45, 52, 57, 59, 61],
  ]
  for (let bar = 0; bar < 36; bar++) {
    const c = chords[bar % 4],
      at = bar * beat * 4
    for (let i = 1; i < c.length; i++) note(at + i * 0.036, c[i], 3.8, 0.052, 'pad')
    note(at, c[0] - 12, 1.65, 0.22, 'bass')
    if (bar > 1 && bar < 34) note(at + beat * 2.5, c[0] - 12, 0.72, 0.145, 'bass')
    const pattern = bar % 2 ? [2, 4, 3, 1, 2] : [1, 2, 4, 3, 2]
    for (let i = 0; i < 5; i++) {
      let start = at + [0.0, 0.75, 1.5, 2.5, 3.25][i] * beat
      if (bar > 1 && bar < 34 && bar % 4 === 3 && i === 4) continue
      let n = c[pattern[i]] + 12 + (bar % 8 === 7 && i === 1 ? 12 : 0)
      note(start, n, 1, 0.075, 'pluck')
      note(start + 0.46875, n, 0.6, 0.022, 'pluck')
    }
    for (let b = 0; b < 4; b++) {
      const t = at + b * beat
      if (bar >= 2 && bar < 34 && bar !== 24) {
        if (b === 0 || b === 2)
          hit(
            t,
            0.32,
            (u) =>
              0.29 *
              Math.sin(twopi * (53 * u + 1.9 * (1 - Math.exp(-42 * u)))) *
              Math.exp(-16 * u) *
              Math.min(1, u * 600),
          )
        else hit(t, 0.15, (u) => 0.065 * (noise() + 0.36 * Math.sin(1180 * u)) * Math.exp(-23 * u))
        let old = 0
        hit(t + beat / 2, 0.08, (u) => {
          let n = noise(),
            v = (n - old) * 0.028 * Math.exp(-44 * u)
          old = n
          return v
        })
      }
    }
  }
  for (const t of clicks) {
    note(t, 88, 0.21, 0.06, 'pluck')
    note(t + 0.065, 95, 0.24, 0.038, 'pluck')
  }
  for (const t of [6, 23, 40, 56, 61, 67, 74, 83]) {
    let f = 0
    hit(t - 0.46, 0.9, (u) => {
      f = 0.9 * f + 0.1 * noise()
      return f * 0.26 * Math.sin((u * Math.PI) / 0.9) ** 3
    })
  }
  const out = Buffer.alloc(samples * 2)
  for (let i = 0; i < samples; i++) {
    const gain = Math.min(1, i / sr / 0.8, (samples - i) / sr / 2.5)
    out.writeInt16LE(Math.round(Math.tanh(buf[i] * 1.65) * 28500 * gain), i * 2)
  }
  writeFileSync(file, out)
}
