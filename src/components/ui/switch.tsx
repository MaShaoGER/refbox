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
      "peer inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-line bg-g3 p-0.5 transition-[color,background-color,border-color] duration-180 ease-[var(--ease-out-expo)] outline-none focus-visible:outline-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 data-[state=checked]:border-accent data-[state=checked]:bg-accent",
      className
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb className="pointer-events-none block size-3.5 rounded-full bg-fg transition-[transform,background-color] duration-180 ease-[var(--ease-out-expo)] data-[state=checked]:translate-x-4 data-[state=checked]:bg-black" />
  </SwitchPrimitive.Root>
));
Switch.displayName = "Switch";
