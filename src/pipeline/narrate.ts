import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ElevenLabsClient } from "elevenlabs";
import { parseBuffer } from "music-metadata";
import type { AudioIndexEntry, AudioSegment, DemoConfig, Script } from "../types.js";

function computeHash(text: string, voiceId: string, modelId: string): string {
  return crypto.createHash("sha256").update(`${text}|${voiceId}|${modelId}`).digest("hex");
}

function loadAudioIndex(indexPath: string): Record<string, AudioIndexEntry> {
  if (!fs.existsSync(indexPath)) return {};
  return JSON.parse(fs.readFileSync(indexPath, "utf-8"));
}

function saveAudioIndex(indexPath: string, index: Record<string, AudioIndexEntry>): void {
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2));
}

async function getAudioDuration(buffer: Uint8Array): Promise<number> {
  const metadata = await parseBuffer(buffer, { mimeType: "audio/mpeg" });
  return Math.round((metadata.format.duration ?? 0) * 1000);
}

async function generateAudio(
  text: string,
  voiceId: string,
  modelId: string,
  apiKey: string,
): Promise<Uint8Array> {
  const client = new ElevenLabsClient({ apiKey });
  const stream = await client.textToSpeech.convert(voiceId, {
    text,
    model_id: modelId,
    output_format: "mp3_44100_128",
  });

  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    chunks.push(new Uint8Array(chunk));
  }
  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export async function narrate(
  script: Script,
  config: DemoConfig,
  options?: { noCache?: boolean },
): Promise<AudioSegment[]> {
  if (!config.elevenLabs.apiKey) {
    throw new Error(
      "ELEVENLABS_API_KEY not set. Add it to .env or demoscript.config.ts.",
    );
  }

  fs.mkdirSync(config.paths.audioCache, { recursive: true });

  const indexPath = path.join(config.paths.cache, "audio-index.json");
  const index = loadAudioIndex(indexPath);
  const results: AudioSegment[] = [];
  let apiCalls = 0;

  for (const segment of script.segments) {
    if (!segment.narration) continue;

    const { voiceId, modelId } = config.elevenLabs;
    const hash = computeHash(segment.narration, voiceId, modelId);
    const audioPath = path.join(config.paths.audioCache, `${hash}.mp3`);

    if (!options?.noCache && index[hash] && fs.existsSync(audioPath)) {
      results.push({
        segmentId: segment.id,
        hash,
        audioPath,
        durationMs: index[hash].durationMs,
      });
      continue;
    }

    const buffer = await generateAudio(
      segment.narration,
      voiceId,
      modelId,
      config.elevenLabs.apiKey,
    );
    fs.writeFileSync(audioPath, buffer as NodeJS.ArrayBufferView);
    apiCalls++;

    const durationMs = await getAudioDuration(buffer);

    index[hash] = {
      text: segment.narration,
      voiceId,
      modelId,
      durationMs,
      path: audioPath,
      createdAt: new Date().toISOString(),
    };
    saveAudioIndex(indexPath, index);

    results.push({ segmentId: segment.id, hash, audioPath, durationMs });
  }

  const totalMs = results.reduce((sum, r) => sum + r.durationMs, 0);
  console.log(
    `  ${results.length} segments, ${(totalMs / 1000).toFixed(1)}s total audio` +
    ` (${apiCalls} API calls, ${results.length - apiCalls} cached)`,
  );

  return results;
}
