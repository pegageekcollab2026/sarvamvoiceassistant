// Audio conversions for Sarvam's streaming APIs: microphone audio goes out as 16 kHz mono 16-bit PCM,
// speech comes back as 16-bit PCM. All data travels as base64 inside JSON messages.

/** Sample rate Sarvam's realtime speech-to-text expects. */
export const STT_SAMPLE_RATE = 16000;

/** Averages the input down to the target rate (the microphone usually runs at 44.1 or 48 kHz). */
export const downsample = (
  input: Float32Array,
  inputRate: number,
  targetRate = STT_SAMPLE_RATE
): Float32Array => {
  if (inputRate <= targetRate) return input;
  const ratio = inputRate / targetRate;
  const output = new Float32Array(Math.floor(input.length / ratio));
  for (let index = 0; index < output.length; index += 1) {
    const start = Math.floor(index * ratio);
    const end = Math.min(input.length, Math.floor((index + 1) * ratio));
    let sum = 0;
    for (let position = start; position < end; position += 1) sum += input[position];
    output[index] = end > start ? sum / (end - start) : 0;
  }
  return output;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const step = 0x8000; // keeps String.fromCharCode within argument limits
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step));
  }
  return btoa(binary);
};

/** Float samples (-1..1) to base64 16-bit little-endian PCM. */
export const floatToPcm16Base64 = (samples: Float32Array): string => {
  const view = new DataView(new ArrayBuffer(samples.length * 2));
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(index * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  });
  return bytesToBase64(new Uint8Array(view.buffer));
};

export const base64ToBytes = (base64: string): Uint8Array => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

/** 16-bit little-endian PCM bytes to float samples (a trailing odd byte is left for the caller). */
export const pcm16ToFloat = (bytes: Uint8Array): Float32Array => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let index = 0; index < samples.length; index += 1)
    samples[index] = view.getInt16(index * 2, true) / 0x8000;
  return samples;
};
