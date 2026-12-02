# Starts the card-link test at http://localhost:8000 using uv's Python.
# uv's Python lives outside AppData so it works from any terminal (including the Claude app).
$env:UV_PYTHON_INSTALL_DIR = "$HOME\.uv-python"
Set-Location $PSScriptRoot
uv run plaid-test/server.py
