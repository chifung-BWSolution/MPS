Add-Type -AssemblyName System.Drawing

$srcDir = 'C:\Users\user\AppData\Local\Temp\cursor\screenshots'
$outDir = 'C:\Users\user\cursor\project\MPS\public\images\form-tutorial'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function Draw-Callout {
  param(
    [System.Drawing.Graphics]$Graphics,
    [int]$Number,
    [int]$X,
    [int]$Y,
    [int]$W,
    [int]$H,
    [string]$Label,
    [int]$CropX,
    [int]$CropY,
    [string]$Side = 'auto'
  )
  $x = $X - $CropX
  $y = $Y - $CropY
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(220, 220, 38, 38), 4)
  $Graphics.DrawRectangle($pen, $x - 4, $y - 4, $W + 8, $H + 8)
  $badge = 28
  $bx = [Math]::Max(4, $x - 18)
  $by = [Math]::Max(4, $y - 18)
  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(230, 185, 28, 28))
  $Graphics.FillEllipse($brush, $bx, $by, $badge, $badge)
  $font = New-Object System.Drawing.Font 'Microsoft JhengHei', 12, ([System.Drawing.FontStyle]::Bold)
  $white = [System.Drawing.Brushes]::White
  $size = $Graphics.MeasureString([string]$Number, $font)
  $Graphics.DrawString([string]$Number, $font, $white, $bx + ($badge - $size.Width) / 2, $by + ($badge - $size.Height) / 2)
  $labelFont = New-Object System.Drawing.Font 'Microsoft JhengHei', 13, ([System.Drawing.FontStyle]::Bold)
  $labelSize = $Graphics.MeasureString($Label, $labelFont)
  $lx = $bx + $badge + 4
  $ly = $by + 2
  if ($Side -eq 'left' -or ($Side -eq 'auto' -and ($lx + $labelSize.Width -gt $Graphics.VisibleClipBounds.Width - 8))) {
    $lx = [Math]::Max(4, $bx - $labelSize.Width - 4)
  }
  if ($Side -eq 'below') {
    $lx = [Math]::Max(4, $x)
    $ly = $y + $H + 8
  }
  if ($Side -eq 'above') {
    $lx = [Math]::Max(4, $x)
    $ly = [Math]::Max(4, $y - $labelSize.Height - 8)
  }
  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(230, 255, 255, 255))
  $Graphics.FillRectangle($bg, $lx - 3, $ly - 1, $labelSize.Width + 6, $labelSize.Height + 2)
  $ink = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 153, 27, 27))
  $Graphics.DrawString($Label, $labelFont, $ink, $lx, $ly)
  $pen.Dispose(); $brush.Dispose(); $font.Dispose(); $labelFont.Dispose(); $bg.Dispose(); $ink.Dispose()
}

function Save-Annotated {
  param(
    [string]$Source,
    [string]$Dest,
    [int]$CropX,
    [int]$CropY,
    [int]$CropW,
    [int]$CropH,
    [object[]]$Callouts
  )
  $src = [System.Drawing.Image]::FromFile((Join-Path $srcDir $Source))
  $bmp = New-Object System.Drawing.Bitmap $CropW, $CropH
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
  $g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, $CropW, $CropH), (New-Object System.Drawing.Rectangle $CropX, $CropY, $CropW, $CropH), [System.Drawing.GraphicsUnit]::Pixel)
  foreach ($callout in $Callouts) {
    $side = if ($callout.side) { $callout.side } else { 'auto' }
    Draw-Callout -Graphics $g -Number $callout.n -X $callout.x -Y $callout.y -W $callout.w -H $callout.h -Label $callout.label -CropX $CropX -CropY $CropY -Side $side
  }
  $bmp.Save((Join-Path $outDir $Dest), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose(); $src.Dispose()
}

Save-Annotated 'form-tutorial-01-list.png' '01-list.png' 220 52 1680 520 @(
  @{ n = 1; x = 1794; y = 68; w = 102; h = 44; label = '按「新增表格」' },
  @{ n = 2; x = 1817; y = 273; w = 48; h = 32; label = '或按「設定」打開現有表' }
)

