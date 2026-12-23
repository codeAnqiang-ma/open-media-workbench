import { HyperframesMark } from "./HyperframesMark";

export function HyperframesLogo() {
  return (
    <span className="inline-flex shrink-0 items-center gap-2 select-none" aria-label="自媒体工作台">
      <HyperframesMark className="h-[19px] w-[19px] shrink-0" />
      <span className="hf-logo-word text-step-14 leading-none font-semibold tracking-[-0.02em] text-text-0">
        自媒体工作台
      </span>
    </span>
  );
}
