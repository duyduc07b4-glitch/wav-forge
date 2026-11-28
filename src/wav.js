// Minimal WAV (RIFF) reader/writer and PCM processing for wav-forge.
// Zero dependencies. Decodes PCM 8/16/24/32-bit and float32 to Float32
// channel arrays; encodes back to 16-bit PCM.

export function ampToDb(amp) {
  return amp <= 0 ? -Infinity : 20 * Math.log10(amp);
}

export function dbToAmp(db) {
  return Math.pow(10, db / 20);
}

export function readWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Not a WAV file (missing RIFF/WAVE header)');
  }
  let fmt = null;
  let data = null;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        sampleRate: buf.readUInt32LE(body + 4),
        bitsPerSample: buf.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      data = buf.subarray(body, body + size);
    }
    offset = body + size + (size % 2);
  }
  if (!fmt) throw new Error('Missing fmt chunk');
  if (!data) throw new Error('Missing data chunk');
  if (fmt.format !== 1 && fmt.format !== 3) {
    throw new Error(`Unsupported WAV format ${fmt.format} (only PCM=1 and float=3)`);
  }
  const bytesPerSample = fmt.bitsPerSample / 8;
  const frameCount = Math.floor(data.length / (bytesPerSample * fmt.channels));
  const channels = Array.from({ length: fmt.channels }, () => new Float32Array(frameCount));
  for (let f = 0; f < frameCount; f++) {
    for (let ch = 0; ch < fmt.channels; ch++) {
      const o = (f * fmt.channels + ch) * bytesPerSample;
      let v;
      if (fmt.format === 3 && fmt.bitsPerSample === 32) v = data.readFloatLE(o);
      else if (fmt.bitsPerSample === 8) v = (data[o] - 128) / 128;
      else if (fmt.bitsPerSample === 16) v = data.readInt16LE(o) / 32768;
      else if (fmt.bitsPerSample === 24) {
        let n = data[o] | (data[o + 1] << 8) | (data[o + 2] << 16);
        if (n & 0x800000) n -= 0x1000000;
        v = n / 8388608;
      } else if (fmt.bitsPerSample === 32) v = data.readInt32LE(o) / 2147483648;
      else throw new Error(`Unsupported bit depth ${fmt.bitsPerSample}`);
      channels[ch][f] = v;
    }
  }
  return { sampleRate: fmt.sampleRate, channels, bitsPerSample: fmt.bitsPerSample };
}

export function writeWav(wav, bitsPerSample = 16) {
  if (bitsPerSample !== 16) throw new Error('writeWav supports 16-bit PCM output');
  const numCh = wav.channels.length;
  const frames = wav.channels[0].length;
  const dataSize = frames * numCh * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(numCh, 22);
  buf.writeUInt32LE(wav.sampleRate, 24);
  buf.writeUInt32LE(wav.sampleRate * numCh * 2, 28);
  buf.writeUInt16LE(numCh * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  let o = 44;
  for (let f = 0; f < frames; f++) {
    for (let ch = 0; ch < numCh; ch++) {
      const v = Math.max(-1, Math.min(1, wav.channels[ch][f]));
      buf.writeInt16LE(Math.round(v * 32767), o);
      o += 2;
    }
  }
  return buf;
}

export function frameCount(wav) { return wav.channels[0].length; }
export function durationSec(wav) { return frameCount(wav) / wav.sampleRate; }

export function peakAmp(wav) {
  let peak = 0;
  for (const ch of wav.channels) for (const v of ch) peak = Math.max(peak, Math.abs(v));
  return peak;
}

export function rmsAmp(wav) {
  let sum = 0;
  let n = 0;
  for (const ch of wav.channels) { for (const v of ch) { sum += v * v; n++; } }
  return n ? Math.sqrt(sum / n) : 0;
}

export function wavInfo(wav) {
  return {
    sampleRate: wav.sampleRate,
    channels: wav.channels.length,
    frames: frameCount(wav),
    durationSec: durationSec(wav),
    peakDb: ampToDb(peakAmp(wav)),
    rmsDb: ampToDb(rmsAmp(wav)),
  };
}

function framePeak(wav, f) {
  let p = 0;
  for (const ch of wav.channels) p = Math.max(p, Math.abs(ch[f]));
  return p;
}

function sliceWav(wav, from, to) {
  return {
    sampleRate: wav.sampleRate,
    channels: wav.channels.map((ch) => ch.slice(from, to)),
    bitsPerSample: 16,
  };
}

// Trim leading/trailing silence below thresholdDb. padMs keeps a small
// safety margin of near-silence at both ends.
export function trimSilence(wav, { thresholdDb = -45, padMs = 0 } = {}) {
  const th = dbToAmp(thresholdDb);
  const frames = frameCount(wav);
  let first = 0;
  while (first < frames && framePeak(wav, first) < th) first++;
  let last = frames - 1;
  while (last > first && framePeak(wav, last) < th) last--;
  if (first >= frames) return sliceWav(wav, 0, 0); // all silence
  const pad = Math.round((padMs / 1000) * wav.sampleRate);
  return sliceWav(wav, Math.max(0, first - pad), Math.min(frames, last + 1 + pad));
}

export function normalizePeak(wav, targetDb = -1) {
  const peak = peakAmp(wav);
  if (peak === 0) return sliceWav(wav, 0, frameCount(wav));
  const gain = dbToAmp(targetDb) / peak;
  return {
    sampleRate: wav.sampleRate,
    channels: wav.channels.map((ch) => ch.map((v) => v * gain)),
    bitsPerSample: 16,
  };
}

// RMS normalize with a hard peak ceiling so loud passages never clip.
export function normalizeRms(wav, targetDb = -18, ceilingDb = -0.5) {
  const rms = rmsAmp(wav);
  if (rms === 0) return sliceWav(wav, 0, frameCount(wav));
  let gain = dbToAmp(targetDb) / rms;
  const peakAfter = peakAmp(wav) * gain;
  const ceiling = dbToAmp(ceilingDb);
  if (peakAfter > ceiling) gain *= ceiling / peakAfter;
  return {
    sampleRate: wav.sampleRate,
    channels: wav.channels.map((ch) => ch.map((v) => v * gain)),
    bitsPerSample: 16,
  };
}

// Split into segments separated by silence of at least minSilenceMs.
// Segments shorter than minSegmentMs are dropped.
export function splitOnSilence(wav, { thresholdDb = -40, minSilenceMs = 400, minSegmentMs = 200 } = {}) {
  const th = dbToAmp(thresholdDb);
  const frames = frameCount(wav);
  const minSilence = Math.round((minSilenceMs / 1000) * wav.sampleRate);
  const minSegment = Math.round((minSegmentMs / 1000) * wav.sampleRate);
  const segments = [];
  let segStart = null;
  let silenceRun = 0;
  for (let f = 0; f < frames; f++) {
    const silent = framePeak(wav, f) < th;
    if (!silent) {
      if (segStart === null) segStart = f;
      silenceRun = 0;
    } else if (segStart !== null) {
      silenceRun++;
      if (silenceRun >= minSilence) {
        const segEnd = f - silenceRun + 1;
        if (segEnd - segStart >= minSegment) segments.push(sliceWav(wav, segStart, segEnd));
        segStart = null;
        silenceRun = 0;
      }
    }
  }
  if (segStart !== null && frames - segStart >= minSegment) {
    segments.push(sliceWav(wav, segStart, frames));
  }
  return segments;
}
