param(
    [string]$Email = $env:FORGE_EMAIL,
    [string]$JiraSite = $env:FORGE_SITE,
    [string]$ApiToken = "",
    [switch]$UseClipboard
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Step($label, [scriptblock]$cmd) {
    Write-Host "`n$label" -ForegroundColor Yellow
    & $cmd
    if ($LASTEXITCODE -ne 0) { throw "FAILED: $label (exit code $LASTEXITCODE)" }
}

function Clean-Token([string]$raw) {
    if (-not $raw) { return "" }
    $t = $raw.Trim().Trim('"').Trim("'").Trim()
    return ($t -replace '[\r\n\s]+', '')
}

function Get-ClipboardTokenCandidate {
    try {
        $clip = Clean-Token (Get-Clipboard -Raw -ErrorAction SilentlyContinue)
        if ($clip.Length -ge 80 -and $clip -match '^AT[A-Z0-9]{2,}') {
            return $clip
        }
    } catch {}
    return ""
}

function Read-PlainFromSecure([Security.SecureString]$sec) {
    if (-not $sec) { return "" }
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

Write-Host "=== ShipSense (Codegeist 2026) Production Deployer ===" -ForegroundColor Cyan

# Check if Forge CLI already has a working login before prompting for a token
$alreadyLoggedIn = $false
if (-not $ApiToken -and -not $UseClipboard) {
    $ErrorActionPreference = "Continue"
    $whoamiOut = & forge whoami --non-interactive 2>&1
    $whoamiCode = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    if ($whoamiCode -eq 0) {
        Write-Host "Existing Forge CLI login is valid." -ForegroundColor Green
        $alreadyLoggedIn = $true
    } else {
        # Clear any stale environment token from an earlier failed run in this shell
        Remove-Item Env:FORGE_API_TOKEN -ErrorAction SilentlyContinue
    }
}

if (-not $alreadyLoggedIn) {
    $defaultEmail = if ($Email) { $Email.Trim() } else { "thisispuravdurga@gmail.com" }
    if (-not $Email) {
        $enteredEmail = Read-Host "1) Atlassian account EMAIL [Enter for $defaultEmail]"
        $Email = if ($enteredEmail.Trim()) { $enteredEmail.Trim() } else { $defaultEmail }
    } else {
        $Email = $Email.Trim()
    }
    if ($Email -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') {
        throw "That does not look like an email: '$Email'"
    }
    $env:FORGE_EMAIL = $Email

    $authenticated = $false
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $candidate = ""
        if ($ApiToken -and $attempt -eq 1) {
            $candidate = Clean-Token $ApiToken
        } elseif ($UseClipboard -and $attempt -eq 1) {
            $candidate = Clean-Token (Get-Clipboard -Raw)
        } else {
            $clipCandidate = Get-ClipboardTokenCandidate
            if ($clipCandidate) {
                $prefix = $clipCandidate.Substring(0, 5)
                Write-Host "Detected a Forge token in Windows Clipboard ($($clipCandidate.Length) chars, starts with $prefix...)." -ForegroundColor Cyan
                $sec = Read-Host "2) Press Enter to use Clipboard token, or paste a token manually" -AsSecureString
                $typed = Clean-Token (Read-PlainFromSecure $sec)
                $candidate = if ($typed) { $typed } else { $clipCandidate }
            } else {
                Write-Host "Tip: Create a Forge-scoped token at https://go.atlassian.com/forge-cli-api-token" -ForegroundColor DarkCyan
                Write-Host "     ('Create API token with scopes' -> select 'Forge' -> Copy)." -ForegroundColor DarkCyan
                $sec = Read-Host "2) Paste Forge API TOKEN (or copy it first and press Enter to read Clipboard)" -AsSecureString
                $typed = Clean-Token (Read-PlainFromSecure $sec)
                if (-not $typed) {
                    $typed = Clean-Token (Get-Clipboard -Raw -ErrorAction SilentlyContinue)
                }
                $candidate = $typed
            }
        }

        if (-not $candidate) {
            Write-Host "No token received. Copy the token from https://go.atlassian.com/forge-cli-api-token first." -ForegroundColor Red
            continue
        }
        if ($candidate -match '\.atlassian\.net' -or $candidate -match '@') {
            Write-Host "Rejected: input looks like an email or Jira domain ($($candidate.Length) chars), not an API token." -ForegroundColor Red
            continue
        }
        if ($candidate.Length -lt 50 -or $candidate -notmatch '^AT[A-Z0-9]{2,}') {
            $shownPrefix = if ($candidate.Length -ge 4) { $candidate.Substring(0, 4) } else { "short" }
            Write-Host "Rejected: token is only $($candidate.Length) chars (prefix '$shownPrefix'). Real Forge tokens start with ATATT or ATCTT and are 100+ chars." -ForegroundColor Red
            continue
        }

        $safePrefix = $candidate.Substring(0, 5)
        Write-Host "Verifying Forge login ($($candidate.Length) chars, starts with $safePrefix...)..." -ForegroundColor Cyan
        $env:FORGE_API_TOKEN = $candidate

        $ErrorActionPreference = "Continue"
        $verifyOut = & forge whoami --non-interactive 2>&1
        $verifyCode = $LASTEXITCODE
        $ErrorActionPreference = "Stop"

        if ($verifyCode -eq 0) {
            Write-Host "Forge login verified!" -ForegroundColor Green
            # Best-effort persist credentials for subsequent manual forge commands
            try {
                $ErrorActionPreference = "Continue"
                $candidate | & forge login --email $Email --read-token --non-interactive *> $null
                $ErrorActionPreference = "Stop"
            } catch {
                $ErrorActionPreference = "Stop"
            }
            $authenticated = $true
            break
        }

        Remove-Item Env:FORGE_API_TOKEN -ErrorAction SilentlyContinue
        Write-Host "Atlassian rejected that token for $Email." -ForegroundColor Red
        Write-Host "Make sure the token was created via https://go.atlassian.com/forge-cli-api-token ('Create API token with scopes' -> select 'Forge') under $Email, and wait ~30s if newly created." -ForegroundColor Yellow
    }

    if (-not $authenticated) {
        throw "Could not authenticate with Forge CLI after 3 attempts."
    }
}

$defaultSite = if ($JiraSite) { ($JiraSite -replace '^https?://', '' -replace '/.*$', '').Trim() } else { "thisispuravdurga.atlassian.net" }
if (-not $JiraSite) {
    $enteredSite = Read-Host "3) Jira site domain [Enter for $defaultSite]"
    $JiraSite = if ($enteredSite.Trim()) { $enteredSite.Trim() } else { $defaultSite }
}
$JiraSite = ($JiraSite -replace '^https?://', '' -replace '/.*$', '').Trim()
if ($JiraSite -notmatch '\.atlassian\.net$') {
    throw "Site must end in .atlassian.net, got: '$JiraSite'"
}

Step "[1/5] Build UI bundle" { npm run build:ui }
Step "[2/5] Unit tests" { npm test }

$manifestContent = Get-Content -Path (Join-Path $PSScriptRoot "manifest.yml") -Raw
if ($manifestContent -match '00000000-0000-0000-0000-000000000000') {
    Write-Host "`n[3/5] Resolving Atlassian Developer Space & registering app..." -ForegroundColor Yellow
    $spaceId = ""
    $ErrorActionPreference = "Continue"
    $spacesJson = (& forge developer-spaces list --json --non-interactive 2>$null | Out-String)
    $ErrorActionPreference = "Stop"
    try {
        $spacesMatch = [regex]::Match($spacesJson, '\[[\s\S]*\]')
        if ($spacesMatch.Success) {
            $spacesObj = $spacesMatch.Value | ConvertFrom-Json
            if ($spacesObj -and $spacesObj.Count -gt 0) {
                $spaceId = $spacesObj[0].id
            }
        }
    } catch {}

    if (-not $spaceId) {
        Write-Host "No Developer Space found on account; creating 'Purav Durga Dev'..." -ForegroundColor Cyan
        $ErrorActionPreference = "Continue"
        $createdJson = (& forge developer-spaces create "Purav Durga Dev" --json --non-interactive 2>$null | Out-String)
        $ErrorActionPreference = "Stop"
        $uuidMatch = [regex]::Match($createdJson, '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}')
        if ($uuidMatch.Success) {
            $spaceId = $uuidMatch.Value
            Write-Host "Created Developer Space: $spaceId" -ForegroundColor Green
        }
    }

    if ($spaceId) {
        Step "[3/5] Register app in Developer Space $spaceId" {
            forge register "ShipSense Release Guardian" --developer-space-id $spaceId --accept-terms --non-interactive
        }
    } else {
        Step "[3/5] Register app in Atlassian Forge" {
            forge register "ShipSense Release Guardian" --accept-terms
        }
    }
} else {
    Write-Host "`n[3/5] App already registered in manifest.yml; skipping forge register." -ForegroundColor Green
}

Step "[4/5] Lint manifest and handlers" { forge lint }
Step "[5/5] Deploy to production" { forge deploy -e production --non-interactive }

Write-Host "`nInstalling on $JiraSite (Jira production)..." -ForegroundColor Yellow
$ErrorActionPreference = "Continue"
$installOut = (& forge install --site $JiraSite --product jira -e production --confirm-scopes --non-interactive 2>&1 | Out-String)
$installCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
Write-Host $installOut

if ($installCode -ne 0) {
    if ($installOut -match 'Insufficient permissions to install app') {
        Write-Host "`nDEPLOY SUCCEEDED, and $Email is not a site admin on $JiraSite." -ForegroundColor Yellow
        Write-Host "Enable Distribution in Developer Console and open the generated install link while signed into $JiraSite." -ForegroundColor Cyan
        exit 0
    }
    Write-Host "Initial install returned exit code $installCode; trying upgrade in case ShipSense is already installed..." -ForegroundColor Yellow
    Step "Upgrade existing installation on $JiraSite (Jira)" {
        forge install --upgrade --site $JiraSite --product jira -e production --confirm-scopes --non-interactive
    }
}

Write-Host "`nSUCCESS: ShipSense deployed and installed on https://$JiraSite" -ForegroundColor Green
Write-Host "Next: https://developer.atlassian.com/console/myapps/ > ShipSense Release Guardian > Distribution > Edit > enable sharing, then copy the install link."
