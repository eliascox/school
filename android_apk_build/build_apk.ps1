$ErrorActionPreference = "Stop"

$REPO_DIR = "C:\Users\QC\.gemini\antigravity\scratch\school-management-system"
$BUILD_DIR = "$REPO_DIR\android_apk_build"
$WEB_OUT_DIR = "$REPO_DIR\apps\web\out"
$ASSETS_WWW_DIR = "$BUILD_DIR\assets\www"

$SDK_DIR = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "C:\Users\QC\AppData\Local\Android\Sdk" }
$buildToolsRoot = Join-Path $SDK_DIR "build-tools"
$BUILD_TOOLS = if (Test-Path $buildToolsRoot) {
    Get-ChildItem $buildToolsRoot -Directory | Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty FullName
} else {
    "$SDK_DIR\build-tools\36.0.0"
}
$platformsRoot = Join-Path $SDK_DIR "platforms"
$PLATFORM_JAR = if (Test-Path $platformsRoot) {
    $plat = Get-ChildItem $platformsRoot -Directory | Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty FullName
    if ($plat) { Join-Path $plat "android.jar" } else { "$SDK_DIR\platforms\android-34\android.jar" }
} else {
    "$SDK_DIR\platforms\android-34\android.jar"
}
$jdkBin = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME "bin" } else { "C:\src\jdk-17\jdk-17.0.20.1+1\bin" }
if (-not (Test-Path (Join-Path $jdkBin "javac.exe")) -and (Test-Path "C:\src\jdk-17")) {
    $jdkDir = Get-ChildItem "C:\src\jdk-17" -Directory | Select-Object -First 1 -ExpandProperty FullName
    if ($jdkDir) { $jdkBin = Join-Path $jdkDir "bin" }
}
$JAVAC = Join-Path $jdkBin "javac.exe"
$KEYTOOL = Join-Path $jdkBin "keytool.exe"
$JAR = Join-Path $jdkBin "jar.exe"

Set-Location $BUILD_DIR

Write-Host "=== 1. Verifying compiled Next.js static export ==="
if (-not (Test-Path "$WEB_OUT_DIR\mobile-app\index.html")) {
    throw "Missing $WEB_OUT_DIR\mobile-app\index.html! Run 'npm run build' in apps/web first."
}

Write-Host "=== 2. Cleaning old build artifacts & syncing web bundle into assets/www ==="
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue compiled_res.zip, gen, bin, initial.apk, aligned.apk, final-signed.apk, final-signed.apk.idsig, assets
New-Item -ItemType Directory -Force gen | Out-Null
New-Item -ItemType Directory -Force bin\classes | Out-Null
New-Item -ItemType Directory -Force bin\dex | Out-Null
New-Item -ItemType Directory -Force $ASSETS_WWW_DIR | Out-Null

# Sync apps/web/out -> assets/www excluding downloads/ (prevents recursive APK self-bundling) and *.map
robocopy $WEB_OUT_DIR $ASSETS_WWW_DIR /E /XD downloads /XF *.map *.apk /NFL /NDL /NJH /NJS /NC /NS | Out-Null
if ($LASTEXITCODE -ge 8) {
    throw "robocopy failed syncing apps/web/out into assets/www (exit code $LASTEXITCODE)"
}
$bundledCount = (Get-ChildItem -Path $ASSETS_WWW_DIR -Recurse -File).Count
Write-Host "Synced $bundledCount bundled web asset files into assets/www/"

Write-Host "=== 3. Compiling resources with AAPT2 ==="
& "$BUILD_TOOLS\aapt2.exe" compile --dir res -o compiled_res.zip
if ($LASTEXITCODE -ne 0) { throw "AAPT2 compile failed" }

Write-Host "=== 4. Linking resources & generating R.java ==="
& "$BUILD_TOOLS\aapt2.exe" link -I $PLATFORM_JAR --manifest AndroidManifest.xml --java gen -o initial.apk compiled_res.zip
if ($LASTEXITCODE -ne 0) { throw "AAPT2 link failed" }

Write-Host "=== 5. Compiling Java sources (bd.edu.school.bhsapp) ==="
$javaFiles = @(
    "$BUILD_DIR\gen\bd\edu\school\bhsapp\R.java",
    "$BUILD_DIR\src\bd\edu\school\bhsapp\BhsApkFileProvider.java",
    "$BUILD_DIR\src\bd\edu\school\bhsapp\MainActivity.java"
)
& $JAVAC -encoding UTF-8 -source 8 -target 8 -bootclasspath $PLATFORM_JAR -cp "$PLATFORM_JAR;gen" -d bin\classes $javaFiles
if ($LASTEXITCODE -ne 0) { throw "Javac failed" }

Write-Host "=== 6. Dexing bytecode with D8 ==="
$classFiles = (Get-ChildItem -Path bin\classes -Recurse -Filter *.class).FullName
& "$BUILD_TOOLS\d8.bat" --min-api 24 --output bin\dex $classFiles
if ($LASTEXITCODE -ne 0) { throw "D8 dexing failed" }

