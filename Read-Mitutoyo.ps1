param(
    [string]$Port = 'COM3',
    [ValidateRange(1, 3600)]
    [int]$IntervalSeconds = 1,
    [ValidateRange(0, 2147483647)]
    [int]$Count = 0
)

$serial = [System.IO.Ports.SerialPort]::new($Port, 9600)
try {
    $serial.Open()
    for ($sample = 0; $Count -eq 0 -or $sample -lt $Count; $sample++) {
        $clock = [System.Diagnostics.Stopwatch]::StartNew()
        $serial.DiscardInBuffer()
        $serial.Write("1`r")
        $response = ''
        while ($clock.ElapsedMilliseconds -lt 2500 -and !$response.Contains("`r")) {
            Start-Sleep -Milliseconds 25
            $response += $serial.ReadExisting()
        }

        $frame = ($response -split "`r", 2)[0]
        if ($frame -match '^01A([+-](?:\d+\.?\d*|\.\d+))$') {
            $reading = [decimal]::Parse($Matches[1], [Globalization.CultureInfo]::InvariantCulture)
            $reading.ToString([Globalization.CultureInfo]::InvariantCulture)
        } elseif ($frame.StartsWith('9')) {
            Write-Warning "The adapter reported a gauge error ($frame)."
        } else {
            Write-Warning "No complete measurement received on $Port."
        }

        $remaining = $IntervalSeconds * 1000 - $clock.ElapsedMilliseconds
        if ($remaining -gt 0 -and ($Count -eq 0 -or $sample + 1 -lt $Count)) {
            Start-Sleep -Milliseconds $remaining
        }
    }
} finally {
    $serial.Dispose()
}
