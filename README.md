# wav-forge

**Clean up WAV recordings from the command line — trim silence, fix loudness, split on pauses. Pure Node, no ffmpeg.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

You recorded a voice-over, a podcast take, or a batch of narration clips. Every file starts with two seconds of dead air, the volume jumps between takes, and one long recording needs to become twelve short ones. The standard answer is "install ffmpeg" or open a DAW — heavy machinery for four small jobs.

`wav-forge` does those four jobs directly on PCM samples, in a single zero-dependency package:

## Features

- **`info`** — sample rate, channels, duration, peak and RMS levels (dBFS)
- **`trim`** — cut silence from the head and tail, with an adjustable threshold and safety padding
- **`normalize`** — peak normalization, or RMS normalization with a hard ceiling so nothing clips
- **`split`** — cut a long recording into segments wherever a real pause occurs — ideal for turning one narration session into per-line files for video editing, TTS training data, or language lessons
- Reads PCM 8/16/24/32-bit and float32 WAV; writes clean 16-bit PCM WAV
- **Zero dependencies**, Node ≥ 18 — works anywhere Node runs, no native builds

## Quick start

```sh
# what's in this file?
npx wav-forge info take-07.wav

# remove dead air at both ends
npx wav-forge trim take-07.wav -o take-07.trim.wav

# make all takes equally loud
npx wav-forge normalize take-07.wav --peak-db -1
npx wav-forge normalize take-07.wav --rms-db -18   # loudness-style, clip-safe

# one long recording -> one file per sentence
npx wav-forge split narration.wav --min-silence-ms 500
# -> narration.part01.wav, narration.part02.wav, ...
```

## Library use

```js
import { readWav, writeWav, trimSilence, normalizeRms } from 'wav-forge/src/wav.js';
import { readFileSync, writeFileSync } from 'node:fs';

const wav = readWav(readFileSync('take.wav'));
writeFileSync('take.clean.wav', writeWav(normalizeRms(trimSilence(wav), -18)));
```

Samples are plain `Float32Array` channel arrays, so you can chain your own processing in between.

## Why not just ffmpeg?

ffmpeg is wonderful — and a 100 MB+ install with a famously cryptic CLI. When all you need is "trim the silence and make it louder" inside a script, a CI job, or a small tool, `wav-forge` is one `npx` away and readable enough to audit in one sitting.

## License

MIT © Nguyen Duy Duc
