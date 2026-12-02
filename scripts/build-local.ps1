# Local release APK build (no EAS queue). Usage: powershell scripts/build-local.ps1 [-Clean]
# Builds from a short-path mirror (D:\fb): Windows' 260-char path limit breaks native CMake
# builds (e.g. react-native-reanimated) under "D:\Expense tracker\finora\...".
# Needs: JDK 17, Android SDK, and Ninja >= 1.12 in the SDK's cmake\*\bin (old Ninja has no long-path support).
param([switch]$Clean)
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot -Parent
$work = 'D:\fb'

$env:JAVA_HOME = (Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory | Where-Object Name -like 'jdk-17*' | Select-Object -First 1).FullName
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }

$cred = (Get-Content "$src\credentials.json" -Raw | ConvertFrom-Json).android.keystore
$env:FINORA_STORE = (Resolve-Path "$src\$($cred.keystorePath)").Path
$env:FINORA_STORE_PW = $cred.keystorePassword
$env:FINORA_KEY_ALIAS = $cred.keyAlias
$env:FINORA_KEY_PW = $cred.keyPassword

# Sync sources. Only the project's own android/ is skipped (it is generated in the mirror).
$skip = @('.git', 'android', 'release', '.expo', '.idea', '.vscode', '.claude') | ForEach-Object { Join-Path $src $_ }
$skip += Join-Path $work 'android'
robocopy $src $work /MIR /XD @skip /XF *.apk *.aab /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'sync failed' }

Set-Location $work
$prebuild = @('expo', 'prebuild', '--platform', 'android')
if ($Clean -or -not (Test-Path "$work\android")) { $prebuild += '--clean' }
npx @prebuild
if ($LASTEXITCODE) { throw 'prebuild failed' }

Push-Location android
.\gradlew.bat assembleRelease -I "$work\scripts\signing.init.gradle" -PreactNativeArchitectures=arm64-v8a
$code = $LASTEXITCODE
Pop-Location
if ($code) { throw 'gradle failed' }

$version = (Get-Content "$src\app.json" -Raw | ConvertFrom-Json).expo.version
New-Item -ItemType Directory -Force "$src\release" | Out-Null
$out = "$src\release\finora-$version-local.apk"
Copy-Item "$work\android\app\build\outputs\apk\release\app-release.apk" $out -Force
Write-Host "APK ready: $out"
