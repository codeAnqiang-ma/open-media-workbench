import { memo, useContext, type MouseEvent } from "react";
import { QuickShare } from "./share/QuickShare";
import { Camera } from "../icons/SystemIcons";
import { useStudioShellContext } from "../contexts/StudioContext";
import { usePanelLayoutContext } from "../contexts/PanelLayoutContext";
import { trackStudioEvent } from "../utils/studioTelemetry";
import { Button, buttonBase, buttonSizes, buttonVariants, cn, Tooltip } from "./ui";
import { Dock } from "./dock/Dock";
import { InspectorIcon } from "./icons/InspectorIcon";
import { HyperframesLogo } from "./ui/HyperframesLogo";
import { ShowThemeToggle, ThemeToggle } from "./ThemeToggle";

type StudioMode = "editor" | "workbench";

const STUDIO_MODES: ReadonlyArray<{ mode: StudioMode; name: string }> = [
  { mode: "workbench", name: "工作台" },
  { mode: "editor", name: "剪辑" },
];

/** The empty project `omw workbench open` starts the server with. */
const WORKBENCH_HOME_PROJECT = "omw-home";

interface StudioHeaderProps {
  captureFrameHref: string;
  captureFrameFilename: string;
  handleCaptureFrameClick: (event: MouseEvent<HTMLAnchorElement>) => void;
  refreshCaptureFrameTime: () => void;
  capturing?: boolean;
  inspectorButtonActive: boolean;
  inspectorPanelActive: boolean;
  onExport?: () => void;
  beforeShare?: () => Promise<void>;
  studioMode?: StudioMode;
  onStudioModeChange?: (mode: StudioMode) => void;
}

/**
 * Does the header's Inspector button open the panel, or close it?
 *
 * The dock has no separate "railed by window width" state (it shrinks panels,
 * never auto-hides the group), so `rightCollapsed` here is already the state
 * that decides whether the panel is actually showing.
 */
export function shouldOpenInspector(
  rightCollapsed: boolean,
  inspectorPanelActive: boolean,
): boolean {
  return rightCollapsed || !inspectorPanelActive;
}

