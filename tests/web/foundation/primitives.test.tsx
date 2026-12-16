import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmptyState, ErrorState } from '../../../src/web/components/empty-state.tsx'
import { dialogBus, useDialogRequestOf } from '../../../src/web/lib/dialog-bus.ts'
import { Button } from '../../../src/web/components/ui/button.tsx'
import { Checkbox } from '../../../src/web/components/ui/checkbox.tsx'
import { Dialog, DialogContent, DialogTrigger } from '../../../src/web/components/ui/dialog.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../src/web/components/ui/dropdown-menu.tsx'
import { Input } from '../../../src/web/components/ui/input.tsx'
import { Select } from '../../../src/web/components/ui/select.tsx'
import { Skeleton } from '../../../src/web/components/ui/skeleton.tsx'
import { Toaster, toast } from '../../../src/web/components/ui/toast.tsx'
import { expectNoViolations } from '../../helpers/axe.ts'
import { expectPieceAccessible, stubBrowserApis } from './helpers.tsx'

beforeEach(() => stubBrowserApis())
afterEach(() => vi.unstubAllGlobals())

describe('Button', () => {
  it('is a button that Enter and Space press', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(<Button onClick={onClick}>Save</Button>)
    await user.tab()
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await user.keyboard(' ')
    expect(onClick).toHaveBeenCalledTimes(2)
  })

  it('does not submit a form unless told to, and ignores clicks while disabled', async () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault())
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(
      <form onSubmit={onSubmit}>
        <Button>Plain</Button>
        <Button type="submit">Send</Button>
        <Button disabled onClick={onClick}>
          Off
        </Button>
      </form>,
    )
    await user.click(screen.getByRole('button', { name: 'Plain' }))
    expect(onSubmit).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Off' }))
    expect(onClick).not.toHaveBeenCalled()
  })

  it('can give its look to a link', () => {
    render(
      <Button asChild>
        <a href="/x">Go</a>
      </Button>,
    )
    expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute('href', '/x')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('has no accessibility violations', async () => {
    const { container } = render(<Button>Save</Button>)
    await expectNoViolations(container)
  })
})

describe('Input', () => {
  it('is a text box with a label, reachable and typeable by keyboard', async () => {
    const user = userEvent.setup()
    render(
      <>
        <label htmlFor="title">Title</label>
        <Input id="title" />
      </>,
    )
    await user.tab()
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus()
    await user.keyboard('Pay rent')
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Pay rent')
  })

  it('has no accessibility violations, also when invalid', async () => {
    const { container } = render(
      <>
        <label htmlFor="e">Email</label>
        <Input id="e" aria-invalid="true" />
      </>,
    )
    await expectNoViolations(container)
  })
})

describe('Checkbox', () => {
  it('is widened to a 40 px touch target on a phone', () => {
    // An absolute layer is placed inside the 1 px border: 18 px of box plus 11 px on each side.
    render(<Checkbox aria-label="Done" />)
    expect(screen.getByRole('checkbox')).toHaveClass('max-md:after:-inset-[11px]')
  })

  it('has the checkbox role and Space toggles it', async () => {
    const user = userEvent.setup()
    function Host() {
      const [checked, setChecked] = useState(false)
      return (
        <Checkbox
          aria-label="Done"
          checked={checked}
          onCheckedChange={(c) => setChecked(c === true)}
        />
      )
    }
    const { container } = render(<Host />)
    const box = screen.getByRole('checkbox', { name: 'Done' })
    expect(box).not.toBeChecked()
    await user.tab()
    expect(box).toHaveFocus()
    await user.keyboard(' ')
    expect(box).toBeChecked()
    await expectNoViolations(container)
  })
})

