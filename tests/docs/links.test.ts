import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../..', import.meta.url))

/** The pages a reader starts from: the README and the architecture pages. */
function pages(base: string): string[] {
  const architecture = join(base, 'docs', 'architecture')
  return [
    join(base, 'README.md'),
    ...readdirSync(architecture)
      .filter((name) => name.endsWith('.md'))
      .map((name) => join(architecture, name)),
  ]
}

/** Every address a Markdown page points at, leaving out what is only shown as code. */
function targets(markdown: string): string[] {
  const text = markdown.replace(/^(`{3,})[^]*?^\1/gm, '').replace(/`[^`\n]*`/g, '')
  const patterns = [
    /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g,
    /\b(?:src|srcset|href)="([^"]+)"/g,
    /^\s*\[[^\]]+\]:\s*(\S+)/gm,
  ]
  return patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1] ?? ''))
}

/** The relative links and image paths of the pages that lead to no file. */
function brokenLinks(base: string): string[] {
  return pages(base).flatMap((page) =>
    targets(readFileSync(page, 'utf8'))
      // An address with a scheme (https:, mailto:) or only an anchor is not a file of this repo.
      .filter((target) => !/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target))
      .filter((target) => {
        const path = decodeURIComponent(target.split(/[#?]/)[0] ?? '')
        return !existsSync(resolve(dirname(page), path))
      })
      .map((target) => `${relative(base, page).replaceAll('\\', '/')}: ${target}`),
  )
}

const fixture = mkdtempSync(join(tmpdir(), 'tasktalk-docs-'))
afterAll(() => rmSync(fixture, { recursive: true, force: true }))

describe('links of the README and the architecture pages', () => {
  it('all lead to a file', () => {
    expect(brokenLinks(root)).toEqual([])
  })

  it('are reported when the file is missing, in Markdown and in HTML', () => {
    mkdirSync(join(fixture, 'docs', 'architecture'), { recursive: true })
    writeFileSync(join(fixture, 'docs', 'there.svg'), '<svg/>')
    writeFileSync(
      join(fixture, 'README.md'),
      [
        '[ok](docs/there.svg) [anchor](#top) [web](https://example.org) `[code](no.md)`',
        '```',
        '[fenced](no.md)',
        '```',
        '[gone](docs/gone.md#part) ![picture](missing.png)',
        '<picture><source srcset="docs/dark.svg"><img src="docs/there.svg"></picture>',
      ].join('\n'),
    )
    writeFileSync(join(fixture, 'docs', 'architecture', 'page.md'), '[up](../../nothing.md)')

    expect(brokenLinks(fixture).sort()).toEqual([
      'README.md: docs/dark.svg',
      'README.md: docs/gone.md#part',
      'README.md: missing.png',
      'docs/architecture/page.md: ../../nothing.md',
    ])
  })
})
