// 第三期纸巾 IP 课 · Token 榜：全部规矩都在这里。从大冰「九炼成钢」排行榜砍出来的，只留 Token：
// 学员电脑每半小时用 ccusage 读本机账本 → POST /api/usage → 按「学员、日期、工具、设备」存 → /api/board 出榜。
// 只算 Codex、反重力、Gemini 命令行、Grok 命令行、Grok Bot（周额度折算），Claude 一律不算（小陈 12-17 定）。

// 营期：只算这几天之间的用量（北京时间，含两头）。改了重新 wrangler deploy 就生效
export const CONF = { name: '第三期纸巾 IP 课 · Token 榜', start: '2026-12-17', end: '2027-01-07' };
// 营期结束这么多天以后，学员电脑下一次上报时自己卸掉（Mac 取到的上报做法变成卸载；Windows 脚本里写死了同一个日子）
const UNINSTALL_AFTER_DAYS = 3;
// bin/ 里 ccusage 小程序的版本：换了小程序就改这个，Mac 下一次上报时自己重下
const BIN_VER = '20.1.2';
const TOOLS = { codex: 'Codex', antigravity: '反重力', gemini: 'Gemini 命令行', grok: 'Grok 命令行', grokbot: 'Grok Bot' };
// Grok Bot 桌面版不留 Token 账，只存「本周额度用了百分之几」：按会员档折成 Premium 档，1 个百分点算 GB 万 Token（大冰那边用小陈电脑估的 6.5）
const GB = 6.5, GB_TIER = { plus: 1, premium: 4, super: 15, ultra: 50 };

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS students(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, code TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1, ts INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS usage(sid INTEGER NOT NULL, date TEXT NOT NULL, tool TEXT NOT NULL, device TEXT NOT NULL, tokens INTEGER NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY(sid,date,tool,device))',
  'CREATE TABLE IF NOT EXISTS devices(sid INTEGER NOT NULL, device TEXT NOT NULL, tool TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, os TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY(sid,device,tool))',
  'CREATE TABLE IF NOT EXISTS gb_last(sid INTEGER NOT NULL, acct TEXT NOT NULL, pct REAL NOT NULL, reset INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(sid,acct))',
];

class Bad extends Error { constructor(m, s = 400) { super(m); this.status = s; } }
const bad = (m, s) => { throw new Bad(m, s); };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, x-key', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS } });
const text = (status, body) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const bjDate = (ms = Date.now()) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10); // 北京时间的日期 YYYY-MM-DD
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const inCamp = d => d >= CONF.start && d <= CONF.end;
const cleanName = s => String(s || '').replace(/[^\p{L}\p{N}·._-]/gu, '').slice(0, 20); // 名字会被拼进安装脚本，只留文字和数字

// ccusage --json 的输出 → [[日期, 新输入+输出]]。有按模型的明细就剔掉名字里带 claude 的
function parseUsage(j) {
  const io = m => (+m.inputTokens || 0) + (+m.outputTokens || 0);
  return (Array.isArray(j.daily) ? j.daily : []).map(d => {
    const ms = Array.isArray(d.modelBreakdowns) ? d.modelBreakdowns.map(m => [m.modelName, m]) : d.models && typeof d.models === 'object' && !Array.isArray(d.models) ? Object.entries(d.models) : [];
    return [String(d.date || ''), ms.length ? ms.filter(([n]) => !/claude/i.test(String(n))).reduce((a, [, m]) => a + io(m), 0) : io(d)];
  });
}

async function readText(req, max) {
  if ((+req.headers.get('content-length') || 0) > max) bad('内容太长', 413);
  const t = await req.text();
  if (t.length > max) bad('内容太长', 413);
  return t;
}

