param(
    [string]$OutDir = "public\audio"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech

$fullOutDir = Join-Path (Get-Location) $OutDir
if (!(Test-Path $fullOutDir)) {
    New-Item -ItemType Directory -Path $fullOutDir -Force | Out-Null
}

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer

# Pick classic English Female voice (Microsoft Zira Desktop) if available
$voices = $synth.GetInstalledVoices()
$femaleVoice = $voices | Where-Object { $_.VoiceInfo.Name -like "*Zira*" -or ($_.VoiceInfo.Gender -eq "Female" -and $_.VoiceInfo.Culture.Name -like "en*") } | Select-Object -First 1
if ($femaleVoice) {
    $synth.SelectVoice($femaleVoice.VoiceInfo.Name)
    Write-Host "Selected voice: $($femaleVoice.VoiceInfo.Name)"
} else {
    Write-Host "Using default voice"
}

$synth.Volume = 100

$clips = @(
    @{ File = "0.wav"; Text = "Zero"; Rate = 2 },
    @{ File = "1.wav"; Text = "One"; Rate = 2 },
    @{ File = "2.wav"; Text = "Two"; Rate = 2 },
    @{ File = "3.wav"; Text = "Three"; Rate = 2 },
    @{ File = "4.wav"; Text = "Four"; Rate = 2 },
    @{ File = "5.wav"; Text = "Five"; Rate = 2 },
    @{ File = "6.wav"; Text = "Six"; Rate = 2 },
    @{ File = "7.wav"; Text = "Seven"; Rate = 2 },
    @{ File = "8.wav"; Text = "Eight"; Rate = 2 },
    @{ File = "9.wav"; Text = "Nine"; Rate = 2 },
    @{ File = "reserved.wav"; Text = "Song reserved"; Rate = 1 },
    @{ File = "invalid.wav"; Text = "Invalid song number"; Rate = 1 },
    @{ File = "already-reserved.wav"; Text = "Already reserved"; Rate = 1 },
    @{ File = "clear.wav"; Text = "Clear"; Rate = 2 },
    @{ File = "superstar.wav"; Text = "Congratulations! You are a superstar!"; Rate = 0 },
    @{ File = "great.wav"; Text = "Great performance! Bravo!"; Rate = 0 },
    @{ File = "good.wav"; Text = "Good job! Keep on singing!"; Rate = 0 },
    @{ File = "try-again.wav"; Text = "Nice try! Sing another song!"; Rate = 0 }
)

foreach ($clip in $clips) {
    $targetPath = Join-Path $fullOutDir $clip.File
    $synth.Rate = $clip.Rate
    $synth.SetOutputToWaveFile($targetPath)
    $synth.Speak($clip.Text)
    $synth.SetOutputToNull()
    Write-Host "Generated $($clip.File)"
}

$synth.Dispose()
Write-Host "All voiceover WAV files generated in $fullOutDir"
