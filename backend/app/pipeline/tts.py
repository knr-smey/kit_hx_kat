"""Khmer text-to-speech: Azure Speech when configured, Edge Read Aloud otherwise."""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from pathlib import Path

from .. import config
from .ffmpeg import duration_seconds, run_ffmpeg

log = logging.getLogger(__name__)


@dataclass
class TtsResult:
    wav_path: Path  # 16kHz mono WAV, ready for whisper.cpp and the render
    duration_seconds: float
    used_fallback: bool


def _has_azure_credentials() -> bool:
    return bool(config.AZURE_SPEECH_KEY and config.AZURE_SPEECH_REGION)


def _synthesize_with_azure(text: str, voice: str, out_file: Path) -> None:
    import azure.cognitiveservices.speech as speechsdk

    speech_config = speechsdk.SpeechConfig(subscription=config.AZURE_SPEECH_KEY, region=config.AZURE_SPEECH_REGION)
    speech_config.speech_synthesis_voice_name = voice
    speech_config.set_speech_synthesis_output_format(speechsdk.SpeechSynthesisOutputFormat.Riff24Khz16BitMonoPcm)
    audio_config = speechsdk.audio.AudioOutputConfig(filename=str(out_file))
    synthesizer = speechsdk.SpeechSynthesizer(speech_config=speech_config, audio_config=audio_config)
    result = synthesizer.speak_text_async(text).get()
    if result.reason != speechsdk.ResultReason.SynthesizingAudioCompleted:
        details = getattr(result, "cancellation_details", None)
        raise RuntimeError(f"Azure speech synthesis failed: {getattr(details, 'error_details', None) or result.reason}")


def _synthesize_with_edge_once(text: str, voice: str, out_file: Path) -> None:
    import edge_tts

    mp3_path = out_file.with_suffix(".mp3")
    asyncio.run(edge_tts.Communicate(text, voice).save(str(mp3_path)))
    run_ffmpeg(["-y", "-i", str(mp3_path), str(out_file)])


def _synthesize_with_edge(text: str, voice: str, out_file: Path, attempts: int = 3) -> None:
    """The Edge websocket occasionally closes early under rapid successive
    calls (one per beat); retry a couple of times before giving up."""
    last_error: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            _synthesize_with_edge_once(text, voice, out_file)
            return
        except Exception as err:  # noqa: BLE001
            last_error = err
            log.error("Edge Read Aloud attempt %d/%d failed: %s", attempt, attempts, err)
            if attempt < attempts:
                time.sleep(0.5 * attempt)
    assert last_error is not None
    raise last_error


def synthesize_voice(text: str, voice: str, work_dir: Path) -> TtsResult:
    work_dir.mkdir(parents=True, exist_ok=True)
    raw_wav = work_dir / "voice-raw.wav"
    wav_path = work_dir / "voice.wav"
    used_fallback = False

    if _has_azure_credentials():
        try:
            _synthesize_with_azure(text, voice, raw_wav)
        except Exception as err:  # noqa: BLE001
            log.error("Azure TTS failed, falling back to Edge Read Aloud: %s", err)
            used_fallback = True
    else:
        used_fallback = True

    if used_fallback:
        _synthesize_with_edge(text, voice, raw_wav)

    run_ffmpeg(["-y", "-i", str(raw_wav), "-ar", "16000", "-ac", "1", str(wav_path)])
    return TtsResult(wav_path=wav_path, duration_seconds=duration_seconds(wav_path), used_fallback=used_fallback)
