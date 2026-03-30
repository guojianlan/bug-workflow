import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium tracking-[0.02em] transition-colors",
  {
    variants: {
      variant: {
        default: "border-[#cfe1d4] bg-white/80 text-[#244c36]",
        success: "border-[#b9dfc6] bg-[#ecf8f0] text-[#256743]",
        warning: "border-[#efd9a9] bg-[#fff8e8] text-[#926512]",
        destructive: "border-[#f0c2be] bg-[#fff1ef] text-[#b3463d]",
        info: "border-[#d9e7de] bg-[#f5faf6] text-[#426251]"
      }
    },
    defaultVariants: {
      variant: "default"
    }
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps): React.JSX.Element {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
