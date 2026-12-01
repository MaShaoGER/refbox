import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cn } from "@/lib/utils";

export const fieldBase =
  "w-full rounded-none border border-line bg-g1 text-sm text-fg placeholder:text-subtle transition-[border-color,box-shadow,background-color] duration-150 outline-none hover:border-subtle focus:border-accent focus:shadow-[inset_0_0_0_1px_var(--accent)] disabled:cursor-not-allowed disabled:opacity-45";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", error, ...props }, ref) => {
    const isError = error || props["aria-invalid"] === true || props["aria-invalid"] === "true";
    return (
      <input
        ref={ref}
        type={type}
        aria-invalid={error ? true : props["aria-invalid"]}
        className={cn(
          fieldBase,
          "h-10 px-3",
          isError && "border-danger animate-input-shake focus:border-danger focus:shadow-[inset_0_0_0_1px_var(--color-danger)]",
          className
        )}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export const Label = React.forwardRef<
  React.ComponentRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root>
>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root
    ref={ref}
    className={cn("font-mono text-[11px] uppercase tracking-[0.08em] text-muted select-none", className)}
    {...props}
  />
));
Label.displayName = "Label";

export function Field({
  label,
  hint,
  htmlFor,
  required,
  className,
  children,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {required && <span className="ml-1 text-accent">*</span>}
      </Label>
      {children}
      {hint && <p className="text-xs leading-relaxed text-muted">{hint}</p>}
    </div>
  );
}
