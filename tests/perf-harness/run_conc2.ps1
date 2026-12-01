# Roda uma fase do harness num Chrome headless separado (perfil próprio no scratchpad),
# com prioridade baixa, e encerra só os processos desse perfil quando o log trouxer FIM.
param([string]$Mode = 'boot', [double]$Scale = 1, [string]$Run = '0', [int]$TimeoutSec = 2400, [string]$Extra = '')
$ErrorActionPreference = 'Stop'
$dir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$prof = Join-Path $dir 'prof_conc'
$log  = Join-Path $dir ("log_conc2_{0}.txt" -f $Run)
$url  = 'file:///' + ($dir -replace '\\','/') + "/conc2.html?base=100000&run=$Run#concorrencia"
$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$cargs = @('--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',"--user-data-dir=$prof",
  '--allow-file-access-from-files','--enable-precise-memory-info','--js-flags="--expose-gc --max-old-space-size=8192"',
  '--remote-debugging-port=9334','--enable-logging=stderr','--v=0', $url)
if (Test-Path $log) { Remove-Item $log }
$p = Start-Process -FilePath $chrome -ArgumentList $cargs -RedirectStandardError $log -PassThru -WindowStyle Hidden
$t0 = Get-Date
$profEsc = [regex]::Escape($prof) + '(\s|"|$)'
function Get-Meus { Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -match $profEsc } }
while ($true) {
  Start-Sleep -Seconds 3
  foreach ($q in Get-Meus) { try { (Get-Process -Id $q.ProcessId).PriorityClass = 'BelowNormal' } catch {} }
  $fim = (Test-Path $log) -and (Select-String -Path $log -Pattern 'RESULTADO>>FIM' -Quiet)
  if ($fim -or ((Get-Date) - $t0).TotalSeconds -gt $TimeoutSec -or $p.HasExited) { break }
}
Start-Sleep -Seconds 2
foreach ($q in Get-Meus) { try { Stop-Process -Id $q.ProcessId -Force } catch {} }
Start-Sleep -Seconds 8  # o Chrome demora a soltar o lock do perfil
"{0} run={1} scale={2}: {3:N0} s, fim={4}" -f $Mode, $Run, $Scale, ((Get-Date) - $t0).TotalSeconds, $fim
