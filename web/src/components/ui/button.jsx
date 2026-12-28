// Local changes (BUILD_PLAN.md 5.2, 5.8): soft 16 px corners, flat fills (no shadow), outline variant
// with a 2 px Ink border, 48 px minimum tap target, size "field" (56 px, full width on phones),
// 3 px Blue focus ring, bold text.
import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border-2 border-transparent text-base font-bold transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-4 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        accent: "bg-accent text-accent-foreground",
        destructive: "bg-destructive text-destructive-foreground",
        outline: "border-foreground bg-background text-foreground",
        secondary: "bg-secondary text-secondary-foreground",
        ghost: "bg-transparent hover:bg-secondary",
        link: "bg-transparent text-primary underline underline-offset-4",
      },
      size: {
        default: "h-12 px-5 py-2",
        sm: "h-12 px-4 text-sm",
        lg: "h-14 px-8",
        field: "h-14 w-full px-6 sm:w-auto",
        icon: "h-12 w-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props}
    />
  )
})
Button.displayName = "Button"

export { Button, buttonVariants }
