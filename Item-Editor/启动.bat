@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=8787
where python >nul 2>nul
if errorlevel 1 goto nopython
echo 正在启动「口袋修仙 · 道具编辑器」：http://127.0.0.1:%PORT%/
echo 关闭此窗口即可停止本地服务。
start "" "http://127.0.0.1:%PORT%/"
python -m http.server %PORT% --bind 127.0.0.1
goto :eof

:nopython
echo 未检测到 Python，尝试直接打开 index.html（部分功能如保存到 Mod 目录可能不可用）。
start "" "%~dp0index.html"
pause
