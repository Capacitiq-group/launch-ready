import { describe, expect, it } from 'vitest';
import { detectRecordedAudioMime } from './recording';

describe('detectRecordedAudioMime', () => {
  it('uses the MP4 container signature when the recorder reports WebM', () => {
    const bytes = new Uint8Array(12);
    bytes.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);

    expect(detectRecordedAudioMime(bytes, 'audio/webm')).toBe('audio/mp4');
  });

  it('recognizes WebM recordings and refuses an unknown format', () => {
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]);

    expect(detectRecordedAudioMime(webm, 'audio/mp4')).toBe('audio/webm');
    expect(detectRecordedAudioMime(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});