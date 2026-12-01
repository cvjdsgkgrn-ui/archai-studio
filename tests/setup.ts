// 测试环境隔离：legacy 实现（server/src/**）在模块加载时就会打开 SQLite。
// 不隔离的话，并行 worker 会抢同一个 server/data/archai.sqlite：
//   database is locked -> db.mjs 里的 process.exit(1) -> 整个测试文件直接失败。
//
// 这条不是「让测试变绿」的补丁，而是**保护用户真实数据**：
// 测试永远不该碰 server/data 里那份库。
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), `archai-test-${process.pid}-`));
process.env.ARCHAI_DATA_DIR = dir;
process.env.ARCHAI_DB = path.join(dir, 'test.sqlite');
process.env.ARCHAI_SETTINGS = path.join(dir, 'settings.json');
