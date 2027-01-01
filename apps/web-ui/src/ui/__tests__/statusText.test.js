import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(import.meta.dirname, '../..')
const STATUS = '(?:yellow|green|red|orange|blue)'
// A status colour at a fixed shade reads in one scheme only (yellow.8 is 1.8:1 on the dark cards):
// the text of a state is var(--app-text-warning), -success, -danger or -info.
const FIXED_SHADES = [
  new RegExp(`\\b(?:c|color)=["']${STATUS}\\.\\d`), // c="yellow.8"
  new RegExp(`\\b(?:c|color)=\\{[^}]*?['"\`]${STATUS}\\.\\d`), // c={ok ? 'green.8' : 'yellow.9'}
  /\b(?:c|color)=\{`[^`]*\}\.\d`\}/, // c={`${DOT[status]}.7`}
  new RegExp(`\\b(?:c|color)=["'{][^\\n>]*?var\\(--mantine-color-${STATUS}-\\d\\)`), // c="var(--mantine-color-yellow-8)", an icon's color= too
]

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path)
    return /\.(jsx?|tsx?)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : []
  })
}

function fixedShades(files) {
  return files.flatMap(([file, text]) => text.split('\n').flatMap((line, index) => (
    FIXED_SHADES.some((pattern) => pattern.test(line)) ? [`${file}:${index + 1}: ${line.trim()}`] : []
  )))
}

describe('the text of a state', () => {
  it('never takes a status colour at a fixed shade in src', () => {
    const files = sources(SRC).map((path) => [relative(SRC, path), readFileSync(path, 'utf8')])
    expect(files.length).toBeGreaterThan(100)
    expect(fixedShades(files)).toEqual([])
  })

  it('knows the forms a fixed shade takes, and the scheme-aware colour', () => {
    const lines = [
      '<Text c="yellow.8">',
      '<Count color="yellow.8" />',
      "<Group c={ok ? 'green.8' : 'yellow.9'}>",
      '<Box c={`${DOT[status]}.7`}>',
      '<Text c="var(--mantine-color-red-9)">',
      '<IconCircleCheckFilled size={24} color="var(--mantine-color-green-6)" />',
      "<Count color={late ? 'var(--mantine-color-red-8)' : undefined} />",
    ]
    expect(fixedShades(lines.map((line, index) => [`f${index}.jsx`, line]))).toHaveLength(lines.length)
    const fine = [
      '<Text c="var(--app-text-warning)">', '<Progress color="brand.5" />', '<Badge color="red">', '<Text c="dimmed">',
      '<IconCircleCheckFilled color="var(--app-text-success)" />', '<Icon color="var(--mantine-color-green-light-color)" />',
    ]
    expect(fixedShades(fine.map((line, index) => [`g${index}.jsx`, line]))).toEqual([])
  })
})
