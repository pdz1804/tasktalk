import type { ReactNode } from 'react'

export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-line pt-6">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="font-display text-xl leading-tight font-medium">
          {title}
        </h2>
        {description && <p className="text-fg-muted">{description}</p>}
      </div>
      {children}
    </section>
  )
}