Write-Host "=== 7. Packaging classes.dex & POSIX-path assets/www into APK ==="
# Note: Use JDK jar.exe (not aapt2 -A on Windows) so ZIP paths always use POSIX '/' separators for Android AssetManager!
Set-Location "$BUILD_DIR\bin\dex"
& $JAR uf "$BUILD_DIR\initial.apk" classes.dex
if ($LASTEXITCODE -ne 0) { throw "Packaging classes.dex failed" }
Set-Location $BUILD_DIR
& $JAR uf "$BUILD_DIR\initial.apk" assets
if ($LASTEXITCODE -ne 0) { throw "Packaging assets/www failed" }

Write-Host "=== 8. Aligning APK with zipalign ==="
& "$BUILD_TOOLS\zipalign.exe" -f -p 4 initial.apk aligned.apk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

Write-Host "=== 9. Checking Release Signing Keystore ==="
if (-not (Test-Path "release.jks")) {
    & $KEYTOOL -genkey -v -keystore release.jks -alias smartcampus -keyalg RSA -keysize 2048 -validity 10000 -storepass school123 -keypass school123 -dname "CN=BHS APP, OU=Baraitoli High School, O=BHS, L=CoxsBazar, ST=Chattogram, C=BD"
}

Write-Host "=== 10. Cryptographically signing BHS APP APK with apksigner ==="
& "$BUILD_TOOLS\apksigner.bat" sign --ks release.jks --ks-pass pass:school123 --key-pass pass:school123 --out final-signed.apk aligned.apk
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

Write-Host "=== 11. Verifying APK signature, badging & bundled assets ==="
& "$BUILD_TOOLS\apksigner.bat" verify --verbose final-signed.apk
if ($LASTEXITCODE -ne 0) { throw "Verification failed" }
& "$BUILD_TOOLS\aapt2.exe" dump badging final-signed.apk | Select-String "package:|application-label:|sdkVersion:|targetSdkVersion:"

$zipListing = & $JAR tf final-signed.apk
$hasMobileHtml = $zipListing -contains "assets/www/mobile-app/index.html"
$hasDashboardHtml = $zipListing -contains "assets/www/dashboard/index.html"
$hasNextStatic = ($zipListing | Where-Object { $_ -like "assets/www/_next/static/*" }).Count
$backslashCount = ($zipListing | Where-Object { $_ -match '\\' }).Count
$hasSelfApk = ($zipListing | Where-Object { $_ -like "*bhs-app.apk*" }).Count
if (-not $hasMobileHtml -or -not $hasDashboardHtml -or $hasNextStatic -eq 0 -or $backslashCount -gt 0 -or $hasSelfApk -gt 0) {
    throw "APK asset integrity check failed! hasMobileHtml=$hasMobileHtml, hasDashboardHtml=$hasDashboardHtml, nextStaticCount=$hasNextStatic, backslashCount=$backslashCount, hasSelfApk=$hasSelfApk"
}
Write-Host "Asset integrity OK: POSIX paths verified (0 backslashes), assets/www/mobile-app/index.html & dashboard/index.html present, $hasNextStatic _next/static files bundled, 0 recursive APKs."

$apkItem = Get-Item final-signed.apk
$apkSizeMb = [Math]::Round($apkItem.Length / 1MB, 2)
$manifestXml = [xml](Get-Content "$BUILD_DIR\AndroidManifest.xml")
$manifestVersion = $manifestXml.manifest.versionName
$manifestVersionCode = [int]$manifestXml.manifest.versionCode
$sha256 = (Get-FileHash final-signed.apk -Algorithm SHA256).Hash
Write-Host "SUCCESS! Generated signed BHS APP APK v$manifestVersion ($manifestVersionCode): $($apkItem.FullName), Size: $($apkItem.Length) bytes ($apkSizeMb MB)"

# Copy signed APK + metadata to web downloads (single clean bhs-app.apk in public & out)
$metaJson = @{
    version = $manifestVersion
    versionCode = $manifestVersionCode
    fileName = "bhs-app.apk"
    sizeBytes = $apkItem.Length
    sizeLabel = "$apkSizeMb MB"
    sha256 = $sha256
    updatedAt = (Get-Date).ToUniversalTime().ToString("o")
} | ConvertTo-Json -Depth 3

$webDownloads = "$REPO_DIR\apps\web\public\downloads"
New-Item -ItemType Directory -Force $webDownloads | Out-Null
Remove-Item -Force -ErrorAction SilentlyContinue "$webDownloads\school-app.apk", "$webDownloads\baraitoli-school.apk"
Copy-Item final-signed.apk "$webDownloads\bhs-app.apk" -Force
# Strictly write BOM-free UTF-8 JSON so Android org.json.JSONObject parses cleanly
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText("$webDownloads\bhs-app-meta.json", $metaJson, $utf8NoBom)

$outDownloads = "$WEB_OUT_DIR\downloads"
if (Test-Path $WEB_OUT_DIR) {
    New-Item -ItemType Directory -Force $outDownloads | Out-Null
    Remove-Item -Force -ErrorAction SilentlyContinue "$outDownloads\school-app.apk", "$outDownloads\baraitoli-school.apk"
    Copy-Item final-signed.apk "$outDownloads\bhs-app.apk" -Force
    [System.IO.File]::WriteAllText("$outDownloads\bhs-app-meta.json", $metaJson, $utf8NoBom)
}
Write-Host "Copied zero-404 BHS APP APK v$manifestVersion and bhs-app-meta.json to public/downloads and out/downloads"
