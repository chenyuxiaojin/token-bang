// 发布前把静态文件拼进 cf/dist/：docs/（榜单页，GitHub Pages 也发这一份）+ public/（老师页）+ bin/（学员电脑要下的小程序）
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'cf', 'dist');
fs.rmSync(OUT, { recursive: true, force: true });
const copy = (from, to) => {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copy(a, b); else { fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(a, b); }
  }
};
copy(path.join(ROOT, 'docs'), OUT);
copy(path.join(ROOT, 'public'), OUT);
const BIN = ['ccusage-darwin-arm64', 'ccusage-darwin-x64', 'ccusage-win32-x64.exe', 'ccusage-win32-arm64.exe'];
for (const f of BIN) if (!fs.existsSync(path.join(ROOT, 'bin', f))) throw new Error(`bin/${f} 不在：从大冰排行榜的 bin/ 拷过来（不进 git）`);
// Mac 版另备一份 gzip 压过的（6～7M 压到 3M 出头），安装脚本先下这个
for (const f of BIN.slice(0, 2)) {
  const src = path.join(ROOT, 'bin', f), gz = src + '.gz';
  if (!fs.existsSync(gz) || fs.statSync(gz).mtimeMs < fs.statSync(src).mtimeMs) fs.writeFileSync(gz, zlib.gzipSync(fs.readFileSync(src), { level: 9 }));
}
copy(path.join(ROOT, 'bin'), path.join(OUT, 'bin'));
fs.writeFileSync(path.join(OUT, '_headers'), `/*
  Cache-Control: no-cache
/bin/*
  ! Cache-Control
  Cache-Control: public, max-age=3600
`);
console.log('cf/dist 拼好了');
