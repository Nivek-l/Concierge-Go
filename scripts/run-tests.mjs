import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { spawnSync } from 'node:child_process'

function collectTests(directory) {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...collectTests(path))
    else if (entry.isFile() && entry.name.endsWith('.test.ts')) files.push(path)
  }
  return files
}

const files = collectTests('src').sort()
if (files.length === 0) {
  console.error('No TypeScript test files were found under src/.')
  process.exit(1)
}

console.log(`Running ${files.length} test files:\n${files.map((file) => `- ${relative(process.cwd(), file)}`).join('\n')}`)
const result = spawnSync(
  process.execPath,
  ['--import', 'tsx', '--test', ...files],
  { stdio: 'inherit' },
)
process.exit(result.status ?? 1)
