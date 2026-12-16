import { Check } from 'lucide-react'
import { Checkbox as CheckboxPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn.ts'

/** A 20 px box with a 40 px touch area on a phone. Give it a label or an `aria-label`. */
export function Checkbox({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        'relative inline-flex size-5 shrink-0 items-center justify-center rounded-check border border-control bg-raised text-accent-fg transition-colors duration-(--dur-fast) ease-(--ease-settle)',
        'max-md:after:absolute max-md:after:-inset-[11px] max-md:after:content-[""]',
        'data-[state=checked]:border-accent data-[state=checked]:bg-accent disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator>
        {/* The tick is drawn like a pen stroke. */}
        <Check
          className="size-3.5 stroke-[3.2] [&_path]:animate-draw [&_path]:[stroke-dasharray:24]"
          aria-hidden
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}
