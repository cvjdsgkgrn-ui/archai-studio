// 成果包打包：自己写 store（不压缩）模式的 zip；目录与文件都带 CRC32，任何解压工具都能读。
//
// 用 Uint8Array + DataView 而不是 Buffer：core 要能被浏览器端打包，
// Buffer 是 Node 全局，引进来 Vite 会直接构建失败。字节完全一致。
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = -1;
  for (let i = 0; i < data.length; i += 1) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ data[i]!) & 0xff]!;
  }
  return (crc ^ -1) >>> 0;
}

/**
 * UTF-8 编码：手写而不是用 TextEncoder —— core 的 tsconfig 只有 ES2023 lib，
 * TextEncoder 的类型在 lib.dom 里；引 DOM 类型会让 core 依赖浏览器环境，
 * 而它要能同时跑在 Node（测试/API）和 Vite（浏览器端打包）里。
 */
function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return Uint8Array.from(out);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export interface ZipFile {
  name: string;
  data: string | Uint8Array;
}

/** 只写 store 模式：零依赖不需要压缩率，能稳定被系统解压工具打开更重要。 */
export function buildZip(files: readonly ZipFile[] = []): Uint8Array {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const name = utf8(String(file.name || 'file').replace(/^\/+/, ''));
    const data = typeof file.data === 'string' ? utf8(file.data) : file.data;
    const crc = crc32(data);

    const local = new Uint8Array(30);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // 需要的解压版本
    lv.setUint16(6, 0x0800, true); // 文件名 UTF-8
    lv.setUint16(8, 0, true); // store
    lv.setUint16(10, 0, true); // 时间
    lv.setUint16(12, 0, true); // 日期
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    chunks.push(local, name, data);

    const entry = new Uint8Array(46);
    const ev = new DataView(entry.buffer);
    ev.setUint32(0, 0x02014b50, true);
    ev.setUint16(4, 20, true);
    ev.setUint16(6, 20, true);
    ev.setUint16(8, 0x0800, true);
    ev.setUint16(10, 0, true);
    ev.setUint16(12, 0, true);
    ev.setUint16(14, 0, true);
    ev.setUint32(16, crc, true);
    ev.setUint32(20, data.length, true);
    ev.setUint32(24, data.length, true);
    ev.setUint16(28, name.length, true);
    ev.setUint16(30, 0, true);
    ev.setUint16(32, 0, true);
    ev.setUint16(34, 0, true);
    ev.setUint16(36, 0, true);
    ev.setUint32(38, 0, true);
    ev.setUint32(42, offset, true);
    central.push(entry, name);

    offset += local.length + name.length + data.length;
  }

  const centralSize = central.reduce((sum, buf) => sum + buf.length, 0);
  const end = new Uint8Array(22);
  const en = new DataView(end.buffer);
  en.setUint32(0, 0x06054b50, true);
  en.setUint16(4, 0, true);
  en.setUint16(6, 0, true);
  en.setUint16(8, files.length, true);
  en.setUint16(10, files.length, true);
  en.setUint32(12, centralSize, true);
  en.setUint32(16, offset, true);
  en.setUint16(20, 0, true);

  return concat([...chunks, ...central, end]);
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/** UTF-8 解码：同样手写，理由同 utf8()，不引入 TextDecoder 的 DOM 类型。 */
function fromUtf8(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i]!;
    let code: number;
    if (b0 < 0x80) {
      code = b0;
      i += 1;
    } else if (b0 < 0xe0) {
      code = ((b0 & 0x1f) << 6) | (bytes[i + 1]! & 0x3f);
      i += 2;
    } else if (b0 < 0xf0) {
      code = ((b0 & 0x0f) << 12) | ((bytes[i + 1]! & 0x3f) << 6) | (bytes[i + 2]! & 0x3f);
      i += 3;
    } else {
      code =
        ((b0 & 0x07) << 18) |
        ((bytes[i + 1]! & 0x3f) << 12) |
        ((bytes[i + 2]! & 0x3f) << 6) |
        (bytes[i + 3]! & 0x3f);
      i += 4;
    }
    out += String.fromCodePoint(code);
  }
  return out;
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** 读 store 模式 zip（buildZip 的逆操作），用于备份恢复。 */
export function readZip(bytes: Uint8Array): ZipEntry[] {
  const dv = viewOf(bytes);
  const minPos = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let pos = bytes.length - 22; pos >= minPos; pos -= 1) {
    if (dv.getUint32(pos, true) === 0x06054b50) {
      eocd = pos;
      break;
    }
  }
  if (eocd < 0) throw new Error('readZip: end of central directory not found');

  const count = dv.getUint16(eocd + 10, true);
  let pos = dv.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];

  for (let i = 0; i < count; i += 1) {
    if (dv.getUint32(pos, true) !== 0x02014b50) {
      throw new Error('readZip: bad central directory entry at ' + pos);
    }
    const method = dv.getUint16(pos + 10, true);
    const compressedSize = dv.getUint32(pos + 20, true);
    const uncompressedSize = dv.getUint32(pos + 24, true);
    const nameLen = dv.getUint16(pos + 28, true);
    const extraLen = dv.getUint16(pos + 30, true);
    const commentLen = dv.getUint16(pos + 32, true);
    const localOffset = dv.getUint32(pos + 42, true);
    const name = fromUtf8(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (method !== 0) {
      throw new Error('readZip only supports store entries: ' + name);
    }
    if (dv.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error('readZip: bad local header for ' + name);
    }
    const localNameLen = dv.getUint16(localOffset + 26, true);
    const localExtraLen = dv.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const size = uncompressedSize || compressedSize;
    entries.push({ name, data: bytes.slice(dataStart, dataStart + size) });
  }
  return entries;
}