// o.db = { all(sql,...args) → 行数组, run(sql,...args), tx(fn) }；o.env 里要有 ADMIN_KEY；o.tpl(名字) 取安装脚本模板
export function createApp(o) {
  const { env } = o;
  for (const s of SCHEMA) o.db.run(s);
  const all = (s, ...a) => o.db.all(s, ...a), get = (s, ...a) => all(s, ...a)[0];
  let board = null; // 榜单算好了存着，库里有东西变了才扔掉重算（页面每分钟来取一次，不能每次都把整张表读一遍）
  const run = (s, ...a) => { board = null; o.db.run(s, ...a); };

  // usage 表求和：Grok Bot 存的是 Premium 档周额度的百万分之几，乘 GB 是 Token；报过 Grok Bot 的人 Grok 命令行不再另算（同一份额度）
  const TOK = `SUM(CASE WHEN tool='grokbot' THEN tokens*${GB} WHEN tool='grok' AND sid IN (SELECT sid FROM gb_last) THEN 0 ELSE tokens END)`;

  function buildBoard() {
    const stu = all('SELECT id,name FROM students WHERE active=1 ORDER BY id');
    const rows = new Map(stu.map(s => [s.id, { name: s.name, total: 0, days: {}, tools: {} }]));
    for (const r of all(`SELECT sid,date,tool,${TOK} t FROM usage WHERE date>=? AND date<=? GROUP BY sid,date,tool`, CONF.start, CONF.end)) {
      const x = rows.get(r.sid); if (!x || !r.t) continue;
      const t = Math.round(r.t);
      x.total += t; x.days[r.date] = (x.days[r.date] || 0) + t;
      const k = r.tool === 'grokbot' ? 'grok' : r.tool; x.tools[k] = (x.tools[k] || 0) + t;
    }
    const last = all('SELECT MAX(ts) t FROM devices')[0]?.t || 0;
    return { ...CONF, today: bjDate(), updated: last, tools: { codex: 'Codex', antigravity: '反重力', gemini: 'Gemini', grok: 'Grok' }, rows: [...rows.values()] };
  }

  async function usage(req, q) {
    const s = get('SELECT * FROM students WHERE code=? AND active=1', q('code')) || bad('上报码不对，找老师重新拿安装命令', 401);
    const tool = q('tool'), device = q('device').replace(/[^\w.-]/g, '').slice(0, 40) || 'unknown', sys = q('os').replace(/[^\w.-]/g, '').slice(0, 20);
    if (!TOOLS[tool]) bad('不认识的工具');
    // 一个人最多认 4 台电脑：上报码在学员手里，防止拿它冒充一堆新设备刷数
    if (!get('SELECT 1 FROM devices WHERE sid=? AND device=?', s.id, device) && get('SELECT COUNT(DISTINCT device) n FROM devices WHERE sid=?', s.id).n >= 4) bad('这个人已经有 4 台电脑在报了，找老师', 403);
    const raw = await readText(req, 3e6);
    let status = 'missing', detail = '', sum = 0, n = 0;
    if (tool === 'grokbot' && q('found') !== '0') {
      // 和这个账号上一次的读数比：同一周涨了多少、换了一周从 0 算起，涨的记到读数那天。
      // 第一次读到：这一周是营期开始以后才开始的，整个算上；营期前就开始了的只当起点（分不清哪些是营期前用的）
      let u = null; try { const r = JSON.parse(raw).value.reading; u = { pct: +r.usage.percentUsed, reset: +r.usage.nextResetMs, at: +r.readAtMs, plan: String(r.usage.unifiedPlanName || '').toLowerCase() }; } catch (_) {}
      const tier = GB_TIER[u?.plan] || 4, planName = GB_TIER[u?.plan] ? u.plan[0].toUpperCase() + u.plan.slice(1) : 'Premium（没读出档位）';
      const acct = 'gb-' + q('acct').replace(/[^\w]/g, '').slice(0, 16);
      if (!u || ![u.pct, u.reset, u.at].every(Number.isFinite) || u.pct < 0 || u.pct > 100 || (!get("SELECT 1 FROM gb_last WHERE sid=? AND acct=?", s.id, acct) && get("SELECT COUNT(*) n FROM gb_last WHERE sid=?", s.id).n >= 3)) { status = 'error'; detail = 'Grok Bot 的额度记录读不出来'; }
      else {
        const last = get('SELECT * FROM gb_last WHERE sid=? AND acct=?', s.id, acct);
        if (!last || u.at > last.at) {
          const startAt = Date.parse(CONF.start + 'T00:00:00+08:00');
          const inc = !last ? (u.reset - 7 * 864e5 >= startAt ? u.pct : 0) : u.reset > last.reset + 3600e3 ? u.pct : Math.max(0, u.pct - last.pct);
          const d = bjDate(u.at);
          o.db.tx(() => {
            if (inc > 0 && inCamp(d)) run('INSERT INTO usage(sid,date,tool,device,tokens,ts) VALUES(?,?,?,?,?,?) ON CONFLICT(sid,date,tool,device) DO UPDATE SET tokens=usage.tokens+excluded.tokens, ts=excluded.ts', s.id, d, 'grokbot', acct, Math.round(inc * 1e4 * tier / 4), Date.now());
            run('INSERT INTO gb_last(sid,acct,pct,reset,at) VALUES(?,?,?,?,?) ON CONFLICT(sid,acct) DO UPDATE SET pct=excluded.pct, reset=excluded.reset, at=excluded.at', s.id, acct, u.pct, u.reset, u.at);
          });
        }
        sum = get("SELECT COALESCE(SUM(tokens),0) t FROM usage WHERE sid=? AND tool='grokbot'", s.id).t;
        status = sum > 0 ? 'ok' : 'zero'; detail = `${planName} 档，本周额度用了 ${u.pct.toFixed(1)}%`;
      }
    } else if (q('found') !== '0') {
      let j = null; try { j = JSON.parse(raw); } catch (_) {}
      if (!j || !Array.isArray(j.daily)) { status = 'error'; detail = ('退出码 ' + (q('rc') || '?') + '：' + raw).slice(0, 300); }
      else {
        o.db.tx(() => parseUsage(j).forEach(([date, tokens]) => {
          const m = date.match(/^(\d{4})-?(\d{2})-?(\d{2})/); if (!m) return;
          const d = `${m[1]}-${m[2]}-${m[3]}`; if (!inCamp(d)) return;
          tokens = Math.max(0, Math.round(tokens));
          const old = get('SELECT tokens FROM usage WHERE sid=? AND date=? AND tool=? AND device=?', s.id, d, tool, device);
          if (!old || old.tokens !== tokens) run('INSERT INTO usage(sid,date,tool,device,tokens,ts) VALUES(?,?,?,?,?,?) ON CONFLICT(sid,date,tool,device) DO UPDATE SET tokens=excluded.tokens, ts=excluded.ts', s.id, d, tool, device, tokens, Date.now());
          sum += tokens; n++;
        }));
        status = sum > 0 ? 'ok' : 'zero';
      }
    }
    o.db.run('INSERT INTO devices(sid,device,tool,status,detail,os,ts) VALUES(?,?,?,?,?,?,?) ON CONFLICT(sid,device,tool) DO UPDATE SET status=excluded.status, detail=excluded.detail, os=excluded.os, ts=excluded.ts', s.id, device, tool, status, detail, sys, Date.now());
    if (board) board.updated = Date.now();
    const name = TOOLS[tool];
    if (tool === 'grokbot' && (status === 'ok' || status === 'zero')) return json(200, { ok: true, status, msg: `${s.name} · Grok Bot：${detail}，营期里约 ${(sum / 1e4 * GB).toFixed(1)} 万 Token` });
    return json(200, { ok: true, status, msg: `${s.name} · ${name}：` + ({ ok: `读到 ${n} 天，共 ${(sum / 1e4).toFixed(1)} 万`, zero: '连上了，营期里用量是 0', missing: '这台电脑上没找到它的账本（没装或没用过）', error: '账本读不出来，告诉老师' })[status] });
  }

  // 老师页用：名单、每人的安装命令要的码、每台电脑最近一次上报
  function teacher(p, body) {
    if (p === 'list') {
      const tot = new Map(all(`SELECT sid,${TOK} t FROM usage WHERE date>=? AND date<=? GROUP BY sid`, CONF.start, CONF.end).map(r => [r.sid, Math.round(r.t || 0)]));
      const dev = all('SELECT * FROM devices ORDER BY ts DESC');
      return json(200, { ...CONF, students: all('SELECT id,name,code,active FROM students ORDER BY id').map(s => ({ ...s, total: tot.get(s.id) || 0, devices: dev.filter(d => d.sid === s.id).map(({ sid, ...d }) => d) })) });
    }
    if (p === 'add') {
      const names = [...new Set(String(body.names || '').split(/[\n,，、\s]+/).map(cleanName).filter(Boolean))];
      if (!names.length) bad('没有名字');
      let added = 0;
      o.db.tx(() => { for (const n of names) {
        const s = get('SELECT * FROM students WHERE name=?', n);
        if (s) { if (!s.active) { run('UPDATE students SET active=1 WHERE id=?', s.id); added++; } }
        else { run('INSERT INTO students(name,code,ts) VALUES(?,?,?)', n, newCode(), Date.now()); added++; }
      } });
      return json(200, { ok: true, msg: `加了 ${added} 个人，${names.length - added} 个本来就在` });
    }
    if (p === 'remove') { run('UPDATE students SET active=0 WHERE id=?', +body.id); return json(200, { ok: true }); }
    if (p === 'rename') {
      const n = cleanName(body.name) || bad('名字不对');
      if (get('SELECT id FROM students WHERE name=? AND id<>?', n, +body.id)) bad('已经有人叫这个名字');
      run('UPDATE students SET name=? WHERE id=?', n, +body.id); return json(200, { ok: true });
    }
    bad('没有这个操作', 404);
  }

  // /i/<码> Mac 安装，/i/<码>.ps1 Windows 安装，/i/<码>.run Mac 每半小时上报前来取的「上报做法」（营期结束几天后变成卸载）
  function installer(req, name) {
    const ps = name.endsWith('.ps1'), isRun = name.endsWith('.run'), code = name.replace(/\.(ps1|run)$/, '');
    const s = get('SELECT name FROM students WHERE code=? AND active=1', code);
    if (!s) return text(404, ps ? 'Write-Host "安装码不对，找老师重新拿命令"' : 'echo "安装码不对，找老师重新拿命令"');
    const stop = addDays(CONF.end, UNINSTALL_AFTER_DAYS);
    const tpl = ps ? 'install.ps1' : isRun ? (bjDate() > stop ? 'uninstall.sh' : 'report.sh') : 'install.sh';
    const host = env.PUBLIC_URL || new URL(req.url).origin;
    const fill = t => t.replaceAll('__HOST__', host).replaceAll('__CODE__', code).replaceAll('__SINCE__', CONF.start.replace(/-/g, ''))
      .replaceAll('__STOP__', stop.replace(/-/g, '')).replaceAll('__BINVER__', BIN_VER).replaceAll('__NAME__', cleanName(s.name));
    return text(200, (ps ? '\ufeff' : '') + fill(o.tpl(tpl)));
  }

  return {
    async handle(req) {
      const u = new URL(req.url), p = u.pathname, q = k => u.searchParams.get(k) || '';
      try {
        if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
        if (p.startsWith('/i/')) return installer(req, decodeURIComponent(p.slice(3)));
        if (p === '/api/usage' && req.method === 'POST') return await usage(req, q);
        if (p === '/api/board') return json(200, board || (board = buildBoard()));
        if (p.startsWith('/api/t/')) {
          if (!env.ADMIN_KEY || req.headers.get('x-key') !== env.ADMIN_KEY) bad('口令不对', 401);
          let body = {}; if (req.method === 'POST') { try { body = JSON.parse(await readText(req, 2e5) || '{}'); } catch { bad('格式不对'); } }
          return teacher(p.slice(7), body);
        }
        return text(404, '没有这个页面');
      } catch (e) {
        if (!e.status) console.error(e);
        return json(e.status || 500, { error: e.status ? e.message : '服务器出错了' });
      }
    },
  };
}
