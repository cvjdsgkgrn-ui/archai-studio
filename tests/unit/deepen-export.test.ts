import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * scripts/deepen-export.mjs 的 --check 闸门。
 *
 * 单测只钉退出码与 stderr 两个可观察事实：CI 与建模软件读端靠这两样判断
 * 「这份 JSON 是不是 archai-deepen/1」，输出文案改动不算回归。
 *
 * 这里必须真起子进程，不能 import：脚本按 Node ≥ 22.18 的类型剥离直接吃
 * packages/core 的 .ts 源码，vitest 的 transform 会绕过这条路径，
 * 测到的就不是脚本实际运行的样子。
 *
 * 临时文件落在 os.tmpdir()，跑完即删，不碰仓库。
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '../../scripts/deepen-export.mjs');
const TMP_DIR = mkdtempSync(join(tmpdir(), 'archai-deepen-export-'));

afterAll(() => {
  rmSync(TMP_DIR, { recursive: true, force: true });
});

const VALID = {
  version: 'archai-deepen/1',
  projectId: 'p-001',
  units: 'mm',
  datum: { level: '±0.000', elevation: 0 },
  tolerance: { areaPct: 5, heightPct: 5, coveragePct: 5, elevationMm: 50 },
  blocks: [
    {
      id: 'b1',
      name: '观众厅',
      floors: [
        {
          level: '±0.000',
          heightMm: 6000,
          components: [{ id: 'c1', type: 'wall', qty: 4 }],
        },
      ],
    },
  ],
};

const WITHOUT_VERSION = {
  projectId: VALID.projectId,
  units: VALID.units,
  datum: VALID.datum,
  tolerance: VALID.tolerance,
  blocks: VALID.blocks,
};

function writeFixture(name: string, value: unknown): string {
  const file = join(TMP_DIR, name);
  writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
  return file;
}

/** --check 是静默闸门：状态只走退出码与 stderr，stdout 留空。 */
function runCheck(file: string) {
  return spawnSync(process.execPath, [SCRIPT, file, '--check'], { encoding: 'utf8' });
}

describe('deepen-export --check', () => {
  it('合法 JSON：退出码 0', () => {
    const res = runCheck(writeFixture('valid.json', VALID));
    expect(res.status, `stdout=${res.stdout}\nstderr=${res.stderr}`).toBe(0);
    expect(res.stdout).toBe('');
  });

  it('缺 version：退出码非 0，stderr 指到 version', () => {
    const res = runCheck(writeFixture('no-version.json', WITHOUT_VERSION));
    expect(res.status, `stderr=${res.stderr}`).not.toBe(0);
    expect(res.stderr).toContain('version');
  });
});
