import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useTimeoutRetry } from '../../../src/web/features/editing/retry.tsx'
import { ApiError } from '../../../src/web/lib/api.ts'

const timedOut = new ApiError(0, 'TIMEOUT', 'The request took too long. Try again.')

describe('timed-out write recovery', () => {
  it('shows a failed state with controls when handling a refused resubmit rejects', async () => {
    const failed = vi.fn(async () => {
      throw new Error('Processing the refusal failed.')
    })
    const { result } = renderHook(() => useTimeoutRetry())
    act(() => {
      result.current.catchWrite(timedOut, {
        check: async () => 'not-applied',
        applied: vi.fn(),
        resubmit: async () => {
          throw new ApiError(500, 'INTERNAL', 'Something went wrong on the server.')
        },
        failed,
      })
    })
    act(() => result.current.tryAgain())
    await waitFor(() => expect(result.current.phase).toBe('ready'))

    act(() => result.current.resubmit())

    await waitFor(() => expect(result.current.phase).toBe('check-failed'))
    expect(result.current.busy).toBe(false)
    expect(failed).toHaveBeenCalledTimes(1)
    expect(result.current.message).toBeTruthy()

    act(() => result.current.tryAgain())

    await waitFor(() => expect(result.current.phase).toBe('ready'))
  })

  it('shows a failed state with controls when finishing an applied check rejects', async () => {
    const applied = vi.fn(async () => {
      throw new Error('Closing the dialog failed.')
    })
    const { result } = renderHook(() => useTimeoutRetry())
    act(() => {
      result.current.catchWrite(timedOut, {
        check: async () => 'applied',
        applied,
        resubmit: vi.fn(),
        failed: vi.fn(),
      })
    })

    act(() => result.current.tryAgain())

    await waitFor(() => expect(result.current.phase).toBe('check-failed'))
    expect(result.current.busy).toBe(false)
    expect(applied).toHaveBeenCalledTimes(1)
  })
})
