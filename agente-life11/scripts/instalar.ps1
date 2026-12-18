# Instala, testa e agenda o agente de uma vez só.
# Uso (PowerShell, na pasta do projeto):
#   powershell -ExecutionPolicy Bypass -File scripts\instalar.ps1
# -SemAgendar: só instala e testa, sem criar a tarefa das 11:30.
param([switch]$SemAgendar)
$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
New-Item -ItemType Directory -Force "dados" | Out-Null
Start-Transcript -Path (Join-Path $raiz "dados\instalacao.log") -Force | Out-Null

function Achar-Python {
    $candidatos = @(@{exe = "py"; args = @("-3")}, @{exe = "python"; args = @()})
    foreach ($p in Get-ChildItem "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe" -ErrorAction SilentlyContinue) {
        $candidatos += @{exe = $p.FullName; args = @()}
    }
    foreach ($c in $candidatos) {
        try {
            $a = $c.args
            $v = & $c.exe @a --version 2>&1
            if ($LASTEXITCODE -eq 0 -and "$v" -match "Python 3\.(1[1-9]|[2-9]\d)") { return $c }
        } catch { }
    }
    return $null
}

Write-Host "[1/5] Python..." -ForegroundColor Cyan
$py = Achar-Python
if (-not $py) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw "Python 3.11+ não encontrado. Instale o Python 3.12 em python.org (marque 'Add python.exe to PATH') e rode de novo."
    }
    Write-Host "Python 3.11+ não encontrado; instalando pelo winget (só para o seu usuário)..."
    winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
    $py = Achar-Python
    if (-not $py) { throw "Não consegui instalar o Python. Instale o Python 3.12 em python.org e rode de novo." }
}

Write-Host "[2/5] Ambiente e dependências..." -ForegroundColor Cyan
if (-not (Test-Path ".venv\Scripts\python.exe")) { $a = $py.args; & $py.exe @a -m venv .venv }
$python = Join-Path $raiz ".venv\Scripts\python.exe"
& $python -m pip install --upgrade pip --quiet
& $python -m pip install -r requirements.txt --quiet
if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar as dependências (pip)." }
if (-not (Test-Path "config.toml")) {
    Copy-Item "config.example.toml" "config.toml"
    throw "Criei config.toml a partir do exemplo: preencha os campos <...> e rode de novo."
}

Write-Host "[3/5] Credenciais do CMD..." -ForegroundColor Cyan
& $python -c "import keyring,sys; sys.exit(0 if keyring.get_password('agente-life11-cmd','senha') else 1)"
if ($LASTEXITCODE -ne 0) { & $python -m life11 --configurar-credenciais }
else { Write-Host "Já configuradas (para trocar: .venv\Scripts\python -m life11 --configurar-credenciais)" }

Write-Host "[4/5] Testes (nada é gravado)..." -ForegroundColor Cyan
$falhas = @()
foreach ($teste in @("--testar-email", "--inspecionar", "--simular")) {
    Write-Host "`n>>> python -m life11 $teste" -ForegroundColor Yellow
    $ErrorActionPreference = "Continue"
    & $python -m life11 $teste
    if ($LASTEXITCODE -ne 0) { $falhas += $teste }
    $ErrorActionPreference = "Stop"
}

if ($falhas.Count -gt 0) {
    Write-Host "`nFalhou: $($falhas -join ', '). A tarefa NÃO foi agendada." -ForegroundColor Red
    Write-Host "Mande ao Claude o arquivo $raiz\dados\instalacao.log (e o print em dados\diagnostico, se houver)."
} elseif ($SemAgendar) {
    Write-Host "`nTestes ok. Para agendar: powershell -ExecutionPolicy Bypass -File scripts\agendar_tarefa.ps1" -ForegroundColor Green
} else {
    Write-Host "[5/5] Agendando (seg-sex 11:30)..." -ForegroundColor Cyan
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "agendar_tarefa.ps1")
    Write-Host "`nPronto: o agente roda sozinho de segunda a sexta às 11:30." -ForegroundColor Green
}
Stop-Transcript | Out-Null
