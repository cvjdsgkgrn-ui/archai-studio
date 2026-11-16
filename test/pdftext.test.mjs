// PDF 文本抽取：文字型 PDF 能出关键词；无文字/加密 PDF 给出明确状态。
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';

const { extractPdfText, normalizeCjkSpacing } = await import('../server/src/services/pdftext.mjs');

function makePdf(content, { encrypt = false } = {}) {
  const stream = deflateSync(Buffer.from(content, 'latin1'));
  const head = Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`
    + `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`
    + `3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n`
    + `4 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`,
    'latin1',
  );
  const tail = Buffer.from(
    `\nendstream\nendobj\n${encrypt ? 'trailer\n<< /Encrypt 9 0 R >>\n' : 'trailer\n<< /Root 1 0 R >>\n'}%%EOF`,
    'latin1',
  );
  return Buffer.concat([head, stream, tail]);
}

test('文字型 PDF 抽得出正文关键词', () => {
  const pdf = makePdf('BT /F1 12 Tf 72 720 Td (Theater 300 seats, 3500 sqm) Tj ET');
  const result = extractPdfText(pdf);
  assert.equal(result.status, 'ok');
  assert.match(result.text, /Theater 300 seats/);
  assert.match(result.text, /3500 sqm/);
  assert.equal(result.pages, 1);
});

test('十六进制字符串也能抽出来', () => {
  const pdf = makePdf('BT <5468656174657220333030> Tj ET');
  const result = extractPdfText(pdf);
  assert.equal(result.status, 'ok');
  assert.match(result.text, /Theater 300/);
});

test('无文字 PDF 与加密 PDF 给出明确状态', () => {
  const blank = extractPdfText(makePdf('q 1 0 0 1 0 0 cm Q'));
  assert.equal(blank.status, 'no-text');
  assert.match(blank.note, /OCR/);

  const locked = extractPdfText(makePdf('BT (secret) Tj ET', { encrypt: true }));
  assert.equal(locked.status, 'encrypted');
});


test('中文 PDF 的字形空格会被收掉，关键词可检索', () => {
  assert.equal(normalizeCjkSpacing('《 室 内 设 计 原 理 》 300 座'), '《室内设计原理》 300 座');
});
