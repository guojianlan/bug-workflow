import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-all duration-200 outline-none focus-visible:ring-2 focus-visible:ring-[#8bc9aa]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-[linear-gradient(135deg,#4ca86c_0%,#2d7f52_100%)] text-white shadow-[0_14px_34px_rgba(76,168,108,0.24)] hover:brightness-[1.03]",
        secondary:
          "border border-[#d8e8dd] bg-white/90 text-[#1d4d36] shadow-[0_10px_28px_rgba(90,133,105,0.08)] hover:bg-[#f7fbf8]",
        outline: "border border-[#cfe1d4] bg-transparent text-[#335f47] hover:bg-white/70",
        ghost: "bg-transparent text-[#406551] hover:bg-white/65",
        destructive:
          "bg-[linear-gradient(135deg,#d96a5f_0%,#bf4c44_100%)] text-white shadow-[0_14px_34px_rgba(191,76,68,0.2)] hover:brightness-[1.03]"
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 px-3.5",
        lg: "h-11 px-5 text-[15px]",
        icon: "size-10 rounded-full"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "default"
    }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";

    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
