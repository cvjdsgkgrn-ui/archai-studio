// 零依赖 PDF 文本抽取：只处理文字型 PDF 的内容流（FlateDecode + Tj/TJ）。
// 扫描件、加密 PDF、需要 CMap 的 CID 字体不在这里硬碰；调用方据此给出明确状态。
import { inflateSync, inflateRawSync } from 'node:zlib';

export interface TextExtraction {
  status: 'ok' | 'invalid' | 'encrypted' | 'no-text' | 'unsupported';
  text: string;
  pages: number;
  note: string;
}

function decodeLiteral(raw = ''): Buffer {
  const bytes: number[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') { bytes.push(raw.charCodeAt(i) & 0xff); continue; }
    const next = raw[i + 1];
    if (next === undefined) break;
    i += 1;
    if (next === 'n') bytes.push(10);
    else if (next === 'r') bytes.push(13);
    else if (next === 't') bytes.push(9);
    else if (next === 'b') bytes.push(8);
    else if (next === 'f') bytes.push(12);
    else if (next === '\n') continue;
    else if (next === '\r') { if (raw[i + 1] === '\n') i += 1; continue; }
    else if (/[0-7]/.test(next)) {
      let oct = next;
      while (oct.length < 3 && /[0-7]/.test(raw[i + 1] || '')) { oct += raw[i + 1]; i += 1; }
      bytes.push(Number.parseInt(oct, 8) & 0xff);
    } else bytes.push(next.charCodeAt(0) & 0xff);
  }
  return Buffer.from(bytes);
}

function hexToBuffer(hex = ''): Buffer {
  const clean = hex.replace(/[^0-9a-f]/gi, '');
  const padded = clean.length % 2 ? `${clean}0` : clean;
  return Buffer.from(padded, 'hex');
}

function bytesToText(bytes: Buffer): string {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return Buffer.from(bytes.subarray(2)).swap16().toString('utf16le');
  }
  return bytes.toString('latin1');
}

function hexToUnicode(hex = ''): string {
  const clean = hex.replace(/[^0-9a-f]/gi, '');
  if (!clean) return '';
  const bytes = Buffer.from(clean.length % 2 ? `${clean}0` : clean, 'hex');
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    return Buffer.from(bytes).swap16().toString('utf16le');
  }
  return bytes.toString('latin1');
}

// ToUnicode CMap：把 CID/字符码映射到 Unicode。中文 PDF 几乎都靠它，
// 没有这张表就只能抽出拉丁字符或一堆控制符。
function parseToUnicodeCMap(content = ''): Map<string, string> {
  const map = new Map<string, string>();
  const bfcharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let block = bfcharRe.exec(content);
  while (block) {
    const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let pair = re.exec(block[1]!);
    while (pair) {
      map.set(pair[1]!.toUpperCase(), hexToUnicode(pair[2]!));
      pair = re.exec(block[1]!);
    }
    block = bfcharRe.exec(content);
  }
  const bfrangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  block = bfrangeRe.exec(content);
  while (block) {
    const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g;
    let range = re.exec(block[1]!);
    while (range) {
      const start = Number.parseInt(range[1]!, 16);
      const end = Number.parseInt(range[2]!, 16);
      const digits = range[1]!.length;
      if (range[3] !== undefined) {
        const base = Number.parseInt(range[3]!, 16);
        for (let code = start; code <= end; code += 1) {
          const key = code.toString(16).toUpperCase().padStart(digits, '0');
          const unicode = (base + (code - start)).toString(16).toUpperCase().padStart(4, '0');
          map.set(key, hexToUnicode(unicode));
        }
      } else if (range[4] !== undefined) {
        const parts = range[4]!.match(/<([0-9a-fA-F]+)>/g) || [];
        parts.forEach((part, index) => {
          const key = (start + index).toString(16).toUpperCase().padStart(digits, '0');
          map.set(key, hexToUnicode(part.replace(/[<>]/g, '')));
        });
      }
      range = re.exec(block[1]!);
    }
    block = bfrangeRe.exec(content);
  }
  return map;
}

function decodeString(hex: string, cmap: Map<string, string> | null): string {
  const clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
  if (!clean) return '';
  if (cmap?.size) {
    const step = clean.length % 4 === 0 && clean.length >= 4 ? 2 : 2;
    let out = '';
    let complete = true;
    for (let i = 0; i < clean.length; i += step * 2) {
      const key = clean.slice(i, i + step * 2).toUpperCase();
      const mapped = cmap.get(key);
      if (mapped === undefined) { complete = false; break; }
      out += mapped;
    }
    if (complete && out) return out;
  }
  return bytesToText(hexToBuffer(clean));
}

function stringsIn(block = '', cmap: Map<string, string> | null = null): string[] {
  const out: string[] = [];
  const re = /\(((?:\\.|[^\\()])*)\)|<([0-9a-fA-F\s]+)>/g;
  let match = re.exec(block);
  while (match) {
    const text = match[1] !== undefined
      ? bytesToText(decodeLiteral(match[1]))
      : decodeString(match[2]!, cmap);
    if (text) out.push(text);
    match = re.exec(block);
  }
  return out;
}

