import type { FeatureRoute } from '../../registry.ts'
import { AuthPage } from './auth-page.tsx'
import { SIGN_IN_PATH, SIGN_UP_PATH } from './screens.ts'

// The key makes moving between the two screens start a fresh form instead of carrying state over.
export const routes: FeatureRoute[] = [
  { path: SIGN_IN_PATH, element: <AuthPage key="in" mode="sign-in" />, public: true, guest: true },
  { path: SIGN_UP_PATH, element: <AuthPage key="up" mode="sign-up" />, public: true, guest: true },
]
