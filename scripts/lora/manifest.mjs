#!/usr/bin/env node
/**
 * manifest.mjs — 为 LoRA 训练图片目录生成清单 JSON。
 *
 * 只读文件元信息，不做任何图片解码。
 *
 * 用法:
 *   node scripts/lora/manifest.mjs <图片目录> --out <json 文件>
 *
 * 输出:
 *   [{ "file": "00-cover.png", "bytes": 123456, "ext": ".png" }, ...]
 *   按文件名升序；file 为目录内文件名，ext 为小写扩展名（含点）。
 */

import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const IMAGE_EXT_RE = /\.(png|jpg|webp)$/i;

function printUsage() {
  console.error('用法: node scripts/lora/manifest.mjs <图片目录> --out <json 文件>');
}

function parseArgs(argv) {
  let inputDir = null;
  let outFile = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') {
      outFile = argv[i + 1] ?? null;
      i += 1;
    } else if (arg.startsWith('--out=')) {
      outFile = arg.slice('--out='.length);
    } else if (arg === '-h' || arg === '--help') {
      return { help: true };
    } else if (arg.startsWith('-')) {
      throw new Error(`未知参数: ${arg}`);
    } else if (inputDir === null) {
      inputDir = arg;
    } else {
      throw new Error(`多余的参数: ${arg}`);
    }
  }

  return { help: false, inputDir, outFile };
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    printUsage();
    throw error;
  }

  if (options.help) {
    printUsage();
    return;
  }

  const { inputDir, outFile } = options;
  if (!inputDir || !outFile) {
    printUsage();
    throw new Error('缺少 <图片目录> 或 --out <json 文件>');
  }

  const inputStat = await stat(inputDir).catch(() => null);
  if (!inputStat || !inputStat.isDirectory()) {
    throw new Error(`图片目录不存在或不是目录: ${inputDir}`);
  }

  const entries = await readdir(inputDir, { withFileTypes: true });
  const images = entries
    .filter((entry) => entry.isFile() && IMAGE_EXT_RE.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'en'));

  const manifest = [];
  for (const file of images) {
    const info = await stat(path.join(inputDir, file));
    manifest.push({
      file,
      bytes: info.size,
      ext: path.extname(file).toLowerCase(),
    });
  }

  const outDir = path.dirname(path.resolve(outFile));
  await mkdir(outDir, { recursive: true });
  await writeFile(outFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  console.log(`完成: ${manifest.length} 张图片 -> ${outFile}`);
}

main().catch((error) => {
  console.error(`manifest.mjs 失败: ${error.message}`);
  process.exitCode = 1;
});
