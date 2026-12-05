#!/usr/bin/env node
/**
 * caption.mjs — 为 LoRA 训练图片批量生成模板化英文 caption。
 *
 * 纯规则生成，不调用任何 AI 接口。
 *
 * 用法:
 *   node scripts/lora/caption.mjs <图片目录> --out <输出目录>
 *
 * 行为:
 *   遍历 <图片目录> 下的 png/jpg/webp，为每张图在 <输出目录> 生成同名 .txt，
 *   内容以触发词 archai_studio_ui 开头，按文件名关键词选择对应模板。
 */

import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const TRIGGER = 'archai_studio_ui';
const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp)$/i;

// 文件名关键词 -> caption 模板。数组顺序即匹配优先级，先命中先用。
const TEMPLATES = [
  {
    key: 'cover',
    keywords: ['cover'],
    build: () =>
      `${TRIGGER}, warm off-white project index screen of an architectural design studio, ` +
      `fine graph-paper grid, project cards with Chinese titles and metadata, ` +
      `minimal editorial typography, thin hairline borders, calm ink-on-paper palette`,
  },
  {
    key: 'project',
    keywords: ['project', 'projects'],
    build: () =>
      `${TRIGGER}, architectural project workspace with project cards and form panels, ` +
      `warm graph-paper background, black ink accents, restrained grid layout`,
  },
  {
    key: 'zoning',
    keywords: ['zoning'],
    build: () =>
      `${TRIGGER}, zoning editor with pale green beige and blue functional zones ` +
      `on a measured site rectangle, right-hand zone list with numeric fields, ` +
      `generation toolbar, warm graph-paper background, thin technical linework`,
  },
  {
    key: 'massing',
    keywords: ['massing'],
    build: () =>
      `${TRIGGER}, massing stage of an architectural workflow app, ` +
      `3D viewport for stacked building volumes on a terrain base, ` +
      `parameter table and floor-area metrics cards, warm graph-paper background, schematic pastel palette`,
  },
  {
    key: 'agent',
    keywords: ['agent'],
    build: () =>
      `${TRIGGER}, dark AI agent chat workspace for architectural design, ` +
      `tool-call timeline, Chinese message bubbles, prompt composer and suggestion chips, ` +
      `near-black background, crisp white typography`,
  },
  {
    key: 'style',
    keywords: ['style'],
    build: () =>
      `${TRIGGER}, architectural style assessment screen with a radar chart of spatial dimensions, ` +
      `score bars and evidence list, warm graph-paper background, ` +
      `minimal ink palette, editorial data layout`,
  },
  {
    key: 'site',
    keywords: ['site'],
    build: () =>
      `${TRIGGER}, site plan drawing with building footprints, roads and landscape context, ` +
      `north arrow and scale bar, blueprint-like linework, muted earth tones`,
  },
];

const GENERIC_TEMPLATE = {
  key: 'generic',
  build: () =>
    `${TRIGGER}, screenshot of an architectural design workflow interface, ` +
    `warm off-white graph-paper background, fine grid lines, Chinese labels, ` +
    `thin hairline borders, muted ink and pastel palette`,
};

function tokenize(stem) {
  return stem.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function classify(stem) {
  const tokens = tokenize(stem);
  for (const template of TEMPLATES) {
    if (tokens.some((token) => template.keywords.includes(token))) {
      return template;
    }
  }
  return GENERIC_TEMPLATE;
}

function printUsage() {
  console.error('用法: node scripts/lora/caption.mjs <图片目录> --out <输出目录>');
}

function parseArgs(argv) {
  let inputDir = null;
  let outDir = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') {
      outDir = argv[i + 1] ?? null;
      i += 1;
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length);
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

  return { help: false, inputDir, outDir };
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

  const { inputDir, outDir } = options;
  if (!inputDir || !outDir) {
    printUsage();
    throw new Error('缺少 <图片目录> 或 --out <输出目录>');
  }

  const inputStat = await stat(inputDir).catch(() => null);
  if (!inputStat || !inputStat.isDirectory()) {
    throw new Error(`图片目录不存在或不是目录: ${inputDir}`);
  }

  await mkdir(outDir, { recursive: true });

  const entries = await readdir(inputDir, { withFileTypes: true });
  const images = entries
    .filter((entry) => entry.isFile() && IMAGE_EXT_RE.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'en'));

  if (images.length === 0) {
    console.log(`没有找到 png/jpg/webp 图片: ${inputDir}`);
    return;
  }

  const seenStems = new Set();
  const summary = new Map();
  let written = 0;

  for (const file of images) {
    const stem = path.basename(file, path.extname(file));
    if (seenStems.has(stem)) {
      console.error(`警告: ${stem} 存在多个扩展名，后写入的 caption 会覆盖同名 txt`);
    }
    seenStems.add(stem);

    const template = classify(stem);
    const caption = template.build();
    const target = path.join(outDir, `${stem}.txt`);

    await writeFile(target, `${caption}\n`, 'utf8');
    written += 1;
    summary.set(template.key, (summary.get(template.key) ?? 0) + 1);
    console.log(`[${template.key}] ${file} -> ${path.basename(target)}`);
  }

  const detail = [...summary.entries()].map(([key, count]) => `${key}:${count}`).join(', ');
  console.log(`完成: ${written} 张图片 -> ${outDir} (${detail})`);
}

main().catch((error) => {
  console.error(`caption.mjs 失败: ${error.message}`);
  process.exitCode = 1;
});
