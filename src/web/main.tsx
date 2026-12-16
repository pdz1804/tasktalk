import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

/** The page shown until the app shell replaces it. */
export function Root() {
  return (
    <main>
      <h1>TaskTalk</h1>
      <p>Chat with your tasks.</p>
    </main>
  )
}

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  )
}
