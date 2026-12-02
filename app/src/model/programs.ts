// How a terminal shows: herdr-app's program table (defaults/programs.json) and its resolution (src/programs.rs).
import { PROGRAMS } from '../data/programs.ts'

export type Program = {
  key: string
  name: string
  icon?: string
  tint: boolean
  tile?: string
  color?: string
  shell: boolean
  agent: boolean
  run?: string[]
}

type Entry = (typeof PROGRAMS.programs)[string]

const AGENTS_FIRST = ['claude', 'codex', 'pi', 'omp', 'opencode', 'cursor', 'copilot', 'amp', 'gemini', 'grok']
const PALETTE = ['#6d5bd0', '#2f80ed', '#0f9d8a', '#d9822b', '#c2417d', '#3a7d44', '#8a5a44', '#4e5d94']

function base(s: string) {
  let b = s.split(/[/\\]/).pop() ?? s
  b = b.replace(/^-+/, '')
  return b.toLowerCase().endsWith('.exe') ? b.slice(0, -4) : b
}

function find(name: string): [string, Entry] | undefined {
  const lower = name.toLowerCase()
  const all = Object.entries(PROGRAMS.programs)
  return all.find(([k]) => k === name || k.toLowerCase() === lower)
    ?? all.find(([, e]) => (e.match ?? []).some((a) => a === name || a.toLowerCase() === lower))
}

