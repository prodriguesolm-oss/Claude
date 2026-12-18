# Cria (ou atualiza) a tarefa no Agendador de Tarefas do Windows:
# roda o agente de segunda a sexta às 11:30, sem precisar abrir nada.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\agendar_tarefa.ps1 [-Horario 11:30]
param([string]$Horario = "11:30", [string]$Nome = "Agente LIFE11 - Precificação CMD")
$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
$pythonw = Join-Path $raiz ".venv\Scripts\pythonw.exe"
if (-not (Test-Path $pythonw)) { throw "Rode antes scripts\instalar.ps1 (não achei $pythonw)" }

$acao = New-ScheduledTaskAction -Execute $pythonw -Argument "-m life11" -WorkingDirectory $raiz
$gatilho = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At $Horario
# StartWhenAvailable: se o computador estiver desligado às 11:30, roda assim que ligar.
$config = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
# Interativo: roda na sessão do usuário (necessário para Outlook e Excel), mesmo com a tela bloqueada.
$usuario = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $Nome -Action $acao -Trigger $gatilho -Settings $config `
    -Principal $principal -Force `
    -Description "Atualiza a série LIFE11 no CMD com a planilha do administrador e marca a planilha de rotinas." | Out-Null

Write-Host "Tarefa '$Nome' agendada: seg-sex às $Horario (usuário $usuario)." -ForegroundColor Green
Write-Host "Para rodar agora como teste:  Start-ScheduledTask -TaskName '$Nome'"
Write-Host "Logs em: $raiz\dados\logs"
