// Unit test: magic-byte MIME detection used to verify uploads.
import { detectMimeType, isClaimCompatible } from '../../utils/fileType';

const b = (...bytes: number[]) => Buffer.from(bytes);
const s = (text: string) => Buffer.from(text, 'latin1');

describe('detectMimeType', () => {
  it.each([
    ['image/jpeg', b(0xff, 0xd8, 0xff, 0xe0)],
    ['image/png', b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)],
    ['image/gif', s('GIF89a')],
    ['image/webp', s('RIFF\0\0\0\0WEBP')],
    ['audio/wav', s('RIFF\0\0\0\0WAVE')],
    ['audio/wav', s('RF64\xff\xff\xff\xffWAVE')],
    ['application/pdf', s('%PDF-1.7')],
    ['application/msword', b(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', b(0x50, 0x4b, 0x03, 0x04)],
    ['video/mp4', s('\0\0\0\x18ftypisom')],
    ['video/quicktime', s('\0\0\0\x14ftypqt  ')],
    ['video/quicktime', s('\0\0\0\x08wide')],
    ['video/mp4', s('\0\0\0\x08free\0\0\0\x18ftypisom')],
    ['video/quicktime', s('\0\0\0\x08wide\0\0\0\x14ftypqt  ')],
    ['video/quicktime', s('\0\0\x01\x00moov')],
    ['video/webm', b(0x1a, 0x45, 0xdf, 0xa3)],
    ['audio/ogg', s('OggS')],
    ['audio/mpeg', s('ID3\x04')],
    ['audio/mpeg', b(0xff, 0xfb)],
  ])('detects %s', (mime, buf) => {
    expect(detectMimeType(buf)).toBe(mime);
  });

  it('returns null for HTML, SVG, text, and empty buffers', () => {
    expect(detectMimeType(s('<html><script>alert(1)</script>'))).toBeNull();
    expect(detectMimeType(s('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(detectMimeType(s('hello world'))).toBeNull();
    expect(detectMimeType(Buffer.alloc(0))).toBeNull();
  });
});

describe('isClaimCompatible', () => {
  it('accepts an exact match and mp4/quicktime aliases', () => {
    expect(isClaimCompatible('image/png', 'image/png')).toBe(true);
    expect(isClaimCompatible('video/quicktime', 'video/mp4')).toBe(true);
  });

  it('rejects a mismatched claim', () => {
    expect(isClaimCompatible('image/png', 'image/jpeg')).toBe(false);
  });
});