function extractContentStreamText(content = '', cmap: Map<string, string> | null = null): string {
  const parts: string[] = [];
  const re = /\[((?:\\.|[^\]])*)\]\s*TJ|(\((?:\\.|[^\\()])*\)|<[0-9a-fA-F\s]+>)\s*(?:Tj|'|")/g;
  let match = re.exec(content);
  while (match) {
    if (match[1] !== undefined) parts.push(...stringsIn(match[1], cmap));
    else parts.push(...stringsIn(match[2], cmap));
    match = re.exec(content);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

// PDF 常按字形逐个定位，抽出来会变成「室 内 设 计」；把中日韩字符之间的空格收掉，
// 拉丁词之间的空格保留。
export function normalizeCjkSpacing(text = ''): string {
  const cjk = '\\u3400-\\u9fff\\u3000-\\u303f\\uff00-\\uffef';
  return String(text).replace(new RegExp(`(?<=[${cjk}]) +(?=[${cjk}])`, 'g'), '');
}

export function extractPdfText(buffer: Buffer | null): TextExtraction {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) {
    return { status: 'invalid', text: '', pages: 0, note: '不是有效的 PDF 文件' };
  }
  const latin = buffer.toString('latin1');
  if (!latin.startsWith('%PDF')) {
    return { status: 'invalid', text: '', pages: 0, note: '不是有效的 PDF 文件' };
  }
  if (/\/Encrypt\b/.test(latin)) {
    return { status: 'encrypted', text: '', pages: 0, note: 'PDF 已加密，零依赖无法解密' };
  }
  const pages = (latin.match(/\/Type\s*\/Page\b/g) || []).length;
  const cmap = new Map<string, string>();
  const contents: string[] = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match = streamRe.exec(latin);
  while (match) {
    const dict = latin.slice(Math.max(0, match.index - 800), match.index);
    let bytes: Buffer | null = Buffer.from(match[1]!, 'latin1');
    if (/\/FlateDecode|\/Fl\b/.test(dict)) {
      try {
        bytes = inflateSync(bytes);
      } catch {
        try {
          bytes = inflateRawSync(bytes);
        } catch {
          bytes = null;
        }
      }
    }
    if (bytes) {
      const content = bytes.toString('latin1');
      if (/beginbfchar|beginbfrange/.test(content)) {
        for (const [key, value] of parseToUnicodeCMap(content)) cmap.set(key, value);
      } else if (/BT\b|Tj\b|TJ\b/.test(content)) {
        contents.push(content);
      }
    }
    match = streamRe.exec(latin);
  }
  const chunks = contents.map((content) => extractContentStreamText(content, cmap)).filter(Boolean);
  const text = normalizeCjkSpacing(chunks.join('\n').replace(/\u0000/g, '')).trim().slice(0, 50000);
  if (!text) {
    return {
      status: 'no-text',
      text: '',
      pages,
      note: 'PDF 里没有可抽取的文字（可能是扫描件或纯图片）；需要 OCR。',
    };
  }
  // 没有 ToUnicode 时中文 CID 会解码成控制符/私用区；宁可报不可用，也不假装成功。
  const chars = [...text];
  const bad = chars.filter((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return (code < 32 && ch !== '\n' && ch !== '\t') || (code >= 0xe000 && code <= 0xf8ff);
  }).length;
  if (!cmap.size && bad / Math.max(1, chars.length) > 0.08) {
    return {
      status: 'unsupported',
      text: '',
      pages,
      note: 'PDF 字体没有可用的 ToUnicode 映射（CID/CMap），零依赖抽不出正文；需要 OCR 或系统 PDF 工具。',
    };
  }
  return { status: 'ok', text, pages, note: '' };
}


// docx：本身就是 zip，word/document.xml 里的 <w:t> 就是文字。
// 零依赖：复用上面的 inflateRaw，不需要完整 zip 解析——只找 document.xml。
export function extractDocxText(
  buffer: Buffer | null,
): Omit<TextExtraction, 'pages'> & { pages?: number; paragraphs?: number } {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return { status: 'invalid', text: '', note: '不是有效的 docx 文件' };
  }
  if (buffer.readUInt32LE(0) !== 0x04034b50) {
    return { status: 'invalid', text: '', note: '不是有效的 docx（不是 zip 容器）' };
  }
  const target = 'word/document.xml';
  let offset = 0;
  let hit = null;
  while ((offset = buffer.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), offset)) !== -1) {
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const method = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const name = buffer.toString('utf8', offset + 30, offset + 30 + nameLen);
    const start = offset + 30 + nameLen + extraLen;
    if (name === target) { hit = { start, method, compSize }; break; }
    offset = start + compSize;
  }
  if (!hit) return { status: 'no-text', text: '', note: 'docx 里找不到 word/document.xml' };

  let data = buffer.subarray(hit.start, hit.start + hit.compSize);
  if (hit.method === 8) {
    try { data = inflateRawSync(data); } catch { return { status: 'invalid', text: '', note: 'docx 内容解压失败' }; }
  } else if (hit.method !== 0) {
    return { status: 'unsupported', text: '', note: `docx 用了不支持的压缩方式 ${hit.method}` };
  }

  const xml = data.toString('utf8');
  // 按段落切：每段里把 <w:t> 拼起来，段落之间换行。表格单元格也在段落里，会自然带出。
  const paragraphs = xml.split(/<w:p[ >]/).map((chunk) => {
    const runs = [...chunk.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]);
    return runs.join('');
  }).filter((line) => line.trim());
  const text = paragraphs.join('\n').replace(/\u0000/g, '').trim().slice(0, 50000);
  if (!text) return { status: 'no-text', text: '', note: 'docx 里没有可抽取的文字' };
  return { status: 'ok', text, paragraphs: paragraphs.length, note: '' };
}