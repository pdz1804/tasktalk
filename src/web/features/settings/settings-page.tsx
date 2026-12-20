import { ChangePasswordSection } from './change-password.tsx'
import { DataSection } from './data-section.tsx'
import { DeleteAccountSection } from './delete-account.tsx'
import { SessionsSection } from './sessions-section.tsx'

export function SettingsPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-6 md:px-6 md:py-8">
      <h1 className="font-display text-3xl leading-tight font-medium tracking-tight">Settings</h1>
      <ChangePasswordSection />
      <SessionsSection />
      <DeleteAccountSection />
      <DataSection />
    </div>
  )
}
