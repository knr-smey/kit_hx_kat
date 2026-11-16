/**
 * Manual test harness for the Script-to-Video pipeline. Runs the full
 * queued -> voice/clean -> timing -> scenes -> mix -> render flow twice,
 * once with AI voice and once simulating an uploaded/recorded voice, both
 * with SFX + music on. Run with: npm run test:s2v
 */
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { createJob, RENDERS_DIR, UPLOADS_DIR } from "../src/lib/scriptToVideo/jobStore";
import { runScriptToVideoJob } from "../src/lib/scriptToVideo/pipeline/runJob";
import { buildScenePlanWithAiVoice } from "../src/lib/scriptToVideo/pipeline/buildScenePlan";
import { parseScript } from "../src/lib/scriptToVideo/parseScript";
import type { ScriptToVideoInput } from "../src/lib/scriptToVideo/types";

const TEST_SCRIPT = `នៅឆ្នាំ១៩៦៩ក្រុមវិស្វករបានបង្កើតបណ្តាញកុំព្យូទ័រដំបូងឈ្មោះ ARPANET។
[Visual: archival photo of a large ARPANET computer room, 1969]
សាកលវិទ្យាល័យ UCLA នៅទីក្រុង Los Angeles គឺជាទីតាំងដំបូងដែលបានតភ្ជាប់។
[Visual: map: UCLA campus, Los Angeles]
បន្ទាប់ពីនោះបណ្តាញនេះបានរីកចម្រើនយ៉ាងឆាប់រហ័សរហូតដល់ក្លាយជាអ៊ីនធឺណិតសព្វថ្ងៃ។
[Visual: timeline showing 1969 to 1990]
សូមតាមដានវីដេអូបន្ទាប់ដើម្បីដឹងប្រវត្តិបច្ចេកវិទ្យាបន្ថែម។
[Visual: CTA: subscribe for more tech history]`;

const USER_ID = "test-user";

async function runAiVoiceTest() {
  console.log("\n=== Test 1: AI voice (female), SFX + music on ===");
  const input: ScriptToVideoInput = {
    script: TEST_SCRIPT,
    format: "short-9-16",
    voiceSource: { mode: "ai", voice: "km-KH-SreymomNeural" },
    images: [],
    sfxEnabled: true,
    music: { mode: "choose", trackId: "soft-pad-loop" },
  };
  const job = await createJob(USER_ID, input);
  console.log("Job id:", job.id);
  await runScriptToVideoJob(job);
  return job.id;
}

/**
 * There's no microphone in this environment, so we stand in a "recording"
 * by synthesizing the same script once with AI voice and feeding *that*
 * audio through the upload path — this still genuinely exercises
 * cleanAudio.ts + the whole-file whisper alignment code, just not with a
 * real human voice.
 */
async function runUploadVoiceTest() {
  console.log("\n=== Test 2: uploaded/recorded voice (simulated), SFX + music on ===");

  const parsed = parseScript(TEST_SCRIPT);
  const prepDir = path.join(RENDERS_DIR, "fake-recording-prep");
  const prep = await buildScenePlanWithAiVoice(parsed, "km-KH-PisethNeural", prepDir);

  const fakeJobId = "fake-recording";
  await mkdir(path.join(UPLOADS_DIR, fakeJobId), { recursive: true });
  const uploadedPath = path.join(UPLOADS_DIR, fakeJobId, "voice-original.wav");
  await copyFile(prep.voiceWavPath, uploadedPath);

  const input: ScriptToVideoInput = {
    script: TEST_SCRIPT,
    format: "short-9-16",
    voiceSource: {
      mode: "upload",
      uploadedVoice: {
        publicPath: `uploads/${fakeJobId}/voice-original.wav`,
        originalName: "voice-original.wav",
        kind: "voice",
      },
    },
    images: [],
    sfxEnabled: true,
    music: { mode: "choose", trackId: "soft-pad-loop" },
  };
  const job = await createJob(USER_ID, input);
  console.log("Job id:", job.id);
  await runScriptToVideoJob(job);
  return job.id;
}

async function main() {
  const results: { label: string; jobId: string }[] = [];

  const aiJobId = await runAiVoiceTest();
  results.push({ label: "AI voice", jobId: aiJobId });

  const uploadJobId = await runUploadVoiceTest();
  results.push({ label: "Uploaded/recorded voice", jobId: uploadJobId });

  console.log("\n=== Results ===");
  for (const r of results) {
    console.log(`${r.label}: public/renders/${r.jobId}/video.mp4`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
