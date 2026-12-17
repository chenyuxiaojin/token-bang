# 且曼 Token 榜 · Token 自动上报（Windows）。老师在学员电脑的 PowerShell 里贴一行命令就会跑到这里。
# 做三件事：放好读账本的小程序 → 写好上报脚本 → 设成每半小时自动报一次。只读 Codex、反重力、Gemini 命令行、Grok 命令行，不碰 Claude。
$ErrorActionPreference = 'Stop'
$H = '__HOST__'; $C = '__CODE__'; $S = '__SINCE__'
$D = Join-Path $env:USERPROFILE '.qm-token'
New-Item -ItemType Directory -Force -Path $D | Out-Null
Write-Host '正在给 __NAME__ 的电脑装 Token 自动上报…'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$a = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
try { Invoke-WebRequest -UseBasicParsing -Uri "$H/bin/ccusage-win32-$a.exe" -OutFile (Join-Path $D 'ccusage.exe') }
catch { Write-Host "✗ 下载失败：连不上 ${H} ，检查网络后重贴一次这行命令"; return }

$report = @'
$H = '__HOST__'; $C = '__CODE__'; $S = '__SINCE__'
$D = Join-Path $env:USERPROFILE '.qm-token'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$env:DO_NOT_TRACK = '1'
# 营期结束几天后自己卸掉：删掉定时任务和这个文件夹
if ((Get-Date).ToString('yyyyMMdd') -gt '__STOP__') { schtasks /Delete /F /TN QiemanTokenReport 2>$null | Out-Null; Remove-Item -Recurse -Force $D -ErrorAction SilentlyContinue; return }
$id = try { (Get-CimInstance Win32_ComputerSystemProduct).UUID } catch { $env:COMPUTERNAME }
$sha = [Security.Cryptography.SHA1]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes([string]$id))
$dev = 'win-' + (-join ($sha[0..3] | ForEach-Object { $_.ToString('x2') }))
foreach ($tool in 'codex', 'antigravity', 'gemini', 'grok') {
  $out = Join-Path $D "$tool.json"; $err = Join-Path $D "$tool.err"; $found = 1; $rc = 0
  Set-Content -Path $out -Value '' -Encoding ascii
  if ($tool -eq 'codex') { $home2 = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }; if (-not (Test-Path $home2)) { $found = 0 } }
  elseif ($tool -eq 'antigravity') { if (-not (Get-ChildItem -Path (Join-Path $env:USERPROFILE '.gemini') -Filter 'antigravity*' -Directory -ErrorAction SilentlyContinue)) { $found = 0 } }
  elseif ($tool -eq 'gemini') { $g = if ($env:GEMINI_DATA_DIR) { $env:GEMINI_DATA_DIR } else { Join-Path $env:USERPROFILE '.gemini\tmp' }; if (-not (Test-Path $g)) { $found = 0 } }
  else { $g = if ($env:GROK_HOME) { $env:GROK_HOME } else { Join-Path $env:USERPROFILE '.grok' }; if (-not (Test-Path (Join-Path $g 'sessions'))) { $found = 0 } }
  if ($found -eq 1) {
    # 用 cmd 来重定向，保证写出来的是原样的 UTF-8，PowerShell 自己重定向会改编码
    cmd /c "`"$D\ccusage.exe`" $tool daily --json --offline --no-cost --timezone Asia/Shanghai --since $S > `"$out`" 2> `"$err`""
    $rc = $LASTEXITCODE
    if ((Get-Item $out).Length -eq 0) { Copy-Item $err $out -Force }
  }
  try {
    $r = Invoke-RestMethod -Method Post -Uri "$H/api/usage?code=$C&tool=$tool&device=$dev&os=win&found=$found&rc=$rc" -ContentType 'application/json' -InFile $out -TimeoutSec 40
    $msg = $r.msg
  } catch { $msg = "连不上服务器：$($_.Exception.Message)" }
  $line = (Get-Date -Format 'MM-dd HH:mm') + ' ' + $msg
  Add-Content -Path (Join-Path $D 'report.log') -Value $line -Encoding utf8
  Write-Output $msg
}
'@
$report = $report.Replace('__HOST__', $H).Replace('__CODE__', $C).Replace('__SINCE__', $S)
$rp = Join-Path $D 'report.ps1'
[IO.File]::WriteAllText($rp, $report, (New-Object Text.UTF8Encoding $true))

$tr = "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$rp`""
$auto = '已设成每半小时自动上报'
try { schtasks /Create /F /SC MINUTE /MO 30 /TN 'QiemanTokenReport' /TR $tr | Out-Null; if ($LASTEXITCODE -ne 0) { throw 'schtasks' } }
catch { $auto = '✗ 自动上报没设上，告诉老师' }

Write-Host '—— 先报一次试试 ——'
try { & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $rp | ForEach-Object { Write-Host "  $_" } } catch { Write-Host "  ✗ 试报失败：$($_.Exception.Message)" }
Write-Host "—— ${auto}。装好了，这个窗口可以关掉。——"
Write-Host "（以后想不要了：schtasks /Delete /F /TN QiemanTokenReport ，再删掉 ${D} 这个文件夹）"
