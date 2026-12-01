# Regenera a base, sobe o boot em modo #perfil e deixa o cdp.py gravar os perfis de CPU.
param([double]$Scale = 1, [string]$Alvo = 'analise')
$dir  = Split-Path -Parent $MyInvocation.MyCommand.Path
& (Join-Path $dir 'run.ps1') -Mode populate -Scale $Scale -Run 'p' -TimeoutSec 900
Start-Sleep -Seconds 10
$prof = Join-Path $dir 'prof'
$log  = Join-Path $dir 'log_perfil.txt'
$url  = 'file:///' + ($dir -replace '\\','/') + "/boot.html?scale=$Scale&run=p#perfil"
$cargs = @('--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',"--user-data-dir=$prof",
  '--allow-file-access-from-files','--enable-precise-memory-info','--js-flags="--expose-gc --max-old-space-size=8192"',
  '--remote-debugging-port=9333','--enable-logging=stderr','--v=0', $url)
if (Test-Path $log) { Remove-Item $log }
$p = Start-Process -FilePath 'C:\Program Files\Google\Chrome\Application\chrome.exe' -ArgumentList $cargs -RedirectStandardError $log -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 5
$profEsc = [regex]::Escape($prof) + '(\s|"|$)'
Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -match $profEsc } | ForEach-Object { try { (Get-Process -Id $_.ProcessId).PriorityClass = 'BelowNormal' } catch {} }
& 'C:\Users\Concrelagos\AppData\Local\Programs\Python\Python311\python.exe' -I (Join-Path $dir 'cdp.py') 9333 $log (Join-Path $dir "perfil_cpu_$Alvo.txt") $Alvo
Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -match $profEsc } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }
"perfil concluído"
