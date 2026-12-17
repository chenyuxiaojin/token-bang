// Cloudflare 外壳：数据库是一个自带 SQLite 的 Durable Object（全站只有一个，名字叫 main），规矩全在 ../app.mjs。
// /api/… 和 /i/… 进程序，其余（榜单页、老师页、小程序）按静态文件直接发
import { DurableObject } from 'cloudflare:workers';
import { createApp } from '../app.mjs';
import SH from '../collector/install.sh';
import PS from '../collector/install.ps1';
import RUN from '../collector/report.sh';
import UN from '../collector/uninstall.sh';

const TPL = { 'install.sh': SH, 'install.ps1': PS, 'report.sh': RUN, 'uninstall.sh': UN };

export class Bang extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    this.app = createApp({
      db: { all: (s, ...a) => sql.exec(s, ...a).toArray(), run: (s, ...a) => { sql.exec(s, ...a); }, tx: fn => ctx.storage.transactionSync(fn) },
      env,
      tpl: name => TPL[name],
    });
  }
  fetch(req) { return this.app.handle(req); }
}

export default {
  fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (p.startsWith('/api/') || p.startsWith('/i/')) return env.BANG.get(env.BANG.idFromName('main')).fetch(req);
    return env.ASSETS.fetch(req);
  },
};
