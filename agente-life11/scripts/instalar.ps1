# Instala o agente: ambiente Python, dependências e credenciais do CMD.
# Uso (PowerShell, na pasta do projeto):
#   powershell -ExecutionPolicy Bypass -File scripts\instalar.ps1
$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    Write-Host "Criando ambiente Python (.venv)..."
    if (Get-Command py -ErrorAction SilentlyContinue) { py -3 -m venv .venv } else { python -m venv .venv }
}
$python = Join-Path $raiz ".venv\Scripts\python.exe"

Write-Host "Instalando dependências..."
& $python -m pip install --upgrade pip --quiet
& $python -m pip install -r requirements.txt --quiet

if (-not (Test-Path "config.toml")) {
    Copy-Item "config.example.toml" "config.toml"
    Write-Host "Criei config.toml a partir do exemplo: preencha os campos <...> antes de continuar." -ForegroundColor Yellow
}

Write-Host ""
& $python -m life11 --configurar-credenciais

Write-Host ""
Write-Host "Pronto. Próximos passos:" -ForegroundColor Green
Write-Host "  1) Testar o e-mail:       .venv\Scripts\python -m life11 --testar-email"
Write-Host "  2) Testar o CMD:          .venv\Scripts\python -m life11 --inspecionar"
Write-Host "  3) Simular a rotina:      .venv\Scripts\python -m life11 --simular"
Write-Host "  4) Agendar (11:30 seg-sex): powershell -ExecutionPolicy Bypass -File scripts\agendar_tarefa.ps1"
