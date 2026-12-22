import fs from 'node:fs';
import path from 'node:path';

const audioDir = path.resolve(process.cwd(), 'public', 'audio');

function trimAndNormalizeWav(filePath) {
  const buf = fs.readFileSync(filePath);
  // Find 'data' chunk
  let dataOffset = -1;
  let dataSize = 0;
  let sampleRate = buf.readUInt32LE(24);
  let channels = buf.readUInt16LE(22);
  let bitsPerSample = buf.readUInt16LE(34);

  if (bitsPerSample !== 16) return;

  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = chunkSize;
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  if (dataOffset === -1) return;

  const bytesPerFrame = channels * 2;
  const totalFrames = Math.floor(Math.min(dataSize, buf.length - dataOffset) / bytesPerFrame);
  const threshold = 450; // ~1.4% of int16 max

  let firstActive = 0;
  let lastActive = totalFrames - 1;

  for (let i = 0; i < totalFrames; i++) {
    let peak = 0;
    for (let c = 0; c < channels; c++) {
      const sample = Math.abs(buf.readInt16LE(dataOffset + i * bytesPerFrame + c * 2));
      if (sample > peak) peak = sample;
    }
    if (peak > threshold) {
      firstActive = i;
      break;
    }
  }

  for (let i = totalFrames - 1; i >= firstActive; i--) {
    let peak = 0;
    for (let c = 0; c < channels; c++) {
      const sample = Math.abs(buf.readInt16LE(dataOffset + i * bytesPerFrame + c * 2));
      if (sample > peak) peak = sample;
    }
    if (peak > threshold) {
      lastActive = i;
      break;
    }
  }

  const padFrames = Math.floor(sampleRate * 0.015); // crisp 15ms padding
  const startFrame = Math.max(0, firstActive - padFrames);
  const endFrame = Math.min(totalFrames - 1, lastActive + padFrames * 2);
  const outFrames = Math.max(1, endFrame - startFrame + 1);

  // Compute max peak for normalization
  let maxPeak = 1;
  for (let i = startFrame; i <= endFrame; i++) {
    for (let c = 0; c < channels; c++) {
      const sample = Math.abs(buf.readInt16LE(dataOffset + i * bytesPerFrame + c * 2));
      if (sample > maxPeak) maxPeak = sample;
    }
  }
  const gain = Math.min(2.5, 29500 / maxPeak);

  const outDataSize = outFrames * bytesPerFrame;
  const outBuf = Buffer.alloc(44 + outDataSize);

  // Standard 44-byte PCM WAV header
  outBuf.write('RIFF', 0);
  outBuf.writeUInt32LE(36 + outDataSize, 4);
  outBuf.write('WAVE', 8);
  outBuf.write('fmt ', 12);
  outBuf.writeUInt32LE(16, 16);
  outBuf.writeUInt16LE(1, 20); // PCM
  outBuf.writeUInt16LE(channels, 22);
  outBuf.writeUInt32LE(sampleRate, 24);
  outBuf.writeUInt32LE(sampleRate * bytesPerFrame, 28);
  outBuf.writeUInt16LE(bytesPerFrame, 32);
  outBuf.writeUInt16LE(16, 34);
  outBuf.write('data', 36);
  outBuf.writeUInt32LE(outDataSize, 40);

  for (let i = 0; i < outFrames; i++) {
    const srcFrame = startFrame + i;
    for (let c = 0; c < channels; c++) {
      const s = buf.readInt16LE(dataOffset + srcFrame * bytesPerFrame + c * 2);
      const scaled = Math.max(-32767, Math.min(32767, Math.round(s * gain)));
      outBuf.writeInt16LE(scaled, 44 + i * bytesPerFrame + c * 2);
    }
  }

  fs.writeFileSync(filePath, outBuf);
}

for (const file of fs.readdirSync(audioDir)) {
  if (file.endsWith('.wav')) {
    trimAndNormalizeWav(path.join(audioDir, file));
  }
}
console.log('Trimmed and normalized all WAV clips in', audioDir);
