@echo off
rem Weekly AI pass: double-click when you're not gaming. Safe to close at any time.
cd /d "%~dp0"
python weekly_tag.py %*
pause
