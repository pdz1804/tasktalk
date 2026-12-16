import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn.ts'

// 40 px tall on a phone for touch, a tighter 32 px with a mouse.
export const buttonStyles = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-semibold whitespace-nowrap transition duration-(--dur-fast) ease-(--ease-settle) select-none active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 text-base md:text-sm',
  {
    variants: {
      variant: {
        // The offset shadow is ink on paper: decoration that goes when pressed or off.
        primary:
          'bg-accent text-accent-fg shadow-[2px_2px_0_var(--fg)] hover:bg-accent-hover active:shadow-none disabled:shadow-none',
        secondary: 'border border-control bg-raised text-fg hover:bg-hover',
        ghost: 'text-fg hover:bg-hover',
        danger: 'bg-danger text-danger-fg hover:opacity-90',
      },
      size: {
        md: 'h-10 px-4 md:h-8 md:px-3',
        icon: 'size-10 md:size-8',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonStyles> {
  /** Renders the child element (a link, say) with the button's look instead of a `button`. */
  asChild?: boolean
}

export function Button({
  className,
  variant,
  size,
  asChild,
  type = 'button',
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot.Root : 'button'
  return (
    <Component
      className={cn(buttonStyles({ variant, size }), className)}
      {...(asChild ? {} : { type })}
      {...props}
    />
  )
}
