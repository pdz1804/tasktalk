import { describe, expect, it } from 'vitest'
import { formatDay, groupTasks } from '../../../src/web/features/tasks/grouping.ts'
import type { TaskGroup } from '../../../src/web/features/tasks/grouping.ts'
import { makeTask } from './fixtures.ts'

const today = '2026-03-10'

const due = (title: string, dueDate: string | null) => makeTask({ id: title, title, dueDate })

const shape = (groups: TaskGroup[]) =>
  groups.map((group) => [group.title, group.tasks.map((task) => task.title)])

describe('grouping by due date', () => {
  it('splits at yesterday, today, the next seven days, later and no date', () => {
    const tasks = [
      due('none', null),
      due('eighth day', '2026-03-18'),
      due('seventh day', '2026-03-17'),
      due('tomorrow', '2026-03-11'),
      due('today', '2026-03-10'),
      due('yesterday', '2026-03-09'),
    ]
    expect(shape(groupTasks(tasks, 'inbox', today))).toEqual([
      ['Overdue', ['yesterday']],
      ['Today', ['today']],
      ['This week', ['seventh day', 'tomorrow']],
      ['Later', ['eighth day']],
      ['No date', ['none']],
    ])
  })

  it('leaves empty groups out', () => {
    expect(shape(groupTasks([due('a', null)], 'project', today))).toEqual([['No date', ['a']]])
    expect(groupTasks([], 'label', today)).toEqual([])
  })

  it('sorts a group by priority, highest first, then title whatever the case', () => {
    const tasks = [
      makeTask({ id: '1', title: 'beta', priority: 'medium' }),
      makeTask({ id: '2', title: 'Zulu', priority: 'urgent' }),
      makeTask({ id: '3', title: 'Alpha', priority: 'medium' }),
      makeTask({ id: '4', title: 'low one', priority: 'low' }),
      makeTask({ id: '5', title: 'high one', priority: 'high' }),
    ]
    expect(groupTasks(tasks, 'inbox', today)[0]?.tasks.map((task) => task.title)).toEqual([
      'Zulu',
      'high one',
      'Alpha',
      'beta',
      'low one',
    ])
  })

  it('gives Upcoming one group per day, in calendar order, naming tomorrow', () => {
    const tasks = [due('far', '2026-04-02'), due('b', '2026-03-11'), due('mid', '2026-03-13')]
    expect(shape(groupTasks(tasks, 'upcoming', today))).toEqual([
      ['Tomorrow, Wed 11 Mar', ['b']],
      ['Fri 13 Mar', ['mid']],
      ['Thu 2 Apr', ['far']],
    ])
  })
})

describe('the date a person reads', () => {
  it('adds the year only when it is not this one', () => {
    expect(formatDay('2026-03-13', today)).toBe('Fri 13 Mar')
    expect(formatDay('2027-01-01', today)).toBe('Fri 1 Jan 2027')
  })
})
