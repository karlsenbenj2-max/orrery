# Draws Orrery's icon (same shapes as public/icon.svg: a black hole with a tilted gold accretion ring) and writes a multi-size .ico.
# Usage: powershell -NoProfile -File app/make-icon.ps1 <out.ico>
param([string]$Out = "app/orrery.ico")
Add-Type -AssemblyName System.Drawing

function Draw-Icon([int]$S) {
  $bmp = New-Object System.Drawing.Bitmap $S, $S, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $k = $S / 64.0
  $g.ScaleTransform($k, $k)
  # rounded near-black tile
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = 28
  $p.AddArc(0, 0, $r, $r, 180, 90); $p.AddArc(64 - $r, 0, $r, $r, 270, 90)
  $p.AddArc(64 - $r, 64 - $r, $r, $r, 0, 90); $p.AddArc(0, 64 - $r, $r, $r, 90, 90); $p.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 9, 9, 12))), $p)
  # warm glow behind the hole
  $gp = New-Object System.Drawing.Drawing2D.GraphicsPath; $gp.AddEllipse(13, 13, 38, 38)
  $gb = New-Object System.Drawing.Drawing2D.PathGradientBrush $gp
  $gb.CenterColor = [System.Drawing.Color]::FromArgb(130, 246, 196, 127)
  $gb.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 246, 196, 127))
  $g.FillPath($gb, $gp)
  # accretion ring: gold, bright in the middle; the back half sits behind the hole, the front half in front
  $ring = New-Object System.Drawing.Drawing2D.LinearGradientBrush ((New-Object System.Drawing.PointF -25, 0), (New-Object System.Drawing.PointF 25, 0), [System.Drawing.Color]::FromArgb(255, 217, 138, 60), [System.Drawing.Color]::FromArgb(255, 217, 138, 60))
  $rb = New-Object System.Drawing.Drawing2D.ColorBlend 3
  $rb.Colors = @([System.Drawing.Color]::FromArgb(255, 217, 138, 60), [System.Drawing.Color]::FromArgb(255, 255, 241, 214), [System.Drawing.Color]::FromArgb(255, 217, 138, 60))
  $rb.Positions = @(0.0, 0.5, 1.0); $ring.InterpolationColors = $rb
  $st = $g.Save(); $g.TranslateTransform(32, 32); $g.RotateTransform(-16)
  $back = New-Object System.Drawing.Pen $ring, 3; $back.StartCap = 'Round'; $back.EndCap = 'Round'
  $g.DrawArc($back, -25, -8.5, 50, 17, 180, 180)
  $g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(95, 9, 9, 12))), -26, -10, 52, 10) # dim the back half
  $g.Restore($st)
  # the black hole and its photon ring
  $g.FillEllipse([System.Drawing.Brushes]::Black, 21.5, 21.5, 21, 21)
  $g.DrawEllipse((New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 255, 230, 191)), 1.5), 21.5, 21.5, 21, 21)
  $st = $g.Save(); $g.TranslateTransform(32, 32); $g.RotateTransform(-16)
  $front = New-Object System.Drawing.Pen $ring, 3.6; $front.StartCap = 'Round'; $front.EndCap = 'Round'
  $g.DrawArc($front, -25, -8.5, 50, 17, 0, 180)
  $g.Restore($st)
  # a small planet on its orbit
  $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 255, 244, 226))), 49.2, 12.2, 5.6, 5.6)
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
