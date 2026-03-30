import * as React from "react";
import { cn } from "../../lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(({ className, type, ...props }, ref) => {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        "flex h-11 w-full rounded-2xl border border-[#d7e7dc] bg-white/80 px-4 py-2 text-sm text-[#173327] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] outline-none transition-colors placeholder:text-[#8ba08f] focus-visible:border-[#8bc9aa] focus-visible:ring-4 focus-visible:ring-[#dff1e6]",
        className
      )}
      {...props}
    />
  );
});
Input.displayName = "Input";

export { Input };