Save-Annotated 'form-tutorial-02-fields.png' '02-fields.png' 220 110 1680 820 @(
  @{ n = 1; x = 329; y = 129; w = 700; h = 44; label = '寫表格名稱' },
  @{ n = 2; x = 1357; y = 130; w = 52; h = 42; label = '保持「啟用」'; side = 'below' },
  @{ n = 3; x = 1471; y = 129; w = 60; h = 44; label = '最後按「儲存」'; side = 'left' },
  @{ n = 4; x = 253; y = 188; w = 68; h = 36; label = '按「欄位」' },
  @{ n = 5; x = 257; y = 267; w = 96; h = 44; label = '按類型加入' }
)

Save-Annotated 'form-tutorial-03-options.png' '03-options.png' 220 110 1680 860 @(
  @{ n = 1; x = 1426; y = 672; w = 44; h = 44; label = '按箭嘴展開'; side = 'above' },
  @{ n = 2; x = 1374; y = 686; w = 16; h = 16; label = '剔「必填」'; side = 'left' },
  @{ n = 3; x = 270; y = 757; w = 280; h = 44; label = '揀類型' },
  @{ n = 4; x = 270; y = 836; w = 420; h = 80; label = '選項一行一個' }
)

Save-Annotated 'form-tutorial-04-settings.png' '04-settings.png' 220 110 1680 820 @(
  @{ n = 1; x = 325; y = 188; w = 94; h = 36; label = '按「表格設定」' },
  @{ n = 2; x = 278; y = 366; w = 280; h = 44; label = '揀分類 BW / FC / WP' },
  @{ n = 3; x = 278; y = 449; w = 420; h = 96; label = '寫表格說明' }
)

Save-Annotated 'form-tutorial-05-notify.png' '05-notify.png' 220 110 1680 820 @(
  @{ n = 1; x = 423; y = 188; w = 107; h = 36; label = '按「通知與回覆」' },
  @{ n = 2; x = 812; y = 294; w = 16; h = 16; label = '啟用通知' },
  @{ n = 3; x = 278; y = 366; w = 360; h = 96; label = '收件人一行一個' },
  @{ n = 4; x = 1448; y = 294; w = 16; h = 16; label = '啟用自動回覆'; side = 'left' }
)

Save-Annotated 'form-tutorial-06-asana.png' '06-asana.png' 220 110 1680 700 @(
  @{ n = 1; x = 534; y = 188; w = 80; h = 36; label = '按「Asana」' },
  @{ n = 2; x = 1458; y = 294; w = 16; h = 16; label = '要開 task 先啟用'; side = 'left' },
  @{ n = 3; x = 278; y = 386; w = 420; h = 44; label = '揀專案' },
  @{ n = 4; x = 278; y = 470; w = 420; h = 44; label = '揀負責人' }
)

Save-Annotated 'form-tutorial-08-links.png' '07-links.png' 220 110 1680 620 @(
  @{ n = 1; x = 618; y = 188; w = 94; h = 36; label = '按「發佈連結」' },
  @{ n = 2; x = 274; y = 360; w = 520; h = 44; label = '揀放在哪個網站' },
  @{ n = 3; x = 274; y = 483; w = 360; h = 44; label = '寫網址前半' },
  @{ n = 4; x = 261; y = 636; w = 118; h = 44; label = '加一條連結' },
  @{ n = 5; x = 1471; y = 129; w = 60; h = 44; label = '按「儲存」'; side = 'left' }
)

Save-Annotated 'form-tutorial-02-fields.png' '08-preview.png' 220 110 1680 520 @(
  @{ n = 1; x = 1471; y = 129; w = 60; h = 44; label = '改完按「儲存」'; side = 'left' },
  @{ n = 2; x = 1548; y = 228; w = 330; h = 180; label = '右邊是客人會見到' }
)

Write-Output 'annotated'
Get-ChildItem $outDir | Select-Object Name, Length
