export interface ScriptCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

const SRT_TIME = /(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/;

function toSeconds(parts: string[]): number {
  const [h, m, s, ms] = parts.map(Number);
  return Math.round(((h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0) + (ms ?? 0) / 1000) * 100) / 100;
}

export function parseSrt(rawText: string): ScriptCue[] {
  const cues: ScriptCue[] = [];
  for (const block of rawText.replace(/^\uFEFF/, "").split(/\r?\n\s*\r?\n/)) {
    const lines = block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const timeIdx = lines.findIndex((l) => SRT_TIME.test(l));
    const m = timeIdx >= 0 ? SRT_TIME.exec(lines[timeIdx]!) : null;
    if (!m) continue;
    const text = lines
      .slice(timeIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (!text) continue;
    cues.push({
      index: cues.length + 1,
      startSec: toSeconds(m.slice(1, 5)),
      endSec: toSeconds(m.slice(5, 9)),
      text,
    });
  }
  return cues;
}
