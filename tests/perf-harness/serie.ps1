# Série de N execuções na escala real: cada uma regenera a base (mesma semente) e roda boot + roteiro.
param([int]$N = 5, [double]$Scale = 1)
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
for ($i = 1; $i -le $N; $i++) {
  $os = Get-CimInstance Win32_OperatingSystem
  "[{0:HH:mm:ss}] execução {1}: RAM livre {2:N1} GB" -f (Get-Date), $i, ($os.FreePhysicalMemory/1MB)
  & (Join-Path $dir 'run.ps1') -Mode populate -Scale $Scale -Run "r$i" -TimeoutSec 900
  & (Join-Path $dir 'run.ps1') -Mode boot -Scale $Scale -Run "r$i" -TimeoutSec 3000
}
"[{0:HH:mm:ss}] série concluída" -f (Get-Date)
