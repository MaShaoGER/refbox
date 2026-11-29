import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-full border font-medium leading-none [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-white/[0.08] bg-white/[0.06] text-ivory/85",
        solid: "border-transparent bg-black/55 text-ivory backdrop-blur-md",
        amber: "border-amber/25 bg-amber/10 text-amber",
        success: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
        danger: "border-red-400/20 bg-red-400/10 text-red-300",
        info: "border-sky-400/20 bg-sky-400/10 text-sky-300",
        muted: "border-white/[0.06] bg-transparent text-muted",
      },
      size: {
        sm: "h-5 px-2 text-[10.5px]",
        md: "h-6 px-2.5 text-xs",
      },
    },
    defaultVariants: { variant: "default", size: "md" },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}
