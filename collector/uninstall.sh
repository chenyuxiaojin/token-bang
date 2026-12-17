#!/bin/bash
# 且曼 Token 榜营期结束几天后，学员电脑每半小时来取的「上报做法」换成这一份：把自己卸干净
PL="$HOME/Library/LaunchAgents/com.qieman.token.plist"
rm -rf "$HOME/.qm-token"
rm -f "$PL"
launchctl remove com.qieman.token 2>/dev/null
exit 0