describe('Checkbox tick', () => {
  const draws = () =>
    screen.getByRole('checkbox').querySelector('svg')?.classList.contains('[&_path]:animate-draw')

  it('stands still on a box that appears already ticked, and is drawn when ticked again', async () => {
    const user = userEvent.setup()
    render(<Checkbox aria-label="Done" defaultChecked />)
    expect(draws()).toBe(false)
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('checkbox'))
    expect(draws()).toBe(true)
  })

  it('is drawn when a click ticks the box', async () => {
    const user = userEvent.setup()
    render(<Checkbox aria-label="Done" />)
    await user.click(screen.getByRole('checkbox'))
    expect(draws()).toBe(true)
  })

  it('is drawn when the box is ticked from outside, and not when it was ticked at first', () => {
    const { rerender } = render(<Checkbox aria-label="Done" checked />)
    expect(draws()).toBe(false)
    rerender(<Checkbox aria-label="Done" checked={false} />)
    rerender(<Checkbox aria-label="Done" checked />)
    expect(draws()).toBe(true)
  })
})

describe('Select', () => {
  const options = [
    { value: 'low', label: 'Low' },
    { value: 'high', label: 'High' },
  ]

  it('opens with the keyboard, moves with the arrows and picks with Enter', async () => {
    const onValueChange = vi.fn()
    const user = userEvent.setup()
    render(
      <Select
        aria-label="Priority"
        options={options}
        onValueChange={onValueChange}
        placeholder="Pick"
      />,
    )
    const trigger = screen.getByRole('combobox', { name: 'Priority' })
    await user.tab()
    expect(trigger).toHaveFocus()
    await user.keyboard('{Enter}')
    const list = await screen.findByRole('listbox')
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Low', 'High'])
    await user.keyboard('{ArrowDown}')
    const marked = within(list).getByRole('option', { name: 'High' })
    expect(marked).toHaveAttribute('data-highlighted')
    // The shade alone is too faint to show where the keyboard is.
    expect(marked).toHaveClass('data-[highlighted]:shadow-[inset_0_0_0_2px_var(--accent)]')
    await user.keyboard('{Enter}')
    expect(onValueChange).toHaveBeenCalledWith('high')
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expect(trigger).toHaveFocus()
  })

  it('has no accessibility violations open or closed', async () => {
    const user = userEvent.setup()
    render(<Select aria-label="Priority" options={options} placeholder="Pick" />)
    await expectPieceAccessible(document.body)
    await user.click(screen.getByRole('combobox'))
    await screen.findByRole('listbox')
    await expectPieceAccessible(document.body)
  })
})

