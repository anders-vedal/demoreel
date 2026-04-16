import type { AudioSegment, DemoConfig, Script } from "../types.js";
import { generateTtsSegments } from "./tts.js";

export async function narrate(
  script: Script,
  config: DemoConfig,
  options?: { noCache?: boolean },
): Promise<AudioSegment[]> {
  if (!config.narration) {
    console.log("  Narration disabled — producing silent video");
    return [];
  }

  const inputs = script.segments
    .filter((s) => s.narration)
    .map((s) => ({ id: s.id, text: s.narration }));

  return generateTtsSegments(inputs, config, options);
}
