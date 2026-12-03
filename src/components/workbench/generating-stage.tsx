import { useIsPresent } from "motion/react";

const CORNERS = [
  { position: "top-1.5 left-1.5 border-t border-l", delay: 0 },
  { position: "top-1.5 right-1.5 border-t border-r", delay: 42 },
  { position: "right-1.5 bottom-1.5 border-r border-b", delay: 76 },
  { position: "bottom-1.5 left-1.5 border-b border-l", delay: 102 },
];

export function GeneratingStage({
  modelId,
  label,
  elapsedSec,
}: {
  modelId: string;
  label: string;
  elapsedSec: number;
}) {
  const isPresent = useIsPresent();

  return (
    <div
      className="relative flex h-full min-h-[320px] w-full flex-col items-center justify-center overflow-hidden px-4 py-8"
      data-exiting={!isPresent || undefined}
      aria-hidden={!isPresent || undefined}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute inset-x-0 top-1/2 h-px bg-line/45" />
        <div className="absolute inset-y-0 left-1/2 w-px bg-line/45" />
        <div className="generation-stage-scan absolute inset-0">
          <div className="generation-stage-trail absolute inset-x-0 bottom-0" />
        </div>
      </div>

      <div className="relative w-full max-w-[360px] border border-line bg-g0/95 px-5 py-6 text-center">
        {CORNERS.map(({ position, delay }) => (
          <span
            key={position}
            aria-hidden="true"
            className={`generation-stage-corner absolute size-2 border-accent/80 ${position}`}
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
        <div aria-hidden="true" className="relative mx-auto grid size-14 place-items-center border border-line bg-g1">
          <div className="absolute inset-x-1 top-1/2 h-px bg-line/60" />
          <div className="absolute inset-y-1 left-1/2 w-px bg-line/60" />
          <div className="generation-stage-reticle size-7 border border-accent/80" />
          <div className="generation-stage-beacon absolute size-2 bg-accent" />
        </div>

        <p className="mt-4 text-sm font-medium text-fg">{label}</p>
        {modelId && <p className="mt-1 break-words font-mono text-xs text-muted">{modelId}</p>}
        <p className="mt-3 text-xs text-muted">已耗时 <span className="font-mono">{elapsedSec} s</span></p>
      </div>
    </div>
  );
}
