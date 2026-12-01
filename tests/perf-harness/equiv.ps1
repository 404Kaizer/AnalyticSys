# Prova de equivalência: mesmo base (semente fixa + bordas), código antigo (HEAD) e novo (repo).
param([double]$Scale = 0.1, [string]$Run = 'eq')
$s = Split-Path -Parent $MyInvocation.MyCommand.Path
# harness_ref = cópia desta pasta com o boot.html gerado (build_html.py) para o código de referência
foreach ($h in @('harness_ref', 'harness')) {
  & (Join-Path $s "$h\run.ps1") -Mode populate -Scale $Scale -Run $Run -Extra '&bordas=1' -TimeoutSec 900
  & (Join-Path $s "$h\run.ps1") -Mode equiv -Scale $Scale -Run $Run -Extra '&bordas=1' -TimeoutSec 2400
}
"equivalência concluída"
