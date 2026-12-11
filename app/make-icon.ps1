# Draws Orrery's icon (same shapes as public/icon.svg) and writes a multi-size .ico.
# Usage: powershell -NoProfile -File app/make-icon.ps1 <out.ico>
param([string]$Out = "app/orrery.ico")
Add-Type -AssemblyName System.Drawing

function Draw-Icon([int]$S) {
  $bmp = New-Object System.Drawing.Bitmap $S, $S, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $k = $S / 64.0
  $g.ScaleTransform($k, $k)
  # rounded dark tile
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = 28
  $p.AddArc(0, 0, $r, $r, 180, 90); $p.AddArc(64 - $r, 0, $r, $r, 270, 90)
  $p.AddArc(64 - $r, 64 - $r, $r, $r, 0, 90); $p.AddArc(0, 64 - $r, $r, $r, 90, 90); $p.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 6, 8, 26))), $p)
  # tilted orbit
  $st = $g.Save()
  $g.TranslateTransform(32, 32); $g.RotateTransform(-20)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(178, 157, 140, 255)), 2
  $g.DrawEllipse($pen, -26, -12, 52, 24)
  $g.Restore($st)
  # glowing sun
  $sp = New-Object System.Drawing.Drawing2D.GraphicsPath; $sp.AddEllipse(21, 21, 22, 22)
  $sb = New-Object System.Drawing.Drawing2D.PathGradientBrush $sp
  $sb.CenterPoint = New-Object System.Drawing.PointF 28.4, 28.4
  $sb.CenterColor = [System.Drawing.Color]::FromArgb(255, 255, 246, 220)
  $sb.SurroundColors = @([System.Drawing.Color]::FromArgb(255, 255, 138, 60))
  $blend = New-Object System.Drawing.Drawing2D.ColorBlend 3
  $blend.Colors = @([System.Drawing.Color]::FromArgb(255, 255, 138, 60), [System.Drawing.Color]::FromArgb(255, 255, 195, 107), [System.Drawing.Color]::FromArgb(255, 255, 246, 220))
  $blend.Positions = @(0.0, 0.5, 1.0)
  $sb.InterpolationColors = $blend
  $g.FillPath($sb, $sp)
  # small planet
  $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 95, 212, 255))), 50, 20, 8, 8)
  $g.Dispose()
  return $bmp
}

$sizes = 16, 20, 24, 32, 40, 48, 64, 256
$pngs = @()
foreach ($s in $sizes) {
  $b = Draw-Icon $s; $ms = New-Object System.IO.MemoryStream
  $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $pngs += , $ms.ToArray(); $b.Dispose()
}
# ICO container with PNG-compressed images (supported since Windows Vista)
$fs = New-Object System.IO.MemoryStream; $w = New-Object System.IO.BinaryWriter $fs
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]$sizes.Count)
$off = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]; $d = if ($s -ge 256) { 0 } else { $s }
  $w.Write([byte]$d); $w.Write([byte]$d); $w.Write([byte]0); $w.Write([byte]0)
  $w.Write([UInt16]1); $w.Write([UInt16]32); $w.Write([UInt32]$pngs[$i].Length); $w.Write([UInt32]$off)
  $off += $pngs[$i].Length
}
foreach ($p in $pngs) { $w.Write($p) }
$w.Flush(); [System.IO.File]::WriteAllBytes((Resolve-Path -LiteralPath (Split-Path $Out) | Join-Path -ChildPath (Split-Path $Out -Leaf)), $fs.ToArray())
"wrote $Out ($($fs.Length) bytes)"
