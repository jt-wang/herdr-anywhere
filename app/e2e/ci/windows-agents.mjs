// Run with node --experimental-transform-types --import ./e2e/ci/nsh-node/register.mjs (from app/).
// Trial (try-windows-agents.yml): the app's own Store, connected to a real herdr-core through `hc connect` as the
// Companion bridges it, on the computer this runs on. It reads the computer's home and shell, which agents are
// installed, starts each expected agent as Add Agent does, types each into a plain shell pane as a person does, and
// checks that the phone shows each pane as that agent and lists it. Expected agents: HM_EXPECT, comma-separated
// commands (`pi,opencode,agy`). Exit 1 on any mismatch.
import { spawn, execFileSync } from 'node:child_process'
import { Store } from '../../src/store.ts'
import { startable } from '../../src/model/programs.ts'

const hc = process.env.HM_HC || 'hc'
const expect = (process.env.HM_EXPECT ?? '').split(',').filter(Boolean)
const folder = process.env.HM_WORK || process.cwd()
const sleep = (ms) => new Promise((f) => setTimeout(f, ms))
let problems = 0
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) problems++ }

const child = spawn(hc, ['connect'], { stdio: ['pipe', 'pipe', 'inherit'] })
const pipe = { send: (b) => child.stdin.write(b), close: () => child.kill() }
child.stdout.on('data', (b) => pipe.onBytes?.(new Uint8Array(b)))
child.on('exit', () => pipe.onClose?.('hc connect exited'))
const store = new Store({ pipe: () => pipe })
await store.connect()
for (let i = 0; i < 600 && !store.installed.has('') && !store.installedError.has(''); i++) await sleep(100)
console.log(`home=${JSON.stringify(store.home)} shell=${JSON.stringify(store.shell)}`)
console.log(`installed=${JSON.stringify(store.installed.get('') ?? null)} error=${JSON.stringify(store.installedError.get('') ?? null)}`)
check(!!store.home, 'the computer\'s home is read')
check(store.installedError.get('') === undefined, 'the installed agents are read')
for (const c of expect) check(!!store.installed.get('')?.includes(c), `${c} is offered in Add Agent`)

const panes = []
for (const cmd of expect) {
  const p = startable().find((p) => p.run[0] === cmd)
  const started = await store.newSpace({ name: `add-${cmd}`, argv: p.run, folder })
  console.log(`add-${cmd}: terminal.run argv ${JSON.stringify(store.term(started.terminal)?.argv)}`)
  panes.push({ how: 'Add Agent', cmd, addr: started.terminal })
  const shell = await store.newSpace({ name: `typed-${cmd}`, folder })
  panes.push({ how: 'typed in a shell', cmd, addr: shell.terminal })
}
await sleep(8000)
for (const p of panes.filter((p) => p.how !== 'Add Agent')) execFileSync(hc, ['send', p.addr, p.cmd], { stdio: 'inherit' })
await sleep(40_000)
store.sync()
await sleep(3000)
const listed = new Set(store.agents().map((a) => a.address))
for (const p of panes) {
  const t = store.term(p.addr)
  const want = startable().find((s) => s.run[0] === p.cmd).key
  const got = store.program(p.addr)
  console.log(`${p.how} ${p.cmd}: state=${t?.state} front=${JSON.stringify(t?.foreground?.argv ?? null)} status=${JSON.stringify(t?.status ?? null)} -> ${got.key}, listed=${listed.has(p.addr)}`)
  try { console.log(execFileSync(hc, ['read', p.addr], { encoding: 'utf8' }).split(/\r?\n/).filter((l) => l.trim()).slice(-6).map((l) => `   | ${l}`).join('\n')) } catch {}
  check(t?.state === 'live', `${p.how} ${p.cmd}: still running`)
  check(got.key === want, `${p.how} ${p.cmd}: shown as ${want}`)
  check(listed.has(p.addr), `${p.how} ${p.cmd}: listed as an agent`)
}
store.disconnect()
child.kill()
console.log(problems ? `${problems} problem(s)` : 'all ok')
process.exit(problems ? 1 : 0)
