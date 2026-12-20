import { useQueryClient } from '@tanstack/react-query'
import { ChevronsUpDown, LogOut, Monitor, Moon, Settings, Sun, User } from 'lucide-react'
import { useNavigate } from 'react-router'
import { apiFetch } from '../../lib/api.ts'
import { useMe } from '../../lib/use-me.ts'
import { useRegistry } from '../../registry.ts'
import { themeChoices } from '../../theme/theme.ts'
import type { ThemeChoice } from '../../theme/theme.ts'
import { useTheme } from '../../theme/theme-provider.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.tsx'
import { Skeleton } from '../ui/skeleton.tsx'
import { toast } from '../ui/toast.tsx'

const themeLabels: Record<ThemeChoice, { label: string; icon: typeof Sun }> = {
  light: { label: 'Light', icon: Sun },
  dark: { label: 'Dark', icon: Moon },
  system: { label: 'System', icon: Monitor },
}

/** Who is signed in, the theme choice and sign-out. */
export function AccountMenu() {
  const me = useMe()
  const { choice, setChoice } = useTheme()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { routes } = useRegistry()
  const email = me.data?.email
  const hasSettings = routes.some((route) => route.path === '/settings')

  async function signOut() {
    try {
      await apiFetch('/auth/sign-out', { method: 'POST' })
    } catch {
      toast({ title: 'Could not sign out', description: 'Try again.', variant: 'error' })
      return
    }
    queryClient.clear()
    await navigate('/sign-in', { replace: true })
  }

  return (
    // Not modal: the page behind stays in the accessibility tree, which a menu this small does not need to hide.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        className="flex h-12 w-full items-center gap-2 rounded-control px-2 text-left hover:bg-hover md:h-10"
        {...(email ? {} : { 'aria-label': 'Account menu' })}
      >
        <span
          aria-hidden
          className="flex size-7 shrink-0 items-center justify-center rounded-full border border-fg text-accent"
        >
          <User className="size-4" />
        </span>
        {email ? (
          <span className="min-w-0 flex-1 truncate">{email}</span>
        ) : (
          <Skeleton className="h-4 flex-1" />
        )}
        <ChevronsUpDown className="size-4 shrink-0 text-fg-muted" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top">
        {email && <DropdownMenuLabel>{email}</DropdownMenuLabel>}
        <DropdownMenuLabel className="font-display text-[0.8125rem] italic">
          Theme
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={choice}
          onValueChange={(value) => setChoice(value as ThemeChoice)}
        >
          {themeChoices.map((name) => {
            const { label, icon: Icon } = themeLabels[name]
            return (
              <DropdownMenuRadioItem key={name} value={name}>
                <Icon className="size-4 text-fg-muted" aria-hidden />
                {label}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {hasSettings && (
          <DropdownMenuItem onSelect={() => void navigate('/settings')}>
            <Settings className="size-4 text-fg-muted" aria-hidden />
            Settings
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut className="size-4 text-fg-muted" aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
