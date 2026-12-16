import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn.ts'

/** A faint ruled line, with light passing over it, that stands in for content on its way. Hidden from screen readers; the view around it says it is loading. */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      aria-hidden
      className={cn(
        'animate-shimmer rounded-control bg-[length:220%_100%]',
        'bg-[linear-gradient(100deg,color-mix(in_srgb,var(--control)_30%,transparent)_35%,color-mix(in_srgb,var(--control)_14%,transparent)_50%,color-mix(in_srgb,var(--control)_30%,transparent)_65%)]',
        className,
      )}
      {...props}
    />
  )
}
