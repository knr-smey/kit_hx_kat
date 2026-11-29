"""Manual end-to-end test of the Script-to-Video pipeline (no HTTP).

Runs the full flow twice, with SFX + music on:
  1. AI voice
  2. a simulated uploaded/recorded voice (AI voice fed through the upload
     path, which exercises clean_audio + whisper alignment)

Usage (from backend/):  python -m scripts.test_pipeline [--estimate-only]
"""

from __future__ import annotations

import shutil
import sys

from app import config, store
from app.pipeline.parse_script import parse_script
from app.pipeline.run_job import run_script_to_video_job
from app.pipeline.scene_plan import build_with_ai_voice

TEST_SCRIPT = """នៅឆ្នាំ១៩៦៩ក្រុមវិស្វករបានបង្កើតបណ្តាញកុំព្យូទ័រដំបូងឈ្មោះ ARPANET។
[Visual: archival photo of a large ARPANET computer room, 1969]
សាកលវិទ្យាល័យ UCLA នៅទីក្រុង Los Angeles គឺជាទីតាំងដំបូងដែលបានតភ្ជាប់។
[Visual: map: UCLA campus, Los Angeles]
បន្ទាប់ពីនោះបណ្តាញនេះបានរីកចម្រើនយ៉ាងឆាប់រហ័សរហូតដល់ក្លាយជាអ៊ីនធឺណិតសព្វថ្ងៃ។
[Visual: timeline showing 1969 to 1990]
សូមតាមដានវីដេអូបន្ទាប់ដើម្បីដឹងប្រវត្តិបច្ចេកវិទ្យាបន្ថែម។
[Visual: CTA: subscribe for more tech history]"""

USER_ID = "test-user"
MUSIC = {"mode": "choose", "trackId": "soft-pad-loop"}


def _run(label: str, voice_source: dict) -> str:
    print(f"\n=== {label} ===")
    job = store.create_job(
        USER_ID,
        {
            "script": TEST_SCRIPT,
            "format": "short-9-16",
            "voiceSource": voice_source,
            "images": [],
            "sfxEnabled": True,
            "music": MUSIC,
        },
    )
    print("Job id:", job["id"])
    run_script_to_video_job(job)
    final = store.get_job(job["id"]) or {}
    print("Result:", final.get("progress"))
    return job["id"]


def main() -> None:
    config.ensure_dirs()
    results: list[tuple[str, str]] = []

    results.append(("Estimate (no voice)", _run("Estimate preview, SFX + music on", {"mode": "estimate"})))
    if "--estimate-only" not in sys.argv:
        results.append(("AI voice", _run("AI voice (female), SFX + music on", {"mode": "ai", "voice": "km-KH-SreymomNeural"})))

        prep = build_with_ai_voice(parse_script(TEST_SCRIPT), "km-KH-PisethNeural", config.WORK_DIR / "fake-recording-prep")
        upload_dir = config.UPLOADS_DIR / "fake-recording"
        upload_dir.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(prep.voice_wav_path, upload_dir / "voice-original.wav")
        voice = {"publicPath": "uploads/fake-recording/voice-original.wav", "originalName": "voice-original.wav", "kind": "voice"}
        results.append(("Uploaded voice", _run("Uploaded/recorded voice (simulated)", {"mode": "upload", "uploadedVoice": voice})))

    print("\n=== Results ===")
    for label, job_id in results:
        print(f"{label}: {config.RENDERS_DIR / job_id / 'video.mp4'}")


if __name__ == "__main__":
    main()
