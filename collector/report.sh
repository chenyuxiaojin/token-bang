#!/bin/bash
# 且曼 Token 榜 · Token 上报的做法（Mac）。学员电脑上的 report.sh 每半小时先来网站取这一份再跑，所以改这里（加减应用、换小程序）不用到电脑上重装。
# 网站把个人码、地址、营期开始日期、小程序版本填进来，从 /i/<个人码>.run 发出。只读 Codex、反重力、Gemini 命令行、Grok 命令行的用量和 Grok Bot 的周额度百分比，不碰 Claude，不读聊天内容。
HOST="__HOST__"; CODE="__CODE__"; SINCE="__SINCE__"; DIR="$HOME/.qm-token"; BINVER="__BINVER__"
# 读用量的小程序换了版本（网站上 BIN_VER 变了）就重下一份：先下压过的，连不上就绕开代理再下；下不下来照旧用旧的
if [ "$(cat "$DIR/ccusage.ver" 2>/dev/null)" != "$BINVER" ]; then
  if [ "$(uname -m)" = "arm64" ]; then BIN=ccusage-darwin-arm64; else BIN=ccusage-darwin-x64; fi
  for NP in 0 1; do
    if [ $NP = 1 ]; then X=(--noproxy '*'); else X=(); fi
    if curl -fsSL "${X[@]}" --connect-timeout 20 -m 600 "$HOST/bin/$BIN.gz" -o "$DIR/ccusage.gz" && gunzip -c "$DIR/ccusage.gz" > "$DIR/ccusage.new" && chmod +x "$DIR/ccusage.new"; then
      mv -f "$DIR/ccusage.new" "$DIR/ccusage"; echo "$BINVER" > "$DIR/ccusage.ver"; break; fi
  done
  rm -f "$DIR/ccusage.gz" "$DIR/ccusage.new"
fi
# 发一条上报；照这台电脑的设置发不出去（比如终端里设了代理、代理又关了），就绕开代理直连再发一次
post() { local o; o=$(curl -sS -m 40 -X POST "$@" 2>&1) && { echo "$o"; return 0; }; curl -sS -m 40 --noproxy '*' -X POST "$@" 2>&1; }
DEV="mac-$( (ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | grep IOPlatformUUID || hostname) | shasum | cut -c1-8)"
for TOOL in codex antigravity gemini grok; do
  FOUND=1; RC=0; : > "$DIR/$TOOL.json"
  case $TOOL in
    codex) [ -d "${CODEX_HOME:-$HOME/.codex}" ] || FOUND=0 ;;
    antigravity) ls -d "$HOME"/.gemini/antigravity* "$HOME/.config/antigravity" 2>/dev/null | grep -q . || FOUND=0 ;;
    gemini) [ -d "${GEMINI_DATA_DIR:-$HOME/.gemini/tmp}" ] || FOUND=0 ;;
    grok) [ -d "${GROK_HOME:-$HOME/.grok}/sessions" ] || FOUND=0 ;;
  esac
  if [ $FOUND = 1 ]; then
    DO_NOT_TRACK=1 "$DIR/ccusage" $TOOL daily --json --offline --no-cost --timezone Asia/Shanghai --since "$SINCE" > "$DIR/$TOOL.json" 2> "$DIR/$TOOL.err"; RC=$?
    [ -s "$DIR/$TOOL.json" ] || cp "$DIR/$TOOL.err" "$DIR/$TOOL.json"
  fi
  OUT=$(post "$HOST/api/usage?code=$CODE&tool=$TOOL&device=$DEV&os=mac&found=$FOUND&rc=$RC" -H 'content-type: application/json' --data-binary "@$DIR/$TOOL.json" 2>&1) || OUT="连不上服务器：${OUT}"
  echo "$(date '+%m-%d %H:%M') $OUT" | tee -a "$DIR/report.log"
done
# Grok Bot 桌面版：本机只有「本周额度用了百分之几」这一小份记录（几百字节，不含聊天内容），每个账号一份，原样发给排行榜
GB="$HOME/Library/Application Support/Grok Bot/sand-client-persistence"; GF=""
[ -d "$GB" ] && GF=$(grep -l '"percentUsed"' "$GB"/*.blob 2>/dev/null)
if [ -z "$GF" ]; then
  OUT=$(post "$HOST/api/usage?code=$CODE&tool=grokbot&device=$DEV&os=mac&found=0&rc=0" -H 'content-type: application/json' --data-binary '' 2>&1) || OUT="连不上服务器：${OUT}"
  echo "$(date '+%m-%d %H:%M') $OUT" | tee -a "$DIR/report.log"
else
  echo "$GF" | while IFS= read -r F; do
    [ "$(wc -c < "$F")" -lt 8000 ] || continue
    ACCT=$(basename "$F" | shasum | cut -c1-10)
    OUT=$(post "$HOST/api/usage?code=$CODE&tool=grokbot&device=$DEV&acct=$ACCT&os=mac&found=1&rc=0" -H 'content-type: application/json' --data-binary "@$F" 2>&1) || OUT="连不上服务器：${OUT}"
    echo "$(date '+%m-%d %H:%M') $OUT" | tee -a "$DIR/report.log"
  done
fi
tail -n 200 "$DIR/report.log" > "$DIR/report.log.tmp" 2>/dev/null && mv -f "$DIR/report.log.tmp" "$DIR/report.log"
