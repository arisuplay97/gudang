import * as React from "react"

import { cn } from "@/lib/utils"

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[72px] w-full rounded-[10px] border-0 bg-card shadow-[inset_0_0_0_1px_hsl(var(--input)),var(--field-shadow)] transition-shadow hover:shadow-[inset_0_0_0_1px_hsl(var(--muted-foreground)/0.45),var(--field-shadow)] px-3.5 py-2.5 text-base placeholder:text-muted-foreground/80 focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1.5px_hsl(var(--ring)),var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
