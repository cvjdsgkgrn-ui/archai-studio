// 出包后核对 Windows 包里的 exe 真是 x64。
// 在 Apple Silicon 上不写 --x64，electron-builder 会静默出 arm64 包：
// 装得上、却跑不起来（用户那台机器上装完目录里只剩卸载器）。
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'dist';
const hits = [];

function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === 'ArchAI Studio.exe') hits.push(p);
  }
}

// 只认 PE 头；Mach-O 因为没有 PE 签名会返回 null。
function machineOf(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(4096);
  const n = fs.readSync(fd, head, 0, head.length, 0);
  fs.closeSync(fd);
  if (n < 0x40) return null;
  const pe = head.readUInt32LE(0x3c);
  if (pe + 6 > n || head.toString('latin1', pe, pe + 4) !== 'PE\0\0') return null;
  return head.readUInt16LE(pe + 4);
}

if (!fs.existsSync(dir)) {
  console.error(`没有 ${dir}，先出包。`);
  process.exit(1);
}
walk(dir);

if (hits.length === 0) {
  console.error(`${dir} 里没找到 Windows 包。`);
  process.exit(1);
}

let bad = 0;
for (const file of hits) {
  const machine = machineOf(file);
  const ok = machine === 0x8664;
  const hex = machine === null ? '?' : '0x' + machine.toString(16);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${file} machine=${hex}`);
  if (!ok) bad++;
}

if (bad) {
  console.error('\n不是 x64。重出：npm run dist:win（脚本里已带 --x64）。');
  process.exit(1);
}
