export const EASE_INDUSTRIAL = [0.16, 1, 0.3, 1] as const;

export const EASE_EXIT = [0.25, 1, 0.5, 1] as const;

export const SPRING_TACTILE = {
  type: "spring",
  stiffness: 520,
  damping: 38,
  mass: 0.8,
} as const;

export const SPRING_SOFT = {
  type: "spring",
  stiffness: 260,
  damping: 22,
} as const;

export const SPRING_POP = {
  type: "spring",
  stiffness: 420,
  damping: 18,
} as const;

export const SPRING_FLY = {
  type: "spring",
  stiffness: 360,
  damping: 34,
  mass: 0.9,
} as const;

export const SPRING_FLY_CLOSE = {
  type: "spring",
  stiffness: 440,
  damping: 38,
  mass: 0.85,
} as const;

export const STAGGER = 0.04;

export const CARD_STAGGER_LIMIT = 12;

export const DURATION = {
  fast: 0.12,
  base: 0.18,
  panel: 0.22,
} as const;

export const DURATION_TIER = {
  enter: 0.36,
  hover: 0.18,
  exit: 0.24,
  fastExit: 0.1,
} as const;
