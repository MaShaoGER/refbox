export const EASE_INDUSTRIAL = [0.16, 1, 0.3, 1] as const;

export const EASE_EXIT = [0.25, 1, 0.5, 1] as const;

export const SPRING_TACTILE = {
  type: "spring",
  stiffness: 520,
  damping: 38,
  mass: 0.8,
} as const;

export const DURATION = {
  fast: 0.12,
  base: 0.18,
  panel: 0.22,
} as const;
