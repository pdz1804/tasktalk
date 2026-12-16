import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn.ts'

export const controlStyles =
  'w-full rounded-control border border-control bg-raised px-3 text-base text-fg md:text-sm aria-invalid:border-danger disabled:opacity-50'

export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return <input type={type} className={cn(controlStyles, 'h-10 md:h-8', className)} {...props} />
}
