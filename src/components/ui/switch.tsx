"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Switch as SwitchPrimitive } from "radix-ui"

/**
 * Переключатель: зона нажатия 44×44 px (--size-touch) на всех устройствах,
 * внутри — визуальная дорожка 40×24 px (sm — 28×16). data-state Radix ставит
 * на корень (группа group/switch) и на бегунок.
 */
function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch inline-flex size-11 shrink-0 items-center justify-center rounded-full outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        data-slot="switch-track"
        className={cn(
          "pointer-events-none inline-flex items-center rounded-full p-0.5 shadow-xs",
          size === "default" ? "h-6 w-10" : "h-4 w-7",
          "group-data-[state=checked]/switch:bg-primary group-data-[state=unchecked]/switch:bg-input dark:group-data-[state=unchecked]/switch:bg-input/80"
        )}
      >
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className={cn(
            "pointer-events-none block rounded-full bg-background shadow-xs transition-transform duration-(--dur-fast) ease-out data-[state=unchecked]:translate-x-0 dark:data-[state=checked]:bg-primary-foreground dark:data-[state=unchecked]:bg-foreground",
            size === "default"
              ? "size-5 data-[state=checked]:translate-x-4"
              : "size-3 data-[state=checked]:translate-x-3"
          )}
        />
      </span>
    </SwitchPrimitive.Root>
  )
}

export { Switch }
