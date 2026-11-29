@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
title AI 缺口挖掘助手

where node >nul 2>nul
if errorlevel 1 (
  echo [E_NODE_MISSING] 未检测到 Node.js。本工具需要 Node.js 24 或更高版本。
  echo 安装地址：https://nodejs.org/zh-cn
  echo 安装完成后重新双击 启动.bat。
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%a in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%a"
if not defined NODE_MAJOR set "NODE_MAJOR=0"
if !NODE_MAJOR! LSS 24 (
  echo [E_NODE_MISSING] 需要 Node.js 24 或更高版本，当前主版本为 !NODE_MAJOR!。
  echo 请安装 Node.js 24 后重新双击 启动.bat。
  pause
  exit /b 1
)

set "NEED_INSTALL=0"
if not exist "node_modules\busboy\package.json" set "NEED_INSTALL=1"
if not exist "node_modules\pdfjs-dist\package.json" set "NEED_INSTALL=1"
if "!NEED_INSTALL!"=="1" (
  echo 未检测到运行依赖，正在执行 npm install（需要网络）...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [E_NPM_INSTALL] 依赖安装失败。
    echo 请检查网络后重试；离线环境可先在别的电脑执行 npm install，再把 node_modules 目录一并复制过来。
    pause
    exit /b 1
  )
)

set "ALREADY=0"
if exist "data\url.txt" (
  powershell -NoProfile -Command "$u=(Get-Content -Raw 'data\url.txt').Trim(); try { $r=Invoke-WebRequest -UseBasicParsing -Uri ($u + '/api/health') -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
  if not errorlevel 1 set "ALREADY=1"
)
if "!ALREADY!"=="1" (
  set /p AGM_URL=<"data\url.txt"
  echo [E_INSTANCE] 已有实例在运行：!AGM_URL!
  echo 正在打开已有实例，不重复启动第二个服务。
  powershell -NoProfile -Command "Start-Process '!AGM_URL!'"
  exit /b 0
)

del /q "data\startup-error.txt" 2>nul
node server.js

echo.
if exist "data\startup-error.txt" (
  echo ---------------- 启动失败 ----------------
  type "data\startup-error.txt"
  echo.
  echo 请按上方错误码处理后重新双击 启动.bat。
)
echo 服务已停止。按任意键关闭窗口。
pause
exit /b 0
