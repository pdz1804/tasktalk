import { signInInputSchema, signUpInputSchema } from '../../../shared/auth.ts'
import { limits } from '../../../shared/limits.ts'

// Written out rather than imported from the router: the router loads every feature, so a feature
// importing it back would make a cycle that can break at load time. A test keeps the two equal.
export const SIGN_IN_PATH = '/sign-in'
export const SIGN_UP_PATH = '/sign-up'

export type AuthMode = 'sign-in' | 'sign-up'

/** Everything that differs between the two screens. */
export const screens = {
  'sign-in': {
    heading: 'Sign in',
    intro: 'Welcome back. Your tasks are where you left them.',
    endpoint: '/auth/sign-in',
    schema: signInInputSchema,
    passwordAutoComplete: 'current-password',
    passwordHint: undefined,
    submit: 'Sign in',
    submitting: 'Signing in…',
    switchPrompt: 'New to TaskTalk?',
    switchLabel: 'Create an account',
    switchTo: SIGN_UP_PATH,
  },
  'sign-up': {
    heading: 'Create your account',
    intro: 'A calm list you can click through or talk to.',
    endpoint: '/auth/sign-up',
    schema: signUpInputSchema,
    passwordAutoComplete: 'new-password',
    passwordHint: `${limits.password.min} to ${limits.password.max} characters.`,
    submit: 'Create account',
    submitting: 'Creating account…',
    switchPrompt: 'Already have an account?',
    switchLabel: 'Sign in',
    switchTo: SIGN_IN_PATH,
  },
} as const
