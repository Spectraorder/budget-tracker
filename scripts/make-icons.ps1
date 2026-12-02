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
  if ($rounded) { $g.FillPath($blue, (New-RoundRect 0 0 $size $size (116 * $s))) } else { $g.FillRectangle($blue, 0, 0, $size, $size) }
  # the ring: radius 128 around the center, 290 degrees, open at the top right
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), (52 * $s)
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
  $g.DrawArc($pen, (128 * $s), (128 * $s), (256 * $s), (256 * $s), -10, 290)
  # the coral dot in the gap
  $coral = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 0xff, 0x8f, 0x7a))
  $g.FillEllipse($coral, (324.51 * $s), (143.49 * $s), (44 * $s), (44 * $s))
  $bmp.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

Write-Icon 180 'apple-touch-icon.png' $false
Write-Icon 192 'icon-192.png' $true
Write-Icon 512 'icon-512.png' $true
Write-Output 'Icons written'
