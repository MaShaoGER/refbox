import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-none text-sm font-medium transition-[color,background-color,border-color,opacity,transform,box-shadow,filter] duration-150 ease-[var(--ease-press)] outline-none focus-visible:outline-1 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "swiss-glow-accent bg-accent text-black font-bold tracking-[0.02em] hover:opacity-95 [@media(hover:hover)]:hover:-translate-y-[1px] active:scale-[0.97] active:brightness-95",
        accent:
          "swiss-glow-accent bg-accent text-black font-bold tracking-[0.02em] hover:opacity-95 [@media(hover:hover)]:hover:-translate-y-[1px] active:scale-[0.97] active:brightness-95",
        secondary:
          "swiss-bevel border border-line bg-transparent text-fg hover:bg-g2 active:scale-[0.97] active:brightness-95",
        outline:
          "swiss-bevel border border-line bg-transparent text-fg hover:bg-g2 active:scale-[0.97] active:brightness-95",
        ghost: "text-muted hover:bg-g2 hover:text-fg active:scale-[0.97] active:brightness-95",
        danger:
          "border border-danger/70 bg-transparent text-danger hover:bg-danger hover:text-black active:scale-[0.97] active:brightness-95",
        link: "text-accent underline-offset-4 hover:underline px-0 h-auto",
      },
      size: {
        sm: "h-9 px-3 text-xs",
        md: "h-11 px-5",
        lg: "h-11 px-6 text-[15px]",
        icon: "size-11",
        "icon-sm": "size-9",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild = false, loading, disabled, children, ...props },
    ref
  ) => {
    if (asChild) {
      return (
        <Slot
          ref={ref}
          className={cn(buttonVariants({ variant, size }), className)}
          {...props}
        >
          {children}
        </Slot>
      );
    }
    return (
      <button
        ref={ref}
        className={cn(
          buttonVariants({ variant, size }),
          loading && "[&_svg:not([data-button-spinner])]:hidden",
          className
        )}
        disabled={disabled || loading}
        data-loading={loading ? "true" : undefined}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading && <Loader2 data-button-spinner="" className="animate-spin" />}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";
