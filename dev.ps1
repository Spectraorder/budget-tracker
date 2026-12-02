# Runs the app locally at http://127.0.0.1:8787 (uses .dev.vars for secrets, local database).
Set-Location $PSScriptRoot
if (-not (Test-Path node_modules)) { uv tool run --from nodejs-wheel npm install --no-fund --no-audit }
uv tool run --from nodejs-wheel npx wrangler dev --port 8787 --ip 127.0.0.1
