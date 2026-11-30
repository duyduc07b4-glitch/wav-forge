---
name: wav-forge
description: Clean up WAV recordings from the command line in pure Node — report sample rate, channels, duration and peak/RMS levels, trim silence from the head and tail, normalize by peak or by RMS loudness with a clip-safe ceiling, and split a long recording into one file per speech segment, with no ffmpeg and no dependencies. Use for voice-over, podcast or narration cleanup inside scripts, CI jobs or small tools. Never use it for compressed formats such as MP3 or AAC, for effects, mixing or editing inside the audio, or when the output must stay at the original bit depth, since output is always rewritten as 16-bit PCM.
---

# wav-forge

`wav-forge` does the four everyday WAV cleanup jobs
directly on PCM samples, in a single zero-dependency
package — the jobs people usually install ffmpeg or
open a DAW for: dead air at both ends of every take,
volume jumping between takes, one long recording that
needs to become a dozen short ones.

Requires Node.js ≥ 18. Zero dependencies, fully
offline. Not on npm — run it in place from a clone of
the repository (the `npx wav-forge` form in the README
only works once the package is published; from a clone
use the `node src/cli.js` form below).

It reads PCM 8/16/24/32-bit and float32 WAV and always
writes clean 16-bit PCM WAV.

## When to use

- Inspecting a recording with `info` — sample rate,
  channels, duration, peak and RMS levels in dBFS.
- Trimming leading and trailing silence with `trim`,
  with an adjustable threshold and safety padding.
- Levelling takes with `normalize` — peak mode for a
  simple target, or RMS mode (loudness-style) with a
  hard ceiling so nothing clips.
- Splitting one long narration session into one file
  per sentence or segment with `split` — per-line
  files for video editing, TTS training data or
  language lessons.

## When NOT to use

- Compressed audio — MP3, AAC, Opus and friends are
  not read at all; WAV (PCM or float32) only.
- Effects, mixing, noise reduction or cutting inside
  the file — the only edits are head/tail trim, gain
  and silence-based splitting.
- Work that must preserve the original bit depth —
  output is always 16-bit PCM.

## Commands

Run from the repository clone:

```bash
node src/cli.js info take.wav                                # levels and duration
node src/cli.js trim take.wav -o take.trim.wav               # cut head/tail silence
node src/cli.js trim take.wav --threshold-db -50 --pad-ms 50
node src/cli.js normalize take.wav --peak-db -1              # peak mode (default)
node src/cli.js normalize take.wav --rms-db -18              # loudness-style, clip-safe
node src/cli.js split narration.wav --min-silence-ms 500     # narration.part01.wav, part02.wav, ...
node src/cli.js --help
```

Options: `trim` takes `--threshold-db` (default -45)
and `--pad-ms` (default 20); `normalize` takes
`--peak-db` (default -1) or `--rms-db` (RMS mode
respects a -0.5 dB ceiling); `split` takes
`--threshold-db` (default -40), `--min-silence-ms`
(default 400), `--min-segment-ms` (default 200) and
`--out-dir`. Without `-o`, output is written next to
the input as `<name>.out.wav`.

Exit codes, verified below: `0` success (running with
no arguments also prints the help text and exits 0);
`2` an unreadable input file or a usage error such as
an unknown command, with the reason on stderr.

## Verified behavior (smoke-tested 30/11/2026, fictional data)

The test file was synthesized with the library itself:
8000 Hz mono, 0.5 s silence + 1 s tone + 0.5 s silence
+ 1 s tone + 0.5 s silence (3.5 s, peak −12.04 dBFS).

- `info` reported `8000 Hz`, `1` channel,
  `3.500 s (28000 frames)`, peak `-12.04 dBFS` and RMS
  `-17.48 dBFS`, exit 0.
- `trim` wrote a 2.500 s file — the two tones and the
  pause between them, head and tail silence gone —
  with the peak unchanged.
- `normalize --peak-db -1` reported `peak now -1.00
  dBFS`, and `info` on the result confirmed peak
  exactly `-1.00 dBFS`.
- `normalize --rms-db -18` brought the RMS to exactly
  `-18.00 dBFS` while the peak stayed safely below
  the ceiling at `-12.56 dBFS`.
- `split --min-silence-ms 400` wrote exactly two
  files, `take.part01.wav` and `take.part02.wav`,
  1.000 s each — one per tone segment.
- A nonexistent input file exited 2 with a one-line
  `ENOENT` error on stderr; an unknown command also
  exited 2.
- Library calls verified: `readWav` parsed the file,
  `trimSilence` then `normalizeRms(wav, -18)` chained
  to a 2.499875 s result whose `wavInfo` reported RMS
  −18.00 dBFS, and `writeWav` wrote it back as a valid
  16-bit file.

## Library use

```js
import { readWav, writeWav, trimSilence, normalizeRms } from './src/wav.js';
import { readFileSync, writeFileSync } from 'node:fs';

const wav = readWav(readFileSync('take.wav'));
writeFileSync('take.clean.wav', writeWav(normalizeRms(trimSilence(wav), -18)));
```

Samples are plain `Float32Array` channel arrays
(`wav.channels`, with `wav.sampleRate`), so your own
processing can be chained in between; `splitOnSilence`,
`normalizePeak`, `peakAmp`, `rmsAmp` and `wavInfo` are
exported from the same module.

## Limitations

Honest list:

- WAV only — no MP3/AAC/Opus decoding, and output is
  always 16-bit PCM regardless of the input depth.
- Silence detection is a plain level threshold: a
  quiet-but-real passage under the threshold counts as
  silence, and background noise above it counts as
  speech. Tune `--threshold-db` for noisy recordings.
- No noise reduction, EQ, compression or any other
  effect — gain staging and trimming are the whole
  toolbox.
- Whole files are processed in memory; multi-hour
  recordings at high sample rates get heavy.
