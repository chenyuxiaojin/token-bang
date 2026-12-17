#!/bin/bash
# 且曼 Token 榜 · Token 自动上报（Mac）。老师在学员电脑的「终端」里贴一行命令就会跑到这里。
# 做三件事：放好读账本的小程序 → 放一个每次去网站取最新做法的上报脚本（做法本身在 report.sh 模板里）→ 设成每半小时自动报一次。只读 Codex、反重力、Gemini 命令行、Grok 命令行的用量和 Grok Bot 的周额度百分比，不碰 Claude，不读聊天内容。
HOST="__HOST__"; CODE="__CODE__"; SINCE="__SINCE__"
DIR="$HOME/.qm-token"; mkdir -p "$DIR"
echo "正在给 __NAME__ 的电脑装 Token 自动上报…"

if [ "$(uname -m)" = "arm64" ]; then BIN=ccusage-darwin-arm64; else BIN=ccusage-darwin-x64; fi
if ! touch "$DIR/.w" 2>/dev/null; then echo "✗ 装不进去：${DIR} 这个文件夹写不进去（可能以前用 sudo 装过），告诉老师"; exit 1; fi; rm -f "$DIR/.w"
# 小程序压过只有 3M 出头。开不开翻墙、网慢不慢都要下得下来：先从本站下压过的；不行（连不上、或者慢到 30 秒里每秒不到 10K）
# 就去国内 npm 镜像（阿里云 npmmirror，ccusage 官方发的同一个文件）下；再不行绕开终端里设的代理各试一次；最后下本站没压过的原件
get() { curl -fL --progress-bar --connect-timeout 20 --retry 2 --retry-delay 3 --speed-limit 10240 --speed-time 30 -m 600 "$@"; }
gz() { get "$@" "$HOST/bin/$BIN.gz" -o "$DIR/ccusage.gz" && gunzip -c "$DIR/ccusage.gz" > "$DIR/ccusage.new"; }
mirror() { get "$@" "https://registry.npmmirror.com/@ccusage/$BIN/-/$BIN-__BINVER__.tgz" -o "$DIR/ccusage.tgz" && tar -xzOf "$DIR/ccusage.tgz" package/bin/ccusage > "$DIR/ccusage.new" && [ -s "$DIR/ccusage.new" ]; }
echo "正在下载读用量的小程序（3M 左右）…"; OK=0
if gz; then OK=1
else echo "（换国内镜像再试…）"
  if mirror || mirror --noproxy '*'; then OK=1
  else echo "（换一种连法再试…）"
    if gz --noproxy '*' || get "$HOST/bin/$BIN" -o "$DIR/ccusage.new" || get --noproxy '*' "$HOST/bin/$BIN" -o "$DIR/ccusage.new"; then OK=1; fi
  fi
fi
rm -f "$DIR/ccusage.tgz"
rm -f "$DIR/ccusage.gz"
if [ $OK != 1 ]; then echo "✗ 下载失败：连不上 ${HOST}。换个网络（比如手机热点）再重贴一次这行命令；还不行把上面那几行英文拍给老师"; exit 1; fi
mv -f "$DIR/ccusage.new" "$DIR/ccusage"; chmod +x "$DIR/ccusage"; echo "__BINVER__" > "$DIR/ccusage.ver"

# 电脑上只放一个很小的 report.sh：每次先去网站取最新的上报做法（run.sh），取不到就用上次存的那份。以后加应用只改网站，电脑不用重装
cat > "$DIR/report.sh" <<EOS
#!/bin/bash
HOST="$HOST"; CODE="$CODE"; DIR="\$HOME/.qm-token"
EOS
cat >> "$DIR/report.sh" <<'EOS'
f() { curl -fsS -m 60 "$@" "$HOST/i/$CODE.run" -o "$DIR/run.new" 2>/dev/null; }
if { f || f --noproxy '*'; } && head -1 "$DIR/run.new" | grep -q '^#!/bin/bash' && bash -n "$DIR/run.new" 2>/dev/null; then mv -f "$DIR/run.new" "$DIR/run.sh"; else rm -f "$DIR/run.new"; fi
if [ -f "$DIR/run.sh" ]; then exec bash "$DIR/run.sh"; fi
echo "$(date '+%m-%d %H:%M') 连不上服务器，还没取到上报做法" | tee -a "$DIR/report.log"
EOS
chmod +x "$DIR/report.sh"

PL="$HOME/Library/LaunchAgents/com.qieman.token.plist"; mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PL" <<EOS
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.qieman.token</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>$DIR/report.sh</string></array>
<key>StartInterval</key><integer>1800</integer>
<key>RunAtLoad</key><true/>
<key>StandardOutPath</key><string>/dev/null</string>
<key>StandardErrorPath</key><string>/dev/null</string>
</dict></plist>
EOS
launchctl unload "$PL" 2>/dev/null

echo "—— 先报一次试试 ——"
bash "$DIR/report.sh" | sed 's/^[0-9-]* [0-9:]* //; s/.*"msg":"\([^"]*\)".*/  \1/'
# 试报完了再挂后台任务：它一挂上就会自己报一次，和上面那次同时跑会抢同一个文件
launchctl load "$PL" 2>/dev/null && AUTO="已设成每半小时自动上报" || AUTO="✗ 自动上报没设上，告诉老师"
echo "—— ${AUTO}。装好了，这个窗口可以关掉。——"
echo "（以后想不要了，贴这一行：launchctl unload ${PL}; rm -rf ${DIR} ${PL} ）"
