"use client";

import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

export const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={cn(
      "peer inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-white/[0.1] bg-white/[0.08] p-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-amber/40 disabled:cursor-not-allowed disabled:opacity-45 data-[state=checked]:border-amber/60 data-[state=checked]:bg-amber",
      className
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb className="pointer-events-none block size-3.5 rounded-full bg-ivory shadow-sm transition-transform duration-200 data-[state=checked]:translate-x-4 data-[state=checked]:bg-canvas" />
  </SwitchPrimitive.Root>
));
Switch.displayName = "Switch";
