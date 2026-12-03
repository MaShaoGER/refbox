"use client";

import { usePathname } from "next/navigation";
import { useCallback, useState } from "react";

type SectionDotFeedbackTone = "update" | "success" | "error";

export type SectionDotFeedback = {
  sequence: number;
  tone: SectionDotFeedbackTone;
};

export function useSectionDotFeedback() {
  const [feedback, setFeedback] = useState<SectionDotFeedback>();
  const signal = useCallback((tone: SectionDotFeedbackTone) => {
    setFeedback((current) => ({ sequence: (current?.sequence ?? 0) + 1, tone }));
  }, []);
  return [feedback, signal] as const;
}

export function SectionDotField({
  active = false,
  feedback,
}: {
  active?: boolean;
  feedback?: SectionDotFeedback;
}) {
  const pathname = usePathname();

  return (
    <span className="section-dot-field" aria-hidden="true">
      <span className="section-dot-sweep" key={pathname} />
      {active && <span className="section-dot-activity" />}
      {feedback && <span className="section-dot-feedback" data-tone={feedback.tone} key={feedback.sequence} />}
    </span>
  );
}
