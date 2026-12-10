@echo off
REM ship "what changed"  -  get latest from GitHub, build-check, commit everything, push.
REM The host deploys automatically from GitHub after the push. Nothing is pushed if any step fails.
setlocal
cd /d "%~dp0"
if "%~1"=="" (echo Usage: ship "what changed" & exit /b 1)
git pull --rebase --autostash || goto :fail
pushd portal
call npm run check || (popd & goto :fail)
popd
git add -A
git diff --cached --quiet && (echo Nothing to commit. & exit /b 0)
git commit -m "%~1" || goto :fail
git push || goto :fail
echo Shipped. Vercel deploys from GitHub in a minute or two.
exit /b 0
:fail
echo SHIP STOPPED - nothing was pushed. Fix the error above and run it again.
exit /b 1
