import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readWav, writeWav, wavInfo, trimSilence, normalizePeak, normalizeRms,
  splitOnSilence, ampToDb, dbToAmp,
} from '../src/wav.js';

const SR = 8000; // low sample rate keeps tests fast

function makeWav(segments) {
  // segments: array of { sec, amp } — amp 0 means silence. Mono sine at 440 Hz.
  const total = segments.reduce((n, s) => n + Math.round(s.sec * SR), 0);
  const ch = new Float32Array(total);
  let o = 0;
  for (const s of segments) {
    const n = Math.round(s.sec * SR);
    for (let i = 0; i < n; i++) {
      ch[o + i] = s.amp === 0 ? 0 : s.amp * Math.sin(2 * Math.PI * 440 * (o + i) / SR);
    }
    o += n;
  }
  return { sampleRate: SR, channels: [ch], bitsPerSample: 16 };
}

test('write/read round-trip preserves rate, channels and duration', () => {
  const wav = makeWav([{ sec: 0.5, amp: 0.5 }]);
  const back = readWav(writeWav(wav));
  assert.equal(back.sampleRate, SR);
  assert.equal(back.channels.length, 1);
  assert.equal(back.channels[0].length, wav.channels[0].length);
});

test('readWav rejects non-WAV data', () => {
  assert.throws(() => readWav(Buffer.from('not a wav file at all')), /Not a WAV/);
});

test('stereo survives the round-trip', () => {
  const mono = makeWav([{ sec: 0.25, amp: 0.4 }]);
  const stereo = { sampleRate: SR, channels: [mono.channels[0], mono.channels[0]], bitsPerSample: 16 };
  const back = readWav(writeWav(stereo));
  assert.equal(back.channels.length, 2);
});

test('wavInfo reports sane levels for a 0.5-amplitude sine', () => {
  const info = wavInfo(makeWav([{ sec: 1, amp: 0.5 }]));
  assert.ok(Math.abs(info.durationSec - 1) < 0.01);
  assert.ok(Math.abs(info.peakDb - ampToDb(0.5)) < 0.5);
  // sine RMS is peak / sqrt(2) -> about -9.03 dB for 0.5 amp
  assert.ok(Math.abs(info.rmsDb - (-9.03)) < 0.5);
});

test('db helpers are inverses', () => {
  assert.ok(Math.abs(dbToAmp(ampToDb(0.25)) - 0.25) < 1e-9);
  assert.equal(ampToDb(0), -Infinity);
});

test('trimSilence cuts leading and trailing silence', () => {
  const wav = makeWav([{ sec: 0.5, amp: 0 }, { sec: 0.5, amp: 0.5 }, { sec: 0.5, amp: 0 }]);
  const trimmed = trimSilence(wav, { thresholdDb: -45 });
  const dur = trimmed.channels[0].length / SR;
  assert.ok(dur > 0.45 && dur < 0.55, `expected ~0.5s, got ${dur}`);
});

test('trimSilence on all-silence returns an empty wav', () => {
  const wav = makeWav([{ sec: 0.3, amp: 0 }]);
  assert.equal(trimSilence(wav).channels[0].length, 0);
});

test('normalizePeak brings the peak to the target', () => {
  const out = normalizePeak(makeWav([{ sec: 0.5, amp: 0.25 }]), -1);
  assert.ok(Math.abs(wavInfo(out).peakDb - (-1)) < 0.1);
});

test('normalizeRms raises quiet audio without clipping past the ceiling', () => {
  const out = normalizeRms(makeWav([{ sec: 0.5, amp: 0.1 }]), -14);
  const info = wavInfo(out);
  assert.ok(info.peakDb <= -0.4, `peak ${info.peakDb} should respect the ceiling`);
  assert.ok(info.rmsDb > -20, `rms ${info.rmsDb} should be much louder than the source`);
});

test('splitOnSilence separates two bursts into two files', () => {
  const wav = makeWav([
    { sec: 0.5, amp: 0.5 }, { sec: 0.8, amp: 0 }, { sec: 0.5, amp: 0.5 },
  ]);
  const parts = splitOnSilence(wav, { thresholdDb: -40, minSilenceMs: 400, minSegmentMs: 200 });
  assert.equal(parts.length, 2);
  for (const p of parts) {
    const d = p.channels[0].length / SR;
    assert.ok(d > 0.4 && d < 0.6, `segment ~0.5s, got ${d}`);
  }
});

test('splitOnSilence keeps a file with no long silence as one segment', () => {
  const wav = makeWav([{ sec: 0.6, amp: 0.5 }, { sec: 0.1, amp: 0 }, { sec: 0.6, amp: 0.5 }]);
  const parts = splitOnSilence(wav, { thresholdDb: -40, minSilenceMs: 400, minSegmentMs: 200 });
  assert.equal(parts.length, 1);
});
