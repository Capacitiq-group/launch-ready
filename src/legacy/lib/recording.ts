export type RecordedAudioMime = 'audio/mp4' | 'audio/webm' | 'audio/ogg' | 'audio/wav';

/** Prefer the container actually present in the recording over MediaRecorder's declared MIME. */
export function detectRecordedAudioMime(bytes: Uint8Array, declaredType = ''): RecordedAudioMime | null {
  const head = String.fromCharCode(...bytes.slice(0, 12));

  if (head.length >= 8 && head.slice(4, 8) === 'ftyp') return 'audio/mp4';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'audio/webm';
  if (head.startsWith('OggS')) return 'audio/ogg';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WAVE') return 'audio/wav';

  switch (declaredType.split(';')[0]?.trim().toLowerCase()) {
    case 'audio/mp4': return 'audio/mp4';
    case 'audio/webm': return 'audio/webm';
    case 'audio/ogg': return 'audio/ogg';
    case 'audio/wav': return 'audio/wav';
    default: return null;
  }
}