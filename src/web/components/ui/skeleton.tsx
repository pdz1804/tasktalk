import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn.ts'

/** A grey block that stands in for content on its way. Hidden from screen readers; the view around it says it is loading. */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div aria-hidden className={cn('animate-pulse rounded-md bg-hover', className)} {...props} />
  )
}
