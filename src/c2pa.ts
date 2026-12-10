import type { C2paHit, FileReport, HitKind, MediaKind } from './types';

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const C2PA_UUIDS = new Set([
  'd8fec3d61b0e483c92975828877ec481',
  'c2pa'.padEnd(32, '0'),
]);

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

function hasBytes(haystack: Uint8Array, needle: string): boolean {
  const source = text(haystack).toLowerCase();
  return source.includes(needle.toLowerCase());
}

function label(kind: HitKind): string {
  if (kind === 'png-caBX') return 'PNG caBX JUMBF chunk';
  if (kind === 'jpeg-APP11') return 'JPEG APP11 JUMBF segment';
  if (kind === 'mp4-c2pa-uuid') return 'MP4 C2PA uuid box';
  return 'C2PA signature';
}

function kindFor(file: File): MediaKind {
  if (file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')) return 'image';
  if (file.type === 'image/jpeg' || file.name.toLowerCase().match(/\.jpe?g$/)) return 'image';
  if (file.type === 'image/webp' || file.name.toLowerCase().endsWith('.webp')) return 'image';
  if (file.type === 'video/mp4' || file.type === 'video/quicktime' || file.name.toLowerCase().match(/\.(mp4|mov)$/)) return 'video';
  return 'unknown';
}

function scanPng(bytes: Uint8Array): C2paHit[] {
  const hits: C2paHit[] = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const size = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
    const type = text(bytes.subarray(offset + 4, offset + 8));
    const end = offset + 12 + size;
    if (end > bytes.length) break;
    if (type === 'caBX' || (type === 'iTXt' && hasBytes(bytes.subarray(offset + 8, end), 'c2pa'))) {
      const kind: HitKind = type === 'caBX' ? 'png-caBX' : 'signature';
      hits.push({ kind, offset, size: end - offset, label: label(kind) });
    }
    offset = end;
  }
  return hits;
}

function scanJpeg(bytes: Uint8Array): C2paHit[] {
  const hits: C2paHit[] = [];
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return hits;
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0xff || marker === 0x00) { offset += 1; continue; }
    const size = (bytes[offset + 2] << 8) | bytes[offset + 3];
    const end = offset + 2 + size;
    if (end > bytes.length || size < 2) break;
    const payload = bytes.subarray(offset + 4, end);
    if (marker === 0xeb && (hasBytes(payload, 'jumb') || hasBytes(payload, 'c2pa') || hasBytes(payload, 'urn:uuid'))) {
      hits.push({ kind: 'jpeg-APP11', offset, size: end - offset, label: label('jpeg-APP11') });
    }
    offset = end;
  }
  return hits;
}

function scanWebp(bytes: Uint8Array): C2paHit[] {
  const hits: C2paHit[] = [];
  if (text(bytes.subarray(0, 4)) !== 'RIFF' || text(bytes.subarray(8, 12)) !== 'WEBP') return hits;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const size = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0, true);
    const end = offset + 8 + size + (size % 2);
    if (end > bytes.length) break;
    const type = text(bytes.subarray(offset, offset + 4));
    const payload = bytes.subarray(offset + 8, offset + 8 + size);
    if ((type === 'XMP ' || type === 'EXIF' || type === 'ICCP') && (hasBytes(payload, 'c2pa') || hasBytes(payload, 'jumb') || hasBytes(payload, 'manifest') || hasBytes(payload, 'urn:uuid'))) {
      hits.push({ kind: 'signature', offset, size: end - offset, label: `WebP ${type.trim()} C2PA metadata chunk` });
    }
    offset = end;
  }
  return hits;
}

function isC2paUuid(body: Uint8Array): boolean {
  const uuid = [...body.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return C2PA_UUIDS.has(uuid) || hasBytes(body, 'c2pa') || hasBytes(body, 'jumb');
}

function scanMp4(bytes: Uint8Array): C2paHit[] {
  const hits: C2paHit[] = [];
  let offset = 0;
  while (offset + 8 <= bytes.length) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    let size = view.getUint32(0);
    const type = text(bytes.subarray(offset + 4, offset + 8));
    let header = 8;
    if (size === 1 && offset + 16 <= bytes.length) {
      const high = new DataView(bytes.buffer, bytes.byteOffset + offset + 8, 4).getUint32(0);
      const low = new DataView(bytes.buffer, bytes.byteOffset + offset + 12, 4).getUint32(0);
      size = high * 2 ** 32 + low;
      header = 16;
    } else if (size === 0) size = bytes.length - offset;
    if (size < header || offset + size > bytes.length) break;
    const body = bytes.subarray(offset + header, offset + size);
    if (type === 'uuid' && isC2paUuid(body)) {
      hits.push({ kind: 'mp4-c2pa-uuid', offset, size, label: label('mp4-c2pa-uuid') });
    } else if (hasBytes(body, 'c2pa') || hasBytes(body, 'jumb')) {
      hits.push({ kind: 'signature', offset, size, label: label('signature') });
    }
    offset += size;
  }
  return hits;
}

