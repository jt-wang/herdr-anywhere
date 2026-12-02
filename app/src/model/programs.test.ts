// Ported from herdr-app src/programs.rs tests.
import { expect, test } from 'nsh/test'
import { programOf, startable, agentArgv, iconTinted, installedPowershell, parseInstalled } from './programs.ts'

const key = (app: string | undefined, argv: string[]) => programOf(app, argv).key

test('agents, shells, tools and what interpreters run', () => {
  expect(key('claude-code', ['/bin/zsh'])).toBe('claude')
  expect(key('newagent', [])).toBe('agent')
  expect(key(undefined, ['/bin/zsh'])).toBe('shell')
  expect(key(undefined, ['-zsh'])).toBe('shell')
  expect(key(undefined, ['nvim', 'x.rs'])).toBe('nvim')
  expect(key(undefined, ['vi'])).toBe('vim')
  expect(key(undefined, ['node', '/x/node_modules/.bin/vite', 'dev'])).toBe('vite')
  expect(key(undefined, ['npx', 'vitest'])).toBe('vitest')
  expect(key(undefined, ['node', 'server.js'])).toBe('node')
  expect(key(undefined, ['python3', '-m', 'http.server', '8799'])).toBe('python')
  expect(key(undefined, ['uv', 'run', 'pytest'])).toBe('pytest')
  expect(key(undefined, ['mytool'])).toBe('program')
  expect(key(undefined, ['/bin/zsh', '-ic', '"$@"; exec "$0" -i', '/bin/zsh', 'vi', 'x'])).toBe('vim')
})

test('names: the table name, a shell its own name, an unknown program its command', () => {
  expect(programOf('claude-code', []).name).toBe('Claude Code')
  expect(programOf(undefined, ['/bin/zsh']).name).toBe('zsh')
  expect(programOf(undefined, ['mytool']).name).toBe('mytool')
  expect(programOf('claude-code', []).agent).toBe(true)
})

test('startable agents come first in herdr order', () => {
  expect(startable().slice(0, 5).map((p) => p.key)).toEqual(['claude', 'codex', 'pi', 'omp', 'opencode'])
  expect(startable()[0].run).toEqual(['claude'])
})

test('an agent runs in a shell that stays after it exits, the task last', () => {
  expect(agentArgv(['claude'], ' fix it ', undefined, '/bin/zsh')).toEqual(['/bin/zsh', '-ic', '"$@"; exec "$0" -i', '/bin/zsh', 'claude', 'fix it'])
  expect(agentArgv(['codex'], '', 'vps', '/bin/zsh')).toEqual(['sh', '-c', '"$@"; exec "${SHELL:-sh}" -i', 'sh', 'codex'])
  expect(agentArgv(undefined, 'x', undefined, '/bin/zsh')).toBe(undefined)
})

test('an icon herdr tints is one colour, drawn in the text colour; the others keep their own colours', () => {
  expect(iconTinted('shell')).toBe(true)
  expect(iconTinted('copilot')).toBe(true)
  expect(iconTinted('claude')).toBe(false)
  expect(iconTinted('codex')).toBe(false)
  expect(iconTinted(undefined)).toBe(true)
})

test('Kimi Code reports itself as kimi-code and shows as Kimi, with its icon (measured with Kimi 2.4.1)', () => {
  const p = programOf('kimi-code', ['kimi'])
  expect([p.key, p.name, p.icon, p.agent]).toEqual(['kimi', 'Kimi', 'kimi', true])
})

test('OMP reports itself and launches as its own agent, not Pi', () => {
  const p = programOf('omp', ['omp'])
  expect([p.key, p.name, p.icon, p.agent]).toEqual(['omp', 'Oh My Pi', 'omp', true])
  expect(programOf(undefined, ['omp']).key).toBe('omp')
  expect(startable().find((p) => p.key === 'omp')?.run).toEqual(['omp'])
})

test('on Windows an agent starts in PowerShell, which stays when it exits, and shows as that agent (herdr-app programs.rs)', () => {
  const pwsh = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'
  const argv = agentArgv(['pi'], "fix Sam's bug", undefined, pwsh)!
  expect(argv).toEqual([pwsh, '-NoExit', '-Command', "& 'pi' 'fix Sam''s bug'"])
  expect(key(undefined, argv)).toBe('pi')
  expect(key(undefined, agentArgv(['agy'], 'say ‘hi’', undefined, 'powershell.exe')!)).toBe('antigravity')
  expect(key(undefined, [pwsh, '-NoExit', '-Command', '$global:__hc_prompt = 1'])).toBe('shell')
  expect(key(undefined, [pwsh])).toBe('shell')
})

test('on Windows an agent npm installed runs as cmd.exe /c <name>.cmd and shows as that agent (measured on Windows CI)', () => {
  const npm = 'C:\\Users\\sam\\AppData\\Roaming\\npm'
  expect(key(undefined, ['C:\\Windows\\system32\\cmd.exe', '/c', `${npm}\\claude.cmd`])).toBe('claude')
  expect(key(undefined, ['cmd.exe', '/d', '/s', '/c', `""${npm}\\opencode.cmd" run"`])).toBe('opencode')
  expect(key(undefined, ['cmd.exe', '/c', 'pi.CMD', '-p'])).toBe('pi')
  // npm's PowerShell shim runs the package's script with node: the package says which agent (Windows CI, pi 1.7.0).
  expect(key(undefined, ['C:\\Program Files\\nodejs\\node.exe', 'C:\\npm\\prefix/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js'])).toBe('pi')
  expect(key(undefined, ['node.exe', `${npm}\\node_modules\\@anthropic-ai\\claude-code\\cli.js`])).toBe('claude')
  expect(key(undefined, ['node', '/x/node_modules/@google/gemini-cli/node_modules/yargs/index.js'])).toBe('node')
  expect(key(undefined, ['node', '/x/node_modules/left-pad/cli.js'])).toBe('node')
  expect(key(undefined, ['cmd.exe', '/c', 'build.bat'])).toBe('program')
  expect(key(undefined, ['cmd.exe', '/c', 'dir'])).toBe('shell')
  expect(key(undefined, ['C:\\Windows\\system32\\cmd.exe'])).toBe('shell')
})

test('the installed probe tells a computer with no agents from one it could not check', () => {
  const cmds = ['claude', 'pi', 'agy']
  expect(parseInstalled('herdr-has:pi\r\nherdr-has:agy\r\nherdr-check-complete\r\n', cmds)).toEqual(['pi', 'agy'])
  expect(parseInstalled('\nherdr-check-complete\n', cmds)).toEqual([])
  expect(parseInstalled('herdr-has:pi\n', cmds)).toBe(null)
  expect(parseInstalled('', cmds)).toBe(null)
  const ps = installedPowershell('pwsh.exe', ["it's"])
  expect(ps.slice(0, 3)).toEqual(['pwsh.exe', '-NoLogo', '-Command'])
  expect(ps[3].includes("@('it''s')")).toBe(true)
})
