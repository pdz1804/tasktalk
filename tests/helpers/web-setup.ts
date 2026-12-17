import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// The first render of a lazy screen can take several seconds in parallel jsdom runs.
configure({ asyncUtilTimeout: 10_000 })

// Testing Library only cleans up on its own when the test globals are on; they are not.
afterEach(cleanup)