function readableStrings(bytes: Uint8Array): string[] {
  const source = text(bytes);
  const candidates = source.match(/[ -~]{4,}/g) ?? [];
  return [...new Set(candidates.filter((value) => /c2pa|jumb|claim|assert|manifest|urn:uuid/i.test(value)).map((value) => value.slice(0, 120)))].slice(0, 8);
}

export function inspectBytes(file: File, bytes: Uint8Array): FileReport {
  const kind = kindFor(file);
  let hits: C2paHit[] = [];
  if (bytes.length >= 8 && PNG_SIGNATURE.every((value, index) => bytes[index] === value)) hits = scanPng(bytes);
  else if (bytes[0] === 0xff && bytes[1] === 0xd8) hits = scanJpeg(bytes);
  else if (text(bytes.subarray(0, 4)) === 'RIFF') hits = scanWebp(bytes);
  else if (text(bytes.subarray(4, 8)) === 'ftyp') hits = scanMp4(bytes);
  return {
    id: `${file.name}-${file.size}-${file.lastModified}`,
    file,
    kind,
    hasC2pa: hits.length > 0,
    hits,
    readable: readableStrings(bytes),
    status: hits.length > 0 ? 'queued' : 'clean',
  };
}

function stripPng(bytes: Uint8Array, hits: C2paHit[]): Uint8Array {
  const remove = new Set(hits.filter((hit) => hit.kind === 'png-caBX').map((hit) => hit.offset));
  const parts: Uint8Array[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const size = offset === 0 ? 8 : 12 + new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
    if (!remove.has(offset)) parts.push(bytes.subarray(offset, offset + size));
    offset += size;
  }
  return concat(parts);
}

function stripJpeg(bytes: Uint8Array, hits: C2paHit[]): Uint8Array {
  const remove = new Set(hits.map((hit) => hit.offset));
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff || bytes[offset + 1] === 0xff || bytes[offset + 1] === 0) { parts.push(bytes.subarray(offset, offset + 1)); offset += 1; continue; }
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) { parts.push(bytes.subarray(offset)); break; }
    const size = (bytes[offset + 2] << 8) | bytes[offset + 3];
    const end = offset + 2 + size;
    if (!remove.has(offset)) parts.push(bytes.subarray(offset, end));
    offset = end;
  }
  return concat(parts);
}

function stripMp4(bytes: Uint8Array, hits: C2paHit[]): Uint8Array {
  const remove = new Set(hits.map((hit) => hit.offset));
  const parts: Uint8Array[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) { parts.push(bytes.subarray(offset)); break; }
    const size = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
    const actual = size || bytes.length - offset;
    if (!remove.has(offset)) parts.push(bytes.subarray(offset, offset + actual));
    offset += actual;
  }
  return concat(parts);
}

function stripWebp(bytes: Uint8Array, hits: C2paHit[]): Uint8Array {
  const remove = new Set(hits.map((hit) => hit.offset));
  const parts: Uint8Array[] = [bytes.subarray(0, 12)];
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const size = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0, true);
    const actual = 8 + size + (size % 2);
    if (!remove.has(offset)) parts.push(bytes.subarray(offset, offset + actual));
    offset += actual;
  }
  const output = concat(parts);
  new DataView(output.buffer).setUint32(4, output.length - 8, true);
  return output;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

export function removeC2pa(report: FileReport, bytes: Uint8Array): Blob {
  let output = bytes;
  if (report.kind === 'image' && bytes[0] === 0x89) output = stripPng(bytes, report.hits);
  else if (report.kind === 'image' && bytes[0] === 0xff) output = stripJpeg(bytes, report.hits);
  else if (report.kind === 'image' && text(bytes.subarray(0, 4)) === 'RIFF') output = stripWebp(bytes, report.hits);
  else if (report.kind === 'video') output = stripMp4(bytes, report.hits);
  const safeBuffer = new ArrayBuffer(output.byteLength);
  new Uint8Array(safeBuffer).set(output);
  return new Blob([safeBuffer], { type: report.file.type || 'application/octet-stream' });
}
