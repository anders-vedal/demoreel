import fs from "node:fs";
import type { AudioSegment, Script, SegmentTiming } from "../types.js";

const PAUSE_BEFORE_MS = 500;

const ASS_HEADER = `[Script Info]
Title: Demo Subtitles
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: SectionTitle,Arial,52,&H00FFFFFF,&H000000FF,&H00000000,&HA0000000,-1,0,0,0,100,100,2,0,3,0,0,8,60,60,50,1
Style: Subtitle,Arial,38,&H00FFFFFF,&H000000FF,&H00202020,&H80000000,0,0,0,0,100,100,0.5,0,1,2.5,1,2,80,80,50,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

/** Format milliseconds as ASS timestamp: H:MM:SS.cc (centiseconds) */
export function assTime(ms: number): string {
  const totalCs = Math.round(ms / 10);
  const cs = totalCs % 100;
  const totalSecs = Math.floor(totalCs / 100);
  const s = totalSecs % 60;
  const totalMins = Math.floor(totalSecs / 60);
  const m = totalMins % 60;
  const h = Math.floor(totalMins / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

/** Escape text for ASS format (newlines, braces) */
export function assEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}");
}

/**
 * Split narration into display chunks for subtitles.
 * Splits on sentence boundaries (. ! ?) and limits line length.
 */
export function splitNarration(text: string): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);

  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (current && (current + " " + sentence).length > 80) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = current ? current + " " + sentence : sentence;
    }
  }
  if (current.trim()) {
    chunks.push(current.trim());
  }

  const result: string[] = [];
  for (const chunk of chunks) {
    if (chunk.length > 100) {
      const mid = chunk.lastIndexOf(", ", Math.floor(chunk.length / 2));
      if (mid > 20) {
        result.push(chunk.slice(0, mid + 1).trim());
        result.push(chunk.slice(mid + 1).trim());
      } else {
        result.push(chunk);
      }
    } else {
      result.push(chunk);
    }
  }

  return result.length > 0 ? result : [text];
}

export interface SubtitleOptions {
  sectionTitleDurationMs?: number;
  sectionTitleFadeMs?: number;
}

/**
 * Generate an ASS subtitle file from script + recording timing data.
 *
 * Creates two layers:
 * - Section titles (top of screen): shown briefly at segment start
 * - Narration subtitles (bottom of screen): synced with audio
 */
export function generateSubtitles(
  script: Script,
  audioSegments: AudioSegment[],
  segmentTimings: SegmentTiming[],
  recordingStartMs: number,
  outputPath: string,
  options: SubtitleOptions = {},
): string {
  const titleDuration = options.sectionTitleDurationMs ?? 2800;
  const titleFade = options.sectionTitleFadeMs ?? 400;

  const audioMap = new Map(audioSegments.map((a) => [a.segmentId, a]));
  const timingMap = new Map(
    segmentTimings.map((t) => [t.segmentId, t.startMs - recordingStartMs]),
  );

  const contentSegments = script.segments.filter((s) => !s.isSetup);
  const lines: string[] = [];

  for (const segment of contentSegments) {
    const videoOffsetMs = timingMap.get(segment.id);
    if (videoOffsetMs == null) continue;

    const audio = audioMap.get(segment.id);
    const narrationStartMs = videoOffsetMs + PAUSE_BEFORE_MS;

    // --- Section title ---
    const titleStart = videoOffsetMs;
    const titleEnd = titleStart + titleDuration;
    const fadeTag = `{\\fad(${titleFade},${titleFade})}`;
    lines.push(
      `Dialogue: 1,${assTime(titleStart)},${assTime(titleEnd)},SectionTitle,,0,0,0,,${fadeTag}${assEscape(segment.heading)}`,
    );

    // --- Narration subtitles ---
    if (segment.narration && audio) {
      const chunks = splitNarration(segment.narration);
      const totalWords = segment.narration.split(/\s+/).length;
      const audioDuration = audio.durationMs;

      let offset = 0;
      for (const chunk of chunks) {
        const chunkWords = chunk.split(/\s+/).length;
        const chunkDuration = Math.round((chunkWords / totalWords) * audioDuration);
        const subStart = narrationStartMs + offset;
        const subEnd = subStart + chunkDuration;

        lines.push(
          `Dialogue: 0,${assTime(subStart)},${assTime(subEnd)},Subtitle,,0,0,0,,${assEscape(chunk)}`,
        );

        offset += chunkDuration;
      }
    }
  }

  const content = ASS_HEADER + lines.join("\n") + "\n";
  fs.writeFileSync(outputPath, content, "utf-8");
  return outputPath;
}
