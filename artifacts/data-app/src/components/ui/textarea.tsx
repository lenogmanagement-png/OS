import * as React from "react"

import { useModern } from "@/lib/style-scope"
import { cn } from "@/lib/utils"

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[60px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm", useModern("rounded-lg bg-card/70 shadow-xs transition-[color,box-shadow,border-color] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/20 focus-visible:border-ring/60 hover:border-ring/30"),
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
