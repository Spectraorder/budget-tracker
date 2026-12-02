# Renders the app icon (public/icons/icon.svg) as PNGs for iPhone and the web manifest.
# Keep the shapes here in sync with icon.svg. Run: powershell -File scripts\make-icons.ps1
Add-Type -AssemblyName System.Drawing
$out = Join-Path $PSScriptRoot '..\public\icons'

function New-RoundRect([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = [Math]::Min($r * 2, [Math]::Min($w, $h))
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function Write-Icon([int]$size, [string]$name, [bool]$rounded) {
  $s = $size / 512.0
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  $blue = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 0x2f, 0x5b, 0xd3))
  # iOS rounds the corners itself, so the apple-touch icon is a full square
  if ($rounded) { $g.FillPath($blue, (New-RoundRect 0 0 $size $size (112 * $s))) } else { $g.FillRectangle($blue, 0, 0, $size, $size) }
  $coral = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 0xff, 0x8f, 0x7a))
  $g.FillPath($coral, (New-RoundRect (126 * $s) (96 * $s) (20 * $s) (320 * $s) (10 * $s)))
  foreach ($line in @(@(168, 196, 255), @(242, 196, 209), @(316, 116, 163))) {
    $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb($line[2], 255, 255, 255))
    $g.FillPath($white, (New-RoundRect (190 * $s) ($line[0] * $s) ($line[1] * $s) (28 * $s) (14 * $s)))
  }
  $bmp.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

Write-Icon 180 'apple-touch-icon.png' $false
Write-Icon 192 'icon-192.png' $true
Write-Icon 512 'icon-512.png' $true
Write-Output 'Icons written'
