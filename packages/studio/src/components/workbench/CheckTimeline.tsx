import { ListChecks } from "@phosphor-icons/react";
import type { MouseEvent } from "react";
import { cn } from "../ui";
import { Panel } from "./parts";
import { formatDuration, type AuditFinding } from "./workbenchApi";

const TRACKS: ReadonlyArray<{ domain: AuditFinding["domain"]; name: string }> = [
  { domain: "video", name: "画面" },
  { domain: "audio", name: "声音" },
  { domain: "subtitle", name: "字幕" },
];

const NICE_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];

function tickTimes(durationSec: number): number[] {
  const step = NICE_STEPS.find((s) => durationSec / s <= 10) ?? 3600;
  // A label is centred on its tick, so one too close to the end would be cut off.
  const last = durationSec - step * 0.3;
  return Array.from({ length: Math.floor(last / step) + 1 }, (_, i) => i * step);
}

interface CheckTimelineProps {
  durationSec: number;
  now: number;
  findings: AuditFinding[];
  checked: boolean;
  picked: string | null;
  hasSubtitle: boolean;
  onSeek: (sec: number) => void;
  onPick: (finding: AuditFinding) => void;
}

/** Where in the video each problem sits, laid out like the editor's timeline. */
export function CheckTimeline(props: CheckTimelineProps) {
  const { durationSec, now, findings, checked, picked, hasSubtitle, onSeek, onPick } = props;
  const total = Math.max(0.1, durationSec);
  const percent = (sec: number) => `${Math.min(100, Math.max(0, (sec / total) * 100))}%`;
  const seekFrom = (e: MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onSeek(Math.min(total, Math.max(0, ((e.clientX - box.left) / box.width) * total)));
  };
  const emptyNote = (domain: AuditFinding["domain"]) =>
    !checked
      ? "还没有检查"
      : domain === "subtitle" && !hasSubtitle
        ? "没有字幕文件"
        : "没有发现问题";

  return (
    <Panel
      title="时间线"
      icon={ListChecks}
      className="shrink-0"
      actions={
        <span className="pr-1.5 font-mono text-step-11 tabular-nums text-text-muted">
          {formatDuration(now)} / {formatDuration(durationSec)}
        </span>
      }
    >
      <div className="grid grid-cols-[52px_1fr] pr-4">
        <span className="border-b border-border" />
        <div
          className="relative h-6 cursor-pointer border-b border-border"
          onClick={seekFrom}
          role="presentation"
        >
          {tickTimes(total).map((t) => (
            <span
              key={t}
              style={{ left: percent(t) }}
              className="absolute bottom-0 h-1.5 border-l border-border-strong"
            >
              <span className="absolute -top-3.5 left-0 -translate-x-1/2 font-mono text-step-10 tabular-nums text-text-muted first:translate-x-0">
                {formatDuration(t)}
              </span>
            </span>
          ))}
        </div>
        <div className="flex flex-col">
          {TRACKS.map((t) => (
            <span
              key={t.domain}
              className="flex h-8 items-center justify-center border-r border-border text-step-11 text-text-2"
            >
              {t.name}
            </span>
          ))}
        </div>
        <div className="relative cursor-pointer" onClick={seekFrom} role="presentation">
          {TRACKS.map((t) => {
            const own = findings.filter((f) => f.domain === t.domain && f.startSec !== null);
            return (
              <div key={t.domain} className="relative h-8 border-b border-border last:border-b-0">
                {own.length === 0 && (
                  <span className="absolute inset-0 flex items-center pl-3 text-step-11 text-text-off">
                    {emptyNote(t.domain)}
                  </span>
                )}
                {own.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    title={`${formatDuration(f.startSec ?? 0)} ${f.category}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPick(f);
                    }}
                    style={{
                      left: percent(f.startSec ?? 0),
                      width: `max(8px, ${percent((f.endSec ?? 0) - (f.startSec ?? 0))})`,
                    }}
                    className={cn(
                      "absolute inset-y-1.5 cursor-pointer overflow-hidden rounded-sm border text-left",
                      f.level === "red"
                        ? "border-danger bg-danger/70"
                        : "border-container bg-container/55",
                      picked === f.id && "outline-solid outline-2 outline-offset-1 outline-text-0",
                    )}
                  />
                ))}
              </div>
            );
          })}
          <span
            style={{ left: percent(now) }}
            className="pointer-events-none absolute -top-1 bottom-0 w-px bg-playhead"
          >
            <span className="absolute -left-[4px] -top-1 h-2 w-[9px] rounded-[2px] bg-playhead" />
          </span>
        </div>
      </div>
    </Panel>
  );
}
