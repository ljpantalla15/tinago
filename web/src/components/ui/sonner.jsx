// Local changes: removed next-themes (not in BUILD_PLAN.md section 3). Light theme only,
// soft corners, no shadow, 48 px minimum height, bold text.
import { Toaster as Sonner } from "sonner"

const Toaster = ({
  ...props
}) => {
  return (
    <Sonner
      theme="light"
      position="top-center"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:min-h-12 group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:rounded-lg group-[.toaster]:border group-[.toaster]:border-border  group-[.toaster]:font-bold",
          description: "group-[.toast]:text-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-foreground",
        },
      }}
      {...props}
    />
  );
}

export { Toaster }
