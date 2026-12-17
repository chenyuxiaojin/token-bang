# Token 排行榜（第三期纸巾 IP 课）

2026-12-17 小陈要的：把大冰小屋排行榜里的 Token 计算给第三期学员装上，只排名、不加分，算 12-17 到 2027-01-07。Claude 的用量不算（小陈定）。从大冰 `~/项目/大冰/第二期/2-排行榜/1125-学员排行榜/` 砍出来，只留 Token，签到、飞书打分、口令分级都没要。

## 地址

- 榜单：https://chenyuxiaojin.github.io/token-bang/ （GitHub Pages 发 `docs/`，页面去 bang.xiaochens.com 取数）。备用 https://bang.xiaochens.com/ ，是同一份页面
- 老师页：https://bang.xiaochens.com/teacher.html?key=<口令>，口令在 `data/key.txt`（不进 git），Cloudflare 上是 secret `ADMIN_KEY`。在这里加人、移人、复制每个人的安装命令、看谁的电脑报上来了
- 收数：Cloudflare Worker `qieman-token-bang`，小陈的账号，免费版，数据在一个自带 SQLite 的 Durable Object 里。挂在 `bang.xiaochens.com` 是因为 `workers.dev` 在国内常打不开

## 怎么算

- 学员电脑每半小时跑一次 ccusage，读 Codex、反重力、Gemini 命令行、Grok 命令行，再加 Grok Bot 桌面版按周额度折算（1 个 Premium 百分点 = 6.5 万，大冰那边估的）。只算新输入 + 输出，模型名带 claude 的剔掉
- 按「学员、日期、工具、设备」覆盖存，再相加。营期 `app.mjs` 顶上的 `CONF`，改了重新发布
- 营期结束 3 天后（2027-01-10 以后），Mac 下一次上报取到的是 `collector/uninstall.sh`，自己卸干净；Windows 脚本里写死了同一天自己删任务

## 发布

```bash
npx wrangler deploy          # 改了 app.mjs / collector / docs / public 都走这个（会先跑 cf/build.mjs）
git push                     # docs/ 改了还要推一次，GitHub Pages 才更新
npx wrangler dev --port 8799 # 本机试，口令读 .dev.vars
```

`bin/` 里是 ccusage 20.1.2 四个平台的小程序（不进 git），从大冰排行榜的 `bin/` 拷来。

## 已验 / 没验

- Mac：12-17 在小陈电脑上对线上实装过一次：装、首报、每半小时任务、到期自卸都通。装完以后测试学员已移出名单
- Windows：脚本照大冰的老做法改名，**没在真机上跑过**（大冰那边也没验）。有 Windows 学员先找一台试
- 学员电脑开着代理、代理又关了时，脚本会绕开代理再发一次（大冰那边的做法）
