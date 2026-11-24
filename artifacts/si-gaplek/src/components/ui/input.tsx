import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-[10px] border-0 bg-card shadow-[inset_0_0_0_1px_hsl(var(--input)),var(--field-shadow)] transition-shadow hover:shadow-[inset_0_0_0_1px_hsl(var(--muted-foreground)/0.45),var(--field-shadow)] px-3.5 py-1 text-base file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground/80 focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1.5px_hsl(var(--ring)),var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
