// Local changes: sync-state variants (pending, synced, conflict) and programme variants
// (senior, child, maternal, pwd), BUILD_PLAN.md 5.6 and 5.9. Bold text, 13 px minimum.
import * as React from "react"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-1 text-[0.8125rem] font-bold transition-colors",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground",
        outline: "border-border bg-muted text-muted-foreground",
        pending: "border-transparent bg-pending text-pending-foreground",
        synced: "border-transparent bg-[var(--emerald-soft)] text-[var(--emerald)]",
        conflict: "border-transparent bg-destructive text-destructive-foreground",
        senior: "border-[var(--senior)] bg-[var(--senior-tint)] text-[var(--senior-ink)]",
        child: "border-[var(--child)] bg-[var(--child-tint)] text-[var(--child-ink)]",
        maternal: "border-[var(--maternal)] bg-[var(--maternal-tint)] text-[var(--maternal-ink)]",
        pwd: "border-[var(--pwd)] bg-[var(--pwd-tint)] text-[var(--pwd-ink)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant,
  ...props
}) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
