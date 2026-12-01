import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-none border font-mono uppercase leading-none tracking-[0.06em] [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-line bg-g1 text-muted",
        solid: "border-line bg-g0 text-fg",
        amber: "border-accent bg-transparent text-accent",
        accent: "border-accent bg-transparent text-accent",
        success: "border-[#00B8A9] bg-transparent text-[#00B8A9]",
        danger: "border-danger bg-transparent text-danger",
        info: "border-[#3D7BFF] bg-transparent text-[#3D7BFF]",
        muted: "border-line bg-transparent text-subtle",
      },
      size: {
        sm: "h-5 px-2 text-[11px]",
        md: "h-6 px-2.5 text-[11px]",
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
