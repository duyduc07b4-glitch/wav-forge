#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join, dirname } from 'node:path';
import {
  readWav, writeWav, wavInfo, trimSilence, normalizePeak, normalizeRms, splitOnSilence,
} from './wav.js';

const VERSION = '0.1.0';

const HELP = `wav-forge ${VERSION} — everyday WAV cleanup in pure Node. No ffmpeg, no dependencies.

Usage:
  wav-forge info <file.wav>
      Print sample rate, channels, duration, peak and RMS levels.
  wav-forge trim <in.wav> [-o out.wav] [--threshold-db -45] [--pad-ms 20]
      Cut silence from the start and end.
  wav-forge normalize <in.wav> [-o out.wav] [--peak-db -1 | --rms-db -18]
      Normalize loudness. Peak mode by default; RMS mode respects a -0.5 dB ceiling.
  wav-forge split <in.wav> [--out-dir dir] [--threshold-db -40]
                  [--min-silence-ms 400] [--min-segment-ms 200]
      Split into one file per speech segment, cutting on silence.

Output is 16-bit PCM WAV. Default output name: <name>.out.wav next to the input.`;

function fail(msg) {
  console.error(`wav-forge: ${msg}`);
  process.exit(2);
}

function parseArgs(argv) {
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) opts[a.slice(2)] = argv[++i];
    else if (a === '-o') opts.o = argv[++i];
    else positional.push(a);
  }
  return { positional, opts };
}

function load(file) {
  try { return readWav(readFileSync(file)); }
  catch (e) { fail(e.message); }
}

function outPath(input, opts, suffix = '.out') {
  if (opts.o) return opts.o;
  const ext = extname(input);
  return input.slice(0, input.length - ext.length) + suffix + '.wav';
}

function num(opts, key, dflt) {
  const v = opts[key] === undefined ? dflt : Number(opts[key]);
  if (!Number.isFinite(v)) fail(`--${key} must be a number`);
  return v;
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h') { console.log(HELP); return; }
  if (cmd === '--version') { console.log(VERSION); return; }
  const { positional, opts } = parseArgs(rest);
  const file = positional[0];
  if (!file) fail('missing input file');

  switch (cmd) {
    case 'info': {
      const info = wavInfo(load(file));
      console.log(`file:        ${file}`);
      console.log(`sample rate: ${info.sampleRate} Hz`);
      console.log(`channels:    ${info.channels}`);
      console.log(`duration:    ${info.durationSec.toFixed(3)} s (${info.frames} frames)`);
      console.log(`peak:        ${info.peakDb.toFixed(2)} dBFS`);
      console.log(`rms:         ${info.rmsDb.toFixed(2)} dBFS`);
      break;
    }
    case 'trim': {
      const out = trimSilence(load(file), {
        thresholdDb: num(opts, 'threshold-db', -45),
        padMs: num(opts, 'pad-ms', 0),
      });
      const p = outPath(file, opts, '.trim');
      writeFileSync(p, writeWav(out));
      console.log(`wrote ${p} (${wavInfo(out).durationSec.toFixed(3)} s)`);
      break;
    }
    case 'normalize': {
      const wav = load(file);
      const out = opts['rms-db'] !== undefined
        ? normalizeRms(wav, num(opts, 'rms-db', -18))
        : normalizePeak(wav, num(opts, 'peak-db', -1));
      const p = outPath(file, opts, '.norm');
      writeFileSync(p, writeWav(out));
      console.log(`wrote ${p} (peak now ${wavInfo(out).peakDb.toFixed(2)} dBFS)`);
      break;
    }
    case 'split': {
      const wav = load(file);
      const parts = splitOnSilence(wav, {
        thresholdDb: num(opts, 'threshold-db', -40),
        minSilenceMs: num(opts, 'min-silence-ms', 400),
        minSegmentMs: num(opts, 'min-segment-ms', 200),
      });
      const dir = opts['out-dir'] || dirname(file);
      const base = basename(file).replace(/\.wav$/i, '');
      parts.forEach((part, i) => {
        const p = join(dir, `${base}.part${String(i + 1).padStart(2, '0')}.wav`);
        writeFileSync(p, writeWav(part));
        console.log(`wrote ${p} (${wavInfo(part).durationSec.toFixed(3)} s)`);
      });
      if (parts.length === 0) console.log('no segments found above the silence threshold');
      break;
    }
    default:
      fail(`unknown command: ${cmd} (try --help)`);
  }
}

main();
