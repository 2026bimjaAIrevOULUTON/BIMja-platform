# Checks whether this Windows PC lets BIMja and its ChatGPT connection run. No admin rights needed.
# It installs nothing and changes no setting. It writes two small test files in your own folders and deletes them,
# opens a few ports on this PC only for a moment, and opens a few public web addresses.
# The result holds no user name, PC name, company name, proxy address or key. Your clipboard is not touched: copy the list yourself.
# Run it: right-click, Run with PowerShell. Or copy everything here and paste it into a PowerShell window.
# If BIMja is unzipped somewhere unusual, write that folder between the quotes, for example 'D:\Tools\BIMja'.
$BimjaFolder = ''
& {
  param($BimjaFolder, $ScriptFolder)
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $script:rows = @()
  $full = "$($ExecutionContext.SessionState.LanguageMode)" -eq 'FullLanguage'
  $limited = 'This PC limits what PowerShell may do, so this could not be checked.'
  function Add-Row($status, $check, $why) {
    $script:rows += ('{0,-10}  {1}: {2}' -f $status, $check, $why)
    Write-Host ('{0,-10}  {1}' -f $status, $check)
  }
  function Get-Words($code) {
    if ($code -eq 407) { return 'the company proxy asked for a sign-in' }
    if ($code -match '^\d+$') { return "an unexpected answer came back (HTTP $code), often a company block page" }
    switch ("$code") {
      'NameResolutionFailure' { return 'the address could not be looked up from this PC' }
      'ProxyNameResolutionFailure' { return 'the company proxy could not be found' }
      'ConnectFailure' { return 'the connection was refused or blocked' }
      'Timeout' { return 'there was no answer in 20 seconds' }
      'TrustFailure' { return 'the security certificate was not trusted' }
      'SecureChannelFailure' { return 'a secure connection could not be made' }
    }
    return 'the connection failed'
  }
  # Opens an address and reads only the start of the answer. $via: 'windows' uses the proxy Edge uses, 'none' goes direct, else a proxy address.
  function Open-Web($url, $via) {
    $a = @{ code = 'Failed'; type = ''; issuer = '' }
    if (-not $full) {
      try { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 20; $a.code = [int]$r.StatusCode; $a.type = "$($r.Headers['Content-Type'])" }
      catch { $e = $_.Exception; if ($e.Response) { $a.code = [int]$e.Response.StatusCode } elseif ($e.Status) { $a.code = "$($e.Status)" } }
      return $a
    }
    $res = $null
    try {
      $q = [Net.WebRequest]::Create($url)
      $q.Timeout = 20000
      $q.UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) pc-check'
      if ($via -eq 'windows') { $q.Proxy = [Net.WebRequest]::GetSystemWebProxy(); $q.Proxy.Credentials = [Net.CredentialCache]::DefaultCredentials }
      elseif ($via -eq 'none') { $q.Proxy = New-Object Net.WebProxy }
      else { $q.Proxy = New-Object Net.WebProxy $via }
      $res = $q.GetResponse()
    } catch {
      $e = $_.Exception
      while ($e -and -not ($e -is [Net.WebException])) { $e = $e.InnerException }
      if ($e) { $res = $e.Response; $a.code = "$($e.Status)" }
    }
    if ($res) {
      $a.code = [int]$res.StatusCode
      $a.type = "$($res.ContentType)"
      try {
        $c = $q.ServicePoint.Certificate
        if ($c) { $a.issuer = "$($c.Issuer)" }
      } catch { $a.issuer = '' }
      $res.Close()
    }
    return $a
  }
  # True when a program can listen on this port on this PC and be reached there. $both: also when nothing sits on the same port at ::1.
  function Test-Port($port, $both) {
    $l = $null; $c = $null; $six = $null
    try {
      if ($both) {
        try { $six = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::IPv6Loopback), $port; $six.ExclusiveAddressUse = $true; $six.Start() }
        catch {
          $e = $_.Exception
          while ($e -and -not ($e -is [Net.Sockets.SocketException])) { $e = $e.InnerException }
          if ($e -and "$($e.SocketErrorCode)" -match 'AddressAlreadyInUse|AccessDenied') { return $false }
        }
      }
      $l = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), $port
      $l.ExclusiveAddressUse = $true
      $l.Start()
      $c = New-Object Net.Sockets.TcpClient
      $c.Connect('127.0.0.1', $port)
      return $c.Connected
    } catch { return $false }
    finally { if ($c) { $c.Close() }; if ($l) { $l.Stop() }; if ($six) { try { $six.Stop() } catch { $six = $null } } }
  }
  function Test-Program($exe, $check, $missing) {
    if (-not $exe) { Add-Row 'NOT TESTED' $check $missing; return }
    # Continue: a program that writes a warning has still started. Only a program that Windows refuses lands in catch.
    $ErrorActionPreference = 'Continue'
    try {
      $o = @(& $exe --version 2>&1 | ForEach-Object { "$_" }) -match '\d+\.\d+'
      if ($LASTEXITCODE -eq 0) { Add-Row 'PASS' $check ('it starts, version ' + ("$($o | Select-Object -Last 1)" -split '[+ ]')[0]) }
      else { Add-Row 'FAIL' $check "it started but stopped with code $LASTEXITCODE" }
    } catch { Add-Row 'FAIL' $check 'Windows did not let it start. A company rule or the antivirus may block it.' }
  }
  Write-Host 'Checking this PC for BIMja. This takes about a minute.'
  $os = 'Windows'; try { $w = Get-CimInstance Win32_OperatingSystem; $os = "$($w.Caption), build $($w.BuildNumber), $($w.OSArchitecture)" } catch { $os = 'Windows, version not readable' }
  $admin = 'not known'
  if ($full) { try { $admin = if ((New-Object Security.Principal.WindowsPrincipal ([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { 'yes' } else { 'no' } } catch { $admin = 'not known' } }
  # Programs
  $id = "$(Get-Random -Minimum 100000 -Maximum 999999)"
  $home1 = $env:USERPROFILE
  $cmd = "$env:TEMP\bimja-check-$id.cmd"
  try {
    Set-Content -LiteralPath $cmd -Value '@echo bimja-ok' -Encoding ASCII
    if ("$(& $cmd)" -match 'bimja-ok') { Add-Row 'PASS' 'Start files (.cmd)' 'they run' } else { Add-Row 'FAIL' 'Start files (.cmd)' 'the test file gave no answer' }
  } catch { Add-Row 'FAIL' 'Start files (.cmd)' 'Windows did not let one run. A company rule may block them.' }
  finally { Remove-Item -LiteralPath $cmd -Force -ErrorAction SilentlyContinue }
  if ($BimjaFolder) { $places = @($BimjaFolder) }
  else { $places = @($ScriptFolder, "$home1\Downloads", "$home1\Desktop", "$home1\Documents"); if ($env:OneDrive) { $places += "$env:OneDrive\Desktop"; $places += "$env:OneDrive\Documents" } }
  # The BIMja folder is the one with the start file. The search stops at the first one that has both programs.
  $node = $null; $tunnel = $null; $folder = $null
  foreach ($p in $places) {
    if (-not $p -or -not (Test-Path -LiteralPath $p)) { continue }
    $hit = Get-ChildItem -LiteralPath $p -Recurse -Depth 4 -File -Filter 'START-BIMJA-FOR-CHATGPT.cmd' -ErrorAction SilentlyContinue | Where-Object {
      if (-not $folder) { $folder = $_.DirectoryName }
      (Test-Path -LiteralPath "$($_.DirectoryName)\tools\node\node.exe") -and (Test-Path -LiteralPath "$($_.DirectoryName)\tunnel-client\tunnel-client.exe")
    } | Select-Object -First 1
    if ($hit) { $folder = $hit.DirectoryName; break }
  }
  if ($folder -and (Test-Path -LiteralPath "$folder\tools\node\node.exe")) { $node = "$folder\tools\node\node.exe" }
  # The places BIMja itself looks in, in its order.
  foreach ($t in $env:BIMJA_TUNNEL_CLIENT, "$folder\tunnel-client\tunnel-client.exe", "$home1\.bimja\tunnel-client\tunnel-client.exe") { if (-not $tunnel -and $t -and (Test-Path -LiteralPath $t)) { $tunnel = $t } }
  if (-not $tunnel) { $n = Get-Command tunnel-client.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($n) { $tunnel = $n.Source } }
  if ($folder) { Add-Row 'PASS' 'BIMja folder' 'found' } else { Add-Row 'NOT TESTED' 'BIMja folder' 'none was found in Downloads, Desktop or Documents. Unzip BIMja there and run this check again.' }
  $from = 'Node.js (runs BIMja)'
  if (-not $node) { $n = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($n) { $node = $n.Source; $from = 'Node.js (already on this PC, not from a BIMja folder)' } }
  Test-Program $node $from 'it comes in the BIMja zip. Unzip BIMja and run this check again.'
  Test-Program $tunnel 'tunnel-client (OpenAI, links ChatGPT)' 'it was not found. The BIMja zip brings it, in a folder named tunnel-client next to the start file. It is unsigned, so it is the program most likely to be blocked.'
  # Files and space
  $dir = "$home1\.bimja"; $had = Test-Path -LiteralPath $dir; $t = "$dir\check-$id.tmp"
  try {
    if (-not $had) { [void](New-Item -ItemType Directory -Path $dir) }
    Set-Content -LiteralPath $t -Value 'test' -Encoding ASCII
    if ("$(Get-Content -LiteralPath $t)" -eq 'test') { Add-Row 'PASS' 'Saving BIMja settings' 'your user folder can be written' } else { Add-Row 'FAIL' 'Saving BIMja settings' 'the test file could not be read back' }
  } catch { Add-Row 'FAIL' 'Saving BIMja settings' 'your user folder could not be written' }
  finally { Remove-Item -LiteralPath $t -Force -ErrorAction SilentlyContinue; if (-not $had) { Remove-Item -LiteralPath $dir -ErrorAction SilentlyContinue } }
  try {
    $free = (Get-PSDrive -Name $home1.Substring(0, 1)).Free / 1GB; $gb = '{0:0.0}' -f $free
    if ($free -ge 1.5) { Add-Row 'PASS' 'Free disk space' "$gb GB free, 1.5 GB is enough" } else { Add-Row 'FAIL' 'Free disk space' "$gb GB free, 1.5 GB is needed" }
  } catch { Add-Row 'NOT TESTED' 'Free disk space' 'it could not be read' }
  # Ports on this PC
  if (-not $full) { Add-Row 'NOT TESTED' 'Ports on this PC' $limited }
  else {
    $ok = 5173..5193 | Where-Object { Test-Port $_ $true } | Select-Object -First 1
    if ($ok -eq 5173) { Add-Row 'PASS' 'BIMja address (localhost:5173)' 'free and working' }
    elseif ($ok) { Add-Row 'PASS' 'BIMja address (localhost:5173)' "in use now (BIMja may already be open), BIMja would use $ok" }
    else { Add-Row 'FAIL' 'BIMja address (localhost:5173)' 'no port from 5173 to 5193 could be opened' }
    if (Test-Port 47616) { Add-Row 'PASS' 'ChatGPT connection port (47616)' 'free and working' }
    else { Add-Row 'NOT TESTED' 'ChatGPT connection port (47616)' 'in use now. If the BIMja start window is open, that is normal.' }
    if (Test-Port 8080) { Add-Row 'PASS' 'tunnel-client port (8080)' 'free and working' }
    else { Add-Row 'FAIL' 'tunnel-client port (8080)' 'in use or blocked. If ChatGPT is not connected to BIMja right now, another program has it and tunnel-client will not start until that is closed.' }
    try {
      $here = [Uri]'http://localhost:5173/'; $to = [Net.WebRequest]::GetSystemWebProxy().GetProxy($here)
      if (-not $to -or "$to" -eq "$here") { Add-Row 'PASS' 'BIMja page stays on this PC' 'localhost does not go through the company proxy' }
      else { Add-Row 'FAIL' 'BIMja page stays on this PC' 'Windows sends localhost to the company proxy, so the page may not open' }
    } catch { Add-Row 'NOT TESTED' 'BIMja page stays on this PC' 'the proxy setting could not be read' }
  }
  # Browser
  $names = @(); $off = @()
  foreach ($b in @(@('Edge', 'msedge.exe', 'Microsoft\Edge'), @('Chrome', 'chrome.exe', 'Google\Chrome'))) {
    $has = $false
    foreach ($h in 'HKLM:', 'HKCU:') { if (Test-Path "$h\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$($b[1])") { $has = $true } }
    if (-not $has) { continue }
    $names += $b[0]
    foreach ($h in 'HKLM:', 'HKCU:') {
      $k = Get-ItemProperty -Path "$h\SOFTWARE\Policies\$($b[2])" -ErrorAction SilentlyContinue
      if ($k -and ($k.Disable3DAPIs -eq 1 -or $k.HardwareAccelerationModeEnabled -eq 0)) { $off += $b[0] }
    }
  }
  $good = @($names | Where-Object { $off -notcontains $_ })
  if ($good.Count) { Add-Row 'PASS' 'Browser' "$($good -join ' and ') found, with no company rule that turns 3D off" }
  elseif ($names.Count) { Add-Row 'FAIL' 'Browser' "a company rule turns 3D graphics off in $($names -join ' and ')" }
  else { Add-Row 'FAIL' 'Browser' 'Edge or Chrome was not found' }
  # Web addresses, through the same proxy settings as Edge
  $web = @(
    @('Downloads from GitHub', 'https://github.com/openai/tunnel-client/releases/download/v0.0.23/SHA256SUMS.txt', 'octet-stream|text/plain', 'BIMja updates must be brought another way'),
    @('DWG reader (cdn.jsdelivr.net)', 'https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.9.11/dist/libredwg-web.js', 'javascript', 'DWG files will not open'),
    @('Satellite pictures (ArcGIS)', 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer?f=json', 'json|text/plain', 'no sharp satellite ground'),
    @('Street map (OpenStreetMap)', 'https://tile.openstreetmap.org/0/0/0.png', 'image/', 'no street map ground'),
    @('Ground levels (Amazon open data)', 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/0/0/0.png', 'image/', 'no terrain'),
    @('Buildings around the site (Overpass)', 'https://overpass-api.de/api/status', 'text/plain', 'no surrounding buildings')
  )
  foreach ($s in $web) {
    $a = Open-Web $s[1] 'windows'
    if ("$($a.code)" -eq '200' -and $a.type -match $s[2]) { Add-Row 'PASS' $s[0] $(if ($s[1] -match 'arcgis') { 'the address can be reached. Whether pictures show depends on your ArcGIS key in BIMja.' } else { 'opens' }) }
    elseif ("$($a.code)" -match '^(429|5\d\d)$') { Add-Row 'NOT TESTED' $s[0] "the service was busy (HTTP $($a.code)). Try again later." }
    elseif ("$($a.code)" -eq 'Timeout') { Add-Row 'NOT TESTED' $s[0] 'there was no answer in 20 seconds. The service may be busy or the network may block it. Try again later.' }
    else { $c = $a.code; if ("$c" -eq '200') { $c = '200, wrong content' }; Add-Row 'FAIL' $s[0] "$(if ("$c" -match 'wrong') { 'another page came back, often a company block page' } else { Get-Words $c }). Without it: $($s[3])." }
  }
  # OpenAI's tunnel. tunnel-client does not read the Windows proxy settings, only the HTTPS_PROXY variable, else it goes direct.
  # Without a key OpenAI answers 401, which proves that the address is reached.
  $api = 'https://api.openai.com/v1/models'
  $edge = Open-Web $api 'windows'
  $edgeOk = "$($edge.code)" -eq '401'
  if (-not $full) {
    if ($edgeOk) { Add-Row 'NOT TESTED' 'OpenAI tunnel address (api.openai.com)' 'it opens with the Windows proxy settings, but the way tunnel-client goes could not be checked' }
    else { Add-Row 'FAIL' 'OpenAI tunnel address (api.openai.com)' "$(Get-Words $edge.code)" }
  } else {
    $px = $env:HTTPS_PROXY; $how = 'directly'
    if ($px) { $how = 'through the proxy in HTTPS_PROXY'; if ($px -notmatch '://') { $px = "http://$px" } } else { $px = 'none' }
    $tc = Open-Web $api $px
    if ("$($tc.code)" -eq '401') { Add-Row 'PASS' 'OpenAI tunnel address (api.openai.com)' "reached $how, the way tunnel-client goes" }
    elseif ($edgeOk) { Add-Row 'FAIL' 'OpenAI tunnel address (api.openai.com)' 'Edge can reach it but tunnel-client cannot, because it does not use the Windows proxy settings. The company proxy has to be given to it in HTTPS_PROXY.' }
    else { Add-Row 'FAIL' 'OpenAI tunnel address (api.openai.com)' "$(Get-Words $tc.code)" }
    $by = $tc.issuer; if (-not $by) { $by = $edge.issuer }
    if (-not $by) { Add-Row 'NOT TESTED' 'Company inspection of secure traffic' 'the certificate could not be read. Windows PowerShell 5.1 can read it.' }
    elseif ($by -match 'Google Trust Services|DigiCert|Let.s Encrypt|Cloudflare|Sectigo|GlobalSign|SSL Corporation|Amazon|Microsoft') { Add-Row 'PASS' 'Company inspection of secure traffic' 'none seen on the OpenAI address' }
    else { Add-Row 'NOT TESTED' 'Company inspection of secure traffic' 'it looks as if the company opens and checks traffic to OpenAI. tunnel-client trusts the certificates Windows trusts, so it may still work.' }
  }
  # What a script cannot tell
  Add-Row 'NOT TESTED' '3D speed' 'open BIMja in Edge and turn the model to see it'
  Add-Row 'NOT TESTED' 'Start at sign-in (optional)' 'nothing was put in your Startup folder, because security software can take that for an attack'
  Add-Row 'NOT TESTED' 'Tunnel linked to the office ChatGPT' 'this is set in the OpenAI account, not on this PC, so no script here can check or change it'
  $fails = @($script:rows | Where-Object { $_ -like 'FAIL*' }).Count
  $open = @($script:rows | Where-Object { $_ -like 'NOT TESTED*' }).Count
  $out = @('BIMja PC check', "$os. PowerShell $($PSVersionTable.PSVersion), $(if ($full) { 'not limited' } else { 'limited by a company rule' }). Running as admin: $admin.", "$($script:rows.Count - $fails - $open) PASS, $fails FAIL, $open NOT TESTED", '') + $script:rows
  $text = $out -join "`r`n"
  Write-Host ''
  Write-Host $text
  Write-Host ''
  Write-Host 'Select the list above with the mouse, copy it and paste it into the chat.'
} $BimjaFolder $PSScriptRoot
if ($PSCommandPath -and -not $env:CI) { [void](Read-Host 'Press Enter to close') }