// fallow-ignore-next-line complexity
export const StudioHeader = memo(function StudioHeader({
  captureFrameHref,
  captureFrameFilename,
  handleCaptureFrameClick,
  refreshCaptureFrameTime,
  capturing,
  inspectorButtonActive,
  inspectorPanelActive,
  onExport,
  beforeShare,
  studioMode = "editor",
  onStudioModeChange,
}: StudioHeaderProps) {
  const showThemeToggle = useContext(ShowThemeToggle);
  const { projectId, renderQueue } = useStudioShellContext();
  const { rightCollapsed, setRightCollapsed, setRightPanelTab } = usePanelLayoutContext();
  // Set when the workbench opened this project: the video's name says more than its folder's.
  const videoName = new URLSearchParams(window.location.search).get("video");
  const isRendering = renderQueue.isRendering;
  const ffmpegMissing = renderQueue.ffmpegMissing;

  return (
    <div className="flex items-center justify-between h-10 px-3 bg-surface border-b border-border-strong shrink-0">
      {/* Left: logo, then either the switch between the two views or, when the workbench was
          opened on its own, nothing: there is no edit project behind it. */}
      <div className="flex items-center gap-2.5">
        <HyperframesLogo />
        {projectId !== WORKBENCH_HOME_PROJECT && (
          <>
            {onStudioModeChange && (
              <div
                role="tablist"
                aria-label="视图"
                className="ml-2 inline-flex items-center gap-0.5 rounded-md border border-border-strong bg-bg-0 p-0.5"
              >
                {STUDIO_MODES.map(({ mode, name }) => (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    aria-selected={studioMode === mode}
                    onClick={() => onStudioModeChange(mode)}
                    className={cn(
                      "h-[22px] cursor-pointer rounded-[4px] px-2.5 text-step-11 transition-colors duration-hover",
                      studioMode === mode
                        ? "bg-on font-semibold text-accent-ink"
                        : "font-medium text-text-muted hover:text-text-0",
                    )}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
            {studioMode === "editor" && (
              <span className="text-step-12 font-medium text-text-1">{videoName || projectId}</span>
            )}
          </>
        )}
      </div>
      {/* Right: toolbar buttons (hide editor-only controls when in workbench mode) */}
      {studioMode === "workbench" ? (
        <div className="flex items-center gap-2">{showThemeToggle && <ThemeToggle />}</div>
      ) : (
        <div className="flex items-center gap-3">
          <div className="flex h-ctl items-center divide-x divide-border-strong overflow-hidden rounded-md border border-border-strong bg-bg-2">
            <Tooltip label={capturing ? "Capturing frame…" : "Capture current frame"} side="bottom">
              {/* A real download link, so it wears Button's recipe rather than being
                one: `download` on an <a> is what saves the frame, and no <button>
                can do that. `enabled:` never matches a link, so the ghost
                variant's hover look is repeated unprefixed here. */}
              <a
                href={captureFrameHref}
                download={captureFrameFilename}
                onClick={(e) => {
                  if (capturing) {
                    e.preventDefault();
                    return;
                  }
                  trackStudioEvent("toolbar_action", { action: "capture_frame" });
                  handleCaptureFrameClick(e);
                }}
                onFocus={refreshCaptureFrameTime}
                onPointerDown={refreshCaptureFrameTime}
                aria-disabled={capturing || undefined}
                className={cn(
                  buttonBase,
                  buttonVariants.ghost,
                  buttonSizes.md,
                  "h-full rounded-none max-[1000px]:px-2",
                  capturing
                    ? "text-text-4 cursor-default"
                    : "hover:bg-hover hover:text-text-0 active:scale-[0.98]",
                )}
                aria-label={capturing ? "Capturing frame" : "Capture current frame"}
              >
                {capturing ? (
                  <svg
                    className="animate-spin motion-reduce:animate-none h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                    />
                  </svg>
                ) : (
                  <Camera size={14} />
                )}
                <span className="max-[1000px]:hidden">{capturing ? "Capturing…" : "Capture"}</span>
              </a>
            </Tooltip>
            <Tooltip label="Inspector" side="bottom">
              <Button
                variant="ghost"
                aria-label="Inspector"
                aria-pressed={inspectorButtonActive}
                className={cn(
                  "h-full rounded-none",
                  inspectorButtonActive &&
                    "bg-on text-accent-ink enabled:hover:bg-on-hover enabled:hover:text-accent-ink",
                )}
                icon={<InspectorIcon size={16} />}
                onClick={() => {
                  if (shouldOpenInspector(rightCollapsed, inspectorPanelActive)) {
                    trackStudioEvent("panel_toggle", { panel: "inspector", collapsed: false });
                    setRightPanelTab("design");
                    setRightCollapsed(false);
                    return;
                  }
                  trackStudioEvent("panel_toggle", { panel: "inspector", collapsed: true });
                  // Keep the current selection when collapsing the Inspector — closing
                  // the panel shouldn't deselect the element.
                  setRightCollapsed(true);
                }}
              >
                Inspector
              </Button>
            </Tooltip>
          </div>
          {showThemeToggle && <ThemeToggle />}
          <Dock.WindowMenu />
          <QuickShare beforeShare={beforeShare} />
          <Tooltip
            label={
              ffmpegMissing
                ? "FFmpeg is not installed. Opens the Renders panel with the install command."
                : isRendering
                  ? "A render is already in progress"
                  : "Render and export this composition"
            }
            side="bottom"
          >
            <Button
              variant="primary"
              data-testid="header-export"
              disabled={isRendering}
              onClick={() => {
                if (isRendering) return;
                setRightPanelTab("renders");
                setRightCollapsed(false);
                // Without an encoder this render cannot finish, so the click
                // delivers the user to the prompt that fixes it instead of
                // queueing a job that exists only to fail. Disabling the button
                // would leave them staring at a dead control with no route to
                // the explanation.
                if (ffmpegMissing) return;
                onExport?.();
              }}
            >
              {isRendering ? "Rendering…" : "Export"}
            </Button>
          </Tooltip>
        </div>
      )}
    </div>
  );
});
