import * as React from "react";
import { cn } from "@/lib/utils";

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "animate-shimmer rounded-none bg-[linear-gradient(90deg,#141516_0%,#202224_50%,#141516_100%)] bg-[length:800px_100%]",
        className
      )}
      {...props}
    />
  );
}