describe('Dialog', () => {
  function Host() {
    return (
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open</Button>
        </DialogTrigger>
        <DialogContent title="Rename project" description="Pick a new name.">
          <Input aria-label="Name" />
          <Button>Save</Button>
        </DialogContent>
      </Dialog>
    )
  }

  it('is a named modal that holds focus, closes with Escape and returns focus', async () => {
    const user = userEvent.setup()
    render(<Host />)
    const opener = screen.getByRole('button', { name: 'Open' })
    await user.click(opener)

    const dialog = await screen.findByRole('dialog', { name: 'Rename project' })
    expect(dialog).toHaveAccessibleDescription('Pick a new name.')
    expect(dialog).toContainElement(document.activeElement as HTMLElement)

    for (let i = 0; i < 6; i++) {
      await user.tab()
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(opener).toHaveFocus()
  })

  it('closes from its close button', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await user.click(await screen.findByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('has no accessibility violations when open', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await screen.findByRole('dialog')
    await expectPieceAccessible(document.body)
  })
})

describe('Dialog opened through the dialog bus', () => {
  function BusDialog() {
    const request = useDialogRequestOf('confirm')
    return (
      <Dialog open={request !== null} onOpenChange={(open) => !open && dialogBus.close()}>
        <DialogContent title={request?.title ?? ''}>
          <Button>Inside</Button>
        </DialogContent>
      </Dialog>
    )
  }

  it('gives focus back to the button that asked for it, on Escape and on its close button', async () => {
    const user = userEvent.setup()
    render(
      <>
        <Button
          onClick={() =>
            dialogBus.open({
              kind: 'confirm',
              title: 'Delete it?',
              confirmLabel: 'Delete',
              onConfirm: () => {},
            })
          }
        >
          Ask
        </Button>
        <BusDialog />
      </>,
    )
    const opener = screen.getByRole('button', { name: 'Ask' })

    await user.click(opener)
    await screen.findByRole('dialog', { name: 'Delete it?' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(opener).toHaveFocus())

    await user.click(opener)
    await user.click(await screen.findByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('gives focus back to the menu trigger when the request came from a menu item', async () => {
    const user = userEvent.setup()
    render(
      <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button>Row menu</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem
              onSelect={() =>
                dialogBus.open({
                  kind: 'confirm',
                  title: 'Delete it?',
                  confirmLabel: 'Delete',
                  onConfirm: () => {},
                })
              }
            >
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <BusDialog />
      </>,
    )
    const trigger = screen.getByRole('button', { name: 'Row menu' })
    await user.click(trigger)
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    await screen.findByRole('dialog', { name: 'Delete it?' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it('does not take focus for a dialog that has its own trigger', async () => {
    const user = userEvent.setup()
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Own trigger</Button>
        </DialogTrigger>
        <DialogContent title="Mine">
          <Button>Inside</Button>
        </DialogContent>
      </Dialog>,
    )
    await user.click(screen.getByRole('button', { name: 'Own trigger' }))
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Own trigger' })).toHaveFocus()
  })
})

describe('DropdownMenu', () => {
  it('opens with the keyboard, moves with the arrows, picks with Enter and Escape closes', async () => {
    const onSelect = vi.fn()
    const user = userEvent.setup()
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Actions</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Rename</DropdownMenuItem>
          <DropdownMenuItem onSelect={onSelect}>Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    )
    const trigger = screen.getByRole('button', { name: 'Actions' })
    await user.tab()
    await user.keyboard('{Enter}')
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(2)
    await expectPieceAccessible(document.body)

    await user.keyboard('{ArrowDown}')
    const marked = within(menu).getByRole('menuitem', { name: 'Delete' })
    expect(marked).toHaveAttribute('data-highlighted')
    expect(marked).toHaveClass('data-[highlighted]:shadow-[inset_0_0_0_2px_var(--accent)]')
    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(trigger).toHaveFocus()

    await user.keyboard('{Enter}')
    await screen.findByRole('menu')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })
})

describe('Toast', () => {
  it('announces a message, can be dismissed with the keyboard, and is accessible', async () => {
    const user = userEvent.setup()
    render(<Toaster />)
    act(() => toast({ title: 'Saved', description: 'Pay rent was updated.' }))

    expect(await screen.findByText('Saved')).toBeInTheDocument()
    expect(screen.getByText('Pay rent was updated.')).toBeInTheDocument()
    await expectPieceAccessible(document.body)

    await user.tab()
    const dismiss = screen.getByRole('button', { name: 'Dismiss' })
    dismiss.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByText('Saved')).toBeNull())
  })

  it('shows an error message too', async () => {
    render(<Toaster />)
    act(() => toast({ title: 'Could not save', variant: 'error' }))
    expect(await screen.findByText('Could not save')).toBeInTheDocument()
    await expectPieceAccessible(document.body)
  })
})

describe('Skeleton', () => {
  it('is hidden from assistive technology', () => {
    const { container } = render(<Skeleton className="h-4 w-20" data-testid="s" />)
    expect(screen.getByTestId('s')).toHaveAttribute('aria-hidden', 'true')
    return expectNoViolations(container)
  })
})

describe('EmptyState', () => {
  it('has a drawing that assistive technology skips, a heading and the next step', async () => {
    const { container } = render(
      <EmptyState title="No tasks yet" action={<Button>Add task</Button>} />,
    )
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('heading', { level: 2, name: 'No tasks yet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add task' })).toBeInTheDocument()
    await expectNoViolations(container)
  })

  it('draws nothing cheerful for a failed load', () => {
    const { container } = render(<ErrorState onRetry={() => {}} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
    expect(container.querySelector('svg')).toBeNull()
  })
})
