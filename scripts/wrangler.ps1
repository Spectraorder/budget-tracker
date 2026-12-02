# Runs Cloudflare's wrangler using the Node.js that uv manages (nothing installed system-wide).
# Examples:  .\scripts\wrangler.ps1 login
#            .\scripts\wrangler.ps1 deploy
Set-Location (Split-Path $PSScriptRoot -Parent)
uv tool run --from nodejs-wheel npx wrangler @args
