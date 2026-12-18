// Type-checks the declarations of the packed package, as a consumer installs them.
import { execSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { name, devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'))
const project = mkdtempSync(join(tmpdir(), 'check-types-'))
const run = (command, cwd) => execSync(command, { cwd, stdio: 'inherit' })

try {
  const [{ filename }] = JSON.parse(execSync(`npm pack --json --pack-destination "${project}"`, { encoding: 'utf8' }))

  writeFileSync(join(project, 'package.json'), JSON.stringify({ private: true, type: 'module' }))
  writeFileSync(join(project, 'check.ts'), `import * as m from '${name}'\nexport { m }\n`)

  run(`npm install --no-audit --no-fund ./${filename} typescript@${devDependencies.typescript}`, project)
  run('npx tsc --noEmit --strict --module nodenext --moduleResolution nodenext --target es2022 check.ts', project)
} catch (error) {
  process.exitCode = error.status ?? 1
} finally {
  rmSync(project, { recursive: true, force: true })
}
