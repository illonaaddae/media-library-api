// utils/fileType.ts — detect a file's real MIME type from its magic bytes.
// The client-supplied multipart Content-Type is not trusted; uploads are
// accepted only when the bytes match an allowed type.

// Allowed MIME types and the extension used when storing each one.
export const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/ogg': '.ogg',
};

function startsWith(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((byte, i) => buf[offset + i] === byte);
}

function ascii(buf: Buffer, start: number, end: number): string {
  return buf.length >= end ? buf.toString('latin1', start, end) : '';
}

const QUICKTIME_ATOMS = new Set(['moov', 'mdat', 'wide', 'free', 'skip', 'pnot']);

// Walk the leading top-level boxes for an ftyp box, which may follow padding
// (free/skip/wide). Its brand tells MP4 from QuickTime; legacy QuickTime files
// have no ftyp at all.
function detectIsoBmff(buf: Buffer): string {
  let offset = 0;
  for (let i = 0; i < 8 && offset + 12 <= buf.length; i++) {
    if (ascii(buf, offset + 4, offset + 8) === 'ftyp') {
      return ascii(buf, offset + 8, offset + 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
    }
    const size = buf.readUInt32BE(offset);
    if (size < 8) break;
    offset += size;
  }
  return 'video/quicktime';
}

// Return the MIME type the bytes identify, or null when they match none of the
// allowed types.
export function detectMimeType(buf: Buffer): string | null {
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (ascii(buf, 0, 6) === 'GIF87a' || ascii(buf, 0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WEBP') return 'image/webp';
  if (['RIFF', 'RF64'].includes(ascii(buf, 0, 4)) && ascii(buf, 8, 12) === 'WAVE') return 'audio/wav';
  if (ascii(buf, 0, 5) === '%PDF-') return 'application/pdf';
  if (startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'application/msword';
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (ascii(buf, 4, 8) === 'ftyp' || QUICKTIME_ATOMS.has(ascii(buf, 4, 8))) {
    return detectIsoBmff(buf);
  }
  if (startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  if (ascii(buf, 0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(buf, 0, 3) === 'ID3') return 'audio/mpeg';
  // MPEG audio frame sync (11 set bits) with a valid layer.
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0) {
    return 'audio/mpeg';
  }
  return null;
}

// Containers whose claimed type may legitimately differ from the detected one
// (an ISO-BMFF .mov/.mp4 is reported with either type by browsers).
const COMPATIBLE: Record<string, string[]> = {
  'video/mp4': ['video/mp4', 'video/quicktime'],
  'video/quicktime': ['video/mp4', 'video/quicktime'],
};

// True when the claimed MIME type agrees with the type detected from the bytes.
export function isClaimCompatible(claimed: string, detected: string): boolean {
  return claimed === detected || (COMPATIBLE[claimed]?.includes(detected) ?? false);
}
