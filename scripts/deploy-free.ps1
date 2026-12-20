$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot
$env:XDG_CONFIG_HOME = Join-Path $projectRoot ".config"
New-Item -ItemType Directory -Path $env:XDG_CONFIG_HOME -Force | Out-Null

if (-not (Test-Path ".dev.vars")) {
  throw "Create .dev.vars with the two authorized Firebase UIDs first."
}

$vars = @{}
foreach ($line in Get-Content ".dev.vars") {
  if ($line -match '^\s*([^#=\s]+)\s*=\s*(.*)$') {
    $vars[$Matches[1]] = $Matches[2]
  }
}

$rabeaUid = $vars["AUTHORIZED_RABEA_UID"]
$basbosaUid = $vars["AUTHORIZED_BASBOSA_UID"]
if ($rabeaUid -notmatch '^[A-Za-z0-9_-]{8,128}$' -or
    $basbosaUid -notmatch '^[A-Za-z0-9_-]{8,128}$' -or
    $rabeaUid -eq $basbosaUid) {
  throw "Both distinct Firebase UIDs must be configured in .dev.vars."
}

function Invoke-Wrangler {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
  & node (Join-Path $projectRoot "node_modules/wrangler/bin/wrangler.js") @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "Wrangler command failed with exit code $LASTEXITCODE."
  }
}

$secureToken = Read-Host "Paste the copied Cloudflare token, then press Enter" -AsSecureString
$tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
$token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer)

try {
  $env:CLOUDFLARE_API_TOKEN = $token
  Remove-Variable token
  Invoke-Wrangler whoami
  Invoke-Wrangler d1 migrations apply basbosta-db --remote
  & python scripts/bootstrap-accounts.py --remote
  if ($LASTEXITCODE -ne 0) { throw "Remote account bootstrap failed." }

  $secretFile = Join-Path $env:TEMP ("basbosta-worker-secrets-" + [guid]::NewGuid().ToString("N") + ".json")
  try {
    @{ AUTHORIZED_RABEA_UID = $rabeaUid; AUTHORIZED_BASBOSA_UID = $basbosaUid } |
      ConvertTo-Json -Compress | Set-Content -LiteralPath $secretFile -Encoding utf8
    Invoke-Wrangler secret bulk $secretFile
  } finally {
    Remove-Item -LiteralPath $secretFile -Force -ErrorAction SilentlyContinue
  }

  Invoke-Wrangler deploy --var "APP_ENV:production" --var "MEDIA_ENABLED:false"
} finally {
  Remove-Item Env:\CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue
  $secureToken.Dispose()
  Remove-Variable token -ErrorAction SilentlyContinue
}

Write-Host "Free-tier deployment sequence completed. Verify the Worker URL shown above before Android integration."