function shown(key: string, e: Entry | undefined, name: string | undefined, shell: boolean, agent: boolean): Program {
  return {
    key,
    name: name ?? e?.name ?? key,
    icon: e?.icon?.replace(/^icons\//, '').replace(/\.svg$/, ''),
    tint: e?.tint ?? true,
    tile: e?.tile,
    color: e?.color,
    shell,
    agent,
  }
}

function hashColor(s: string) {
  let h = 2166136261
  for (const b of new TextEncoder().encode(s)) h = Math.imul(h ^ b, 16777619) >>> 0
  return PALETTE[h % PALETTE.length]
}

/** The agents' npm packages. On Windows npm's PowerShell shim (`pi.ps1`) runs `node <prefix>/node_modules/<package>/…/cli.js`
 *  (measured on Windows CI with pi 1.7.0), whose script names say nothing; the package does. */
const NPM: Record<string, string> = {
  '@anthropic-ai/claude-code': 'claude', '@openai/codex': 'codex', '@earendil-works/pi-coding-agent': 'pi',
  '@mariozechner/pi-coding-agent': 'pi', 'opencode-ai': 'opencode', '@github/copilot': 'copilot', '@sourcegraph/amp': 'amp',
  '@google/gemini-cli': 'gemini',
}
function npmPackage(path: string): [string, Entry] | undefined {
  const m = /.*node_modules[/\\]((?:@[^/\\]+[/\\])?[^/\\]+)/.exec(path)
  const key = m && NPM[m[1].replace('\\', '/')]
  return key ? [key, PROGRAMS.programs[key]] : undefined
}

/** The program a terminal shows as: the agent's own report (`app`), else what it runs. */
export function programOf(app: string | undefined | null, argv: string[]): Program {
  if (app) {
    const f = find(app)
    return f ? shown(f[0], f[1], undefined, false, true) : shown('agent', PROGRAMS.programs.agent, app, false, true)
  }
  if (argv.length > 4 && PROGRAMS.shells.includes(base(argv[0])) && argv[1].startsWith('-') && argv[1].endsWith('c') && argv[2].includes('"$@"')) {
    return programOf(undefined, argv.slice(4))
  }
  // On Windows: `pwsh -NoExit -Command "& 'codex' ..."`, as agentArgv starts one there.
  const words = argv.length === 4 && PROGRAMS.shells.includes(base(argv[0])) && argv[1] === '-NoExit' && argv[2] === '-Command' ? powershellWords(argv[3]) : null
  if (words) return programOf(undefined, words)
  // On Windows a program npm installed is a `.cmd` file, which runs as `cmd.exe /c <name>.cmd`: the program is the file.
  const run = base(argv[0] ?? '').toLowerCase() === 'cmd' ? cmdRuns(argv.slice(1)) : null
  if (run) return programOf(undefined, run)
  const first = argv[0] !== undefined ? base(argv[0]) : undefined
  if (first === undefined) return shown('shell', PROGRAMS.programs.shell, undefined, true, false)
  if (PROGRAMS.interpreters.includes(first)) {
    for (const arg of argv.slice(1).filter((a) => !a.startsWith('-'))) {
      const pkg = npmPackage(arg)
      if (pkg) return shown(pkg[0], pkg[1], undefined, false, false)
      const name = base(arg)
      const stem = ['.js', '.mjs', '.cjs', '.ts', '.py', '.rb'].reduce((s, x) => (s.endsWith(x) ? s.slice(0, -x.length) : s), name)
      const f = find(stem)
      if (f && !PROGRAMS.interpreters.includes(f[0])) return shown(f[0], f[1], undefined, false, false)
    }
  }
  const f = find(first)
  if (f) return shown(f[0], f[1], undefined, false, false)
  if (PROGRAMS.shells.includes(first)) return shown('shell', PROGRAMS.programs.shell, first, true, false)
  const e = { ...(PROGRAMS.programs.program ?? {}), tile: hashColor(first), color: '#ffffff' }
  return shown('program', e, first, false, false)
}

const UNTINTED = new Set(Object.values(PROGRAMS.programs).filter((e) => e.tint === false).map((e) => e.icon?.replace(/^icons\//, '').replace(/\.svg$/, '')))
/** Whether herdr draws this icon in one colour, the text's (herdr.d.ts `tint`), rather than in its own colours. */
export function iconTinted(icon: string | undefined): boolean {
  return !UNTINTED.has(icon)
}

/** Agents the new-tab menu can start, herdr's favourites first. */
export function startable(): Program[] {
  const keys = Object.entries(PROGRAMS.programs).filter(([, e]) => (e.run ?? []).length).map(([k]) => k)
  const rank = (k: string) => (AGENTS_FIRST.includes(k) ? AGENTS_FIRST.indexOf(k) : AGENTS_FIRST.length)
  keys.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
  return keys.map((k) => ({ ...shown(k, PROGRAMS.programs[k], undefined, false, true), run: [...PROGRAMS.programs[k].run!] }))
}

/** `/c <name>.cmd args` (or `/d /s /c "<line>"`, as Node starts one): the `.cmd` or `.bat` file's name and its
 *  arguments, or null for anything else cmd.exe runs. */
function cmdRuns(args: string[]): string[] | null {
  const i = args.findIndex((a) => !/^\/[a-z]$/i.test(a))
  if (i < 1 || !/^\/[ck]$/i.test(args[i - 1])) return null
  let rest = args.slice(i)
  if (rest.length === 1) {
    // `/s` takes the line's outer quotes off: `""C:\x\pi.cmd" -p"` runs `"C:\x\pi.cmd" -p`.
    const line = /^"".*"$/.test(rest[0]) ? rest[0].slice(1, -1) : rest[0]
    const m = /^"([^"]*)"\s*(.*)$/.exec(line) ?? /^(\S+)\s*(.*)$/.exec(line)
    if (!m) return null
    rest = [m[1], ...m[2].split(/\s+/).filter(Boolean)]
  }
  const name = rest[0].split(/[/\\]/).pop() ?? ''
  const stem = /\.(cmd|bat)$/i.exec(name) ? name.slice(0, -4) : ''
  return stem ? [stem, ...rest.slice(1)] : null
}

/** PowerShell's single quotes, which include the curly ones (herdr-app programs.rs). */
const PS_QUOTES = "'\u2018\u2019\u201A\u201B"
const psQuote = (w: string) => `'${[...w].map((c) => (PS_QUOTES.includes(c) ? c + c : c)).join('')}'`
/** `& 'prog' 'arg 1'`: a command for PowerShell's `-Command`, each word quoted. */
const powershellLine = (cmd: string[]) => `& ${cmd.map(psQuote).join(' ')}`
/** The words back from powershellLine, or null for any other command. */
function powershellWords(line: string): string[] | null {
  if (!line.startsWith('& ')) return null
  const words: string[] = []
  let i = 2
  while (i < line.length) {
    if (line[i] === ' ') { i++; continue }
    if (!PS_QUOTES.includes(line[i])) return null
    let w = ''
    for (i++; i < line.length; i++) {
      if (PS_QUOTES.includes(line[i])) {
        if (PS_QUOTES.includes(line[i + 1] ?? '')) { w += line[++i]; continue }
        break
      }
      w += line[i]
    }
    i++
    words.push(w)
  }
  return words
}

/** Whether `shell` is PowerShell, the shell agents start in on a Windows computer. */
export const powershell = (shell: string) => ['pwsh', 'powershell'].includes(base(shell).toLowerCase())

/** An agent with its first message, in a shell that stays when the agent exits (herdr-app window.rs `agent_argv`). */
export function agentArgv(argv: string[] | undefined, task: string | undefined, on: string | undefined, shell: string): string[] | undefined {
  if (!argv || !argv.length) return undefined
  const t = task?.trim()
  const cmd = t ? [...argv, t] : [...argv]
  if (on) return ['sh', '-c', '"$@"; exec "${SHELL:-sh}" -i', 'sh', ...cmd]
  if (powershell(shell)) return [shell, '-NoExit', '-Command', powershellLine(cmd)]
  return [shell, '-ic', '"$@"; exec "$0" -i', shell, ...cmd]
}

/** The `command -v` probe herdr-app runs to see which agents are installed (programs.rs `installed`). It ends with
 *  herdr-check-complete, so a shell that failed to run it is told from one that found nothing. */
export const INSTALLED_PROBE = 'for c; do command -v "$c" >/dev/null 2>&1 && echo "herdr-has:$c"; done; echo herdr-check-complete'
/** The same probe in PowerShell, the shell agents start in on Windows (programs.rs `installed_powershell`). */
export function installedPowershell(shell: string, commands: string[]): string[] {
  const list = commands.map(psQuote).join(',')
  return [shell, '-NoLogo', '-Command',
    `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); foreach($c in @(${list})){ if(Get-Command $c -ErrorAction SilentlyContinue){ 'herdr-has:' + $c } }; 'herdr-check-complete'`]
}
/** The commands the probe found, or null when it didn't finish. */
export function parseInstalled(out: string, commands: string[]): string[] | null {
  if (!out.split(/\r?\n/).some((l) => l.trim() === 'herdr-check-complete')) return null
  const found = new Set(out.split('herdr-has:').slice(1).map((s) => s.trim().split(/\s+/)[0]))
  return commands.filter((c) => found.has(c))
}
