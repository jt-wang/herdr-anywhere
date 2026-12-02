// The app over an in-memory herdr-core (src/testing/fakecore.ts), already paired, for the screen tests.
// `host.params.slowSendMs`: how long a send goes unanswered before the input box says why (5 s when not set).
// `host.params.scene`: "empty" (a fresh computer), "busy" (two spaces, agents in every state), "twins" (two Claude
// Codes in one space), "unpaired", "companion-off" (with via: "tailpocket": nothing answers through the tunnel; `failure`: TailPocket's lastFailure reason), "companion-refused" (the computer at
// `url` refuses at once),
// "link" (never paired, opened with the `#pair=` link in `host.params.link`, as the web app is), "link-forgotten" (the
// same, and the computer forgets the phone right after), "relaunch-forgotten" (paired before, opened again with that
// link, as e2e/ios-tailcat.sh's build opens every launch, and the computer forgets the phone right after).
// For Settings › Computer: `via: "tailpocket"` with `routes` ("relay:tok,direct": what the tunnel answers in turn, the
// last one for good; "throws": it fails; or a JSON array of TailPocket path objects), `url` (the link's address), `conn: "lost"` (the core stops answering) and
// `info: "none"` (the companion gives no version), or `info` as JSON (what /api/info answers, `plainUntil` too).
// `tunnel: "on"`: TailPocket is there to pair again with, as in the phone apps, whatever the link.
import { host, Keyboard, mount, Storage } from 'nsh'
import { Linker, type Route, type Tunnel } from '../src/link.ts'
import { PrefStore } from '../src/prefs.ts'
import { Store } from '../src/store.ts'
import { choiceRow, rowKeys } from '../src/ui/pane-bar.tsx'
import { setDiag } from '../src/diag.ts'
import { Root } from '../src/ui/root.tsx'
import { CLAUDE_EDIT_MENU, FakeCore, type FakeTab } from '../src/testing/fakecore.ts'
import { FakeFolders } from '../src/testing/fake-folders.ts'
import { AGENTS, progressTree, saidOn, waitOn } from './progress-tree.ts'
import { SAMPLE_PICTURE } from './picture.ts'

// Recorded where a test can read it, as pairLinkUsed below: the test's own Keyboard is another bundle's.
const putAway = Keyboard.dismiss
let keyboardAway = 0
let checkPosts = 0
let said: { checks?: string; autoUpdate?: boolean; latest?: string } = {} // what the phone told the computer, as the computer would answer it
Keyboard.dismiss = () => { void Storage.setItem('keyboard-away', String(++keyboardAway)); putAway() }

const scene = String((host.params as any)?.scene ?? 'busy')
const opened = scene.startsWith('link')
const params = (host.params ?? {}) as Record<string, string | undefined>
const paired = params.via === 'tailpocket' ? { url: 'tailpocket:', via: 'tailpocket' } : { url: params.url ?? 'http://192.0.2.10:7681' }
const memory = new Map<string, string>(opened ? [] : [['link', JSON.stringify({ ...paired, token: 'synthetic-token', device: 'd1', name: 'studio', enc: 'bin' })]])
// A prior process's persisted content, passed unchanged by cache restart tests.
if (params.content) memory.set('content', params.content)
// `opened`: how many times the app opened before (the question about checking for new versions waits for the second).
// `prefs`: settings saved before, as JSON (`{"showAgentNames":false}`).
if (params.opened || params.prefs) memory.set('prefs', JSON.stringify({ ...(params.prefs ? JSON.parse(params.prefs) : {}), ...(params.opened ? { opened: Number(params.opened) } : {}) }))
// "progress": the lab panes with the progress page first, its tree answered by fixtures/progress-tree.ts.
if (scene === 'progress') memory.set('prefs', JSON.stringify({ opened: 2, progressFirst: true, ...(params.appearance ? { appearance: params.appearance } : {}), ...(params.prefs ? JSON.parse(params.prefs) : {}) }))
// Saved settings, where a test reads them (`app.storage()['fake-prefs']`).
const io = { load: async (k: string) => memory.get(k) ?? null, save: (k: string, v: string) => { memory.set(k, v); if (k === 'prefs') void Storage.setItem('fake-prefs', v) }, remove: (k: string) => void memory.delete(k) }
const contentWrite = async (k: string, v: string) => { memory.set(k, v); await Storage.setItem('fake-content', v) }

export const core = new FakeCore()
core.echo = true
setInterval(() => core.heartbeat(), 15_000)
if (params.hold) core.holding.add(params.hold)
;(globalThis as any).__core = core
// `computer: "windows"`: a Windows computer, as GitHub #7's: machine.exec runs a line in cmd.exe, agents start in
// PowerShell 7, and `installed` (commands, comma-separated) are the agents on it. `probe: "fails"`: PowerShell can't
// say which until a test sends `fake.probe`. With scene "windows": a space of agents npm installed, started as
// Windows starts them (measured on Windows CI), and the progress page on with no tasks, reading no Claude Code pane.
const windows = params.computer === 'windows' || scene === 'windows'
if (windows) {
  Object.assign(core, { windows: true, home: 'C:\\Users\\sam', shell: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    installed: (params.installed ?? 'pi,opencode,agy').split(',') })
  let probeFails = params.probe === 'fails'
  host.on('fake.probe', () => { probeFails = false })
  core.onExec = (line) => (probeFails && line.includes('herdr-check-complete') ? { code: 1, stdout: '', stderr: 'pwsh.exe: Access is denied.' } : undefined)
}
if (scene === 'windows') {
  const doc = { spaces: [] as any[] }
  const npm = 'C:\\Users\\sam\\AppData\\Roaming\\npm'
  core.addSpace(doc, 'sp1', 'C:\\Users\\sam\\src\\api', '', [
    { id: 'tb1', argv: ['C:\\Windows\\system32\\cmd.exe', '/c', `${npm}\\agy.cmd`], foreground: true },
    { id: 'tb2', argv: ['C:\\Program Files\\nodejs\\node.exe', `${npm}/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js`], foreground: true },
    { id: 'tb3', argv: [core.shell], foreground: true },
  ])
  core.docs.set('', { value: doc, version: 1 })
  memory.set('prefs', JSON.stringify({ opened: 2, progressFirst: true, homeView: params.homeView ?? 'agents', ...(params.prefs ? JSON.parse(params.prefs) : {}) }))
  const tree = { needs_you: [], just_done: [], tasks: [], closed: [], queue: 0,
    reading: { on: true, panes: 0, others: ['antigravity', 'pi'], pass_ms: Date.now() - 20_000, error: params.passError ?? '' } }
  const probe = core.onExec!
  core.onExec = (line) => {
    if (line.includes(`track 'tree' '--json'`)) return { stdout: JSON.stringify(tree) }
    if (line.includes(`progress 'agents'`)) return { stdout: JSON.stringify(AGENTS) }
    if (line.includes('herdr-anywhere')) return { stdout: '' }
    return probe(line)
  }
}
const EDIT_MENU = CLAUDE_EDIT_MENU
if (scene === 'busy' || scene === 'single') {
  const doc = { spaces: [] as any[] }
  const add = (space: string, folder: string, name: string, tabs: FakeTab[]) =>
    core.addSpace(doc, space, folder, name, tabs.map((t) => ({ ...t, foreground: scene === 'single' })))
  // `scene: "single"`: one terminal running `params.argv`, silent unless `params.status` says otherwise.
  if (scene === 'single') add('sp1', '/Users/sam/src/api', '', [{ id: 'tb1', argv: [params.argv ?? 'zsh'], status: params.status }])
  else add('sp1', '/Users/sam/src/api', '', [
    { id: 'tb1', name: 'fix login', argv: ['claude'], status: 'blocked', kind: 'permission', msg: 'approve Write: /Users/sam/src/api/login.ts', screen: EDIT_MENU },
    { id: 'tb2', argv: ['codex'], status: 'working' },
  ])
  if (scene === 'busy') add('sp2', '/Users/sam/src/clients/northwind/storefront-redesign-2026/web', 'web', [{ id: 'tb3', argv: ['zsh'] }])
  core.docs.set('', { value: doc, version: 1 })
}
// `remote: "only"`: the spaces are on a server herdr-core added with `hc machine add my-server`, none on this computer;
// `remote: "both"`: the same server, and one more space on this computer.
if (params.remote) {
  core.machines = [{ name: 'my-server', host: 'my-server', state: 'connected' }]
  core.docs.set('my-server', core.docs.get('') ?? { value: { spaces: [] }, version: 1 })
  // herdr-core lists a machine's terminals as `my-server/t1`; that machine's own document says `t1`.
  for (const [a, t] of [...core.terms]) {
    core.terms.delete(a)
    t.address = `my-server/${a}`
    core.terms.set(t.address, t)
    const screen = core.screens.get(a)
    if (screen !== undefined) { core.screens.delete(a); core.screens.set(t.address, screen) }
  }
  const here = { spaces: [] as any[] }
  if (params.remote === 'both') core.addSpace(here, 'sp9', '/Users/sam/notes', 'notes', [{ id: 'tb9', argv: ['zsh'] }])
  core.docs.set('', { value: here, version: 1 })
}
// `scene: "many"`: 24 Claude Codes at work in four spaces, as a busy computer has them.
if (scene === 'many') {
  const doc = { spaces: [] as any[] }
  for (const [i, name] of ['api', 'web', 'docs', 'infra'].entries())
    core.addSpace(doc, `sp${i + 1}`, `/Users/sam/src/${name}`, '', Array.from({ length: 6 }, (_, k) => ({ id: `tb${i * 6 + k + 1}`, name: `${name} ${k + 1}`, argv: ['claude'], status: 'working' })))
  core.docs.set('', { value: doc, version: 1 })
}
// `scene: "lab"`: four agents' panes at one moment, one of each state, to set beside `herdr-anywhere track status`.
if (scene === 'lab') {
  const doc = { spaces: [] as any[] }
  core.addSpace(doc, 'sp1', '/Users/sam/acme-api', '', [{ id: 'tb1', name: 'api', argv: ['claude'], status: 'done', msg: 'cancel_order 加好了，6 个测试全过' }])
  core.addSpace(doc, 'sp2', '/Users/sam/acme-launch', '', [{ id: 'tb2', name: 'launch', argv: ['claude'], status: 'done', msg: '草稿在 posts/x-acme-1.0-draft.md' }])
  core.addSpace(doc, 'sp3', '/Users/sam/acme-docs', '', [{ id: 'tb3', name: 'docs', argv: ['claude'], status: 'blocked', kind: 'permission', msg: 'approve Bash: git commit -m "FAQ"' }])
  core.addSpace(doc, 'sp4', '/Users/sam/acme-shop', '', [{ id: 'tb4', name: 'shop', argv: ['claude'], status: 'idle' }])
  core.docs.set('', { value: doc, version: 1 })
}
// "progress": the sample scene's panes (fixtures/progress-tree.ts) at t1…t4.
if (scene === 'progress') {
  const doc = { spaces: [] as any[] }
  core.addSpace(doc, 'sp1', '/Users/sam/acme-api', '', [{ id: 'tb1', name: 'api', argv: ['claude'], status: 'idle' }])
  core.addSpace(doc, 'sp2', '/Users/sam/acme-shop', '', [{ id: 'tb2', name: 'checkout', argv: ['claude'], status: 'working' },
    { id: 'tb3', name: 'payments', argv: ['claude'], status: 'done', msg: '对比写好了，等你看' }])
  core.addSpace(doc, 'sp3', '/Users/sam/acme-app', '', [{ id: 'tb4', name: 'mobile', argv: ['claude'], status: 'idle' }])
  core.docs.set('', { value: doc, version: 1 })
  const tree = progressTree()
  const ran: string[] = []
  core.onExec = (line) => {
    if (!line.includes('herdr-anywhere')) return undefined
    ran.push(line.slice(line.indexOf('b=herdr-anywhere; "$b" ') + 23)) // after the first run of the companion
    void Storage.setItem('fake-exec', JSON.stringify(ran))
    if (line.includes(`track 'tree' '--json'`)) return { stdout: JSON.stringify(tree) }
    if (line.includes(`progress 'agents'`)) return { stdout: JSON.stringify(AGENTS) }
    return { stdout: '' }
  }
  // A test moves a task to 等你 (`{ wait: 'T4', waiting: '…' }`), leaves messages to sort (`{ queue: 2 }`), or has
  // the filing pane stop before it starts (`{ organizerWaits: 't2' }`).
  host.on('fake.progress', (d: any) => (d.organizerWaits ? Object.assign(tree, { queue: 1, organizer_waits: { addr: d.organizerWaits } })
    : d.queue ? Object.assign(tree, { queue: d.queue }) : d.said ? saidOn(tree, d.said.id, d.said.text)
    // `only`: the page with that one goal left.
    : d.only ? Object.assign(tree, { tasks: tree.tasks.filter((t) => t.id === d.only) }) : waitOn(tree, d.wait, d.waiting)))
}
// `scene: "twins"`: one space with two Claude Codes, told apart by a tab's name and an agent's title, one with a
// sub-agent, and a shell; another space with one more Claude Code.
if (scene === 'saved-title') {
  const doc = { spaces: [] as any[] }
  const command = params.titleProgram || 'codex'
  const app = command === 'claude' ? 'claude-code' : command === 'cursor-agent' ? 'cursor' : command === 'agy' ? 'antigravity' : command
  core.addSpace(doc, 'sp1', '/synthetic/example', 'Example', [{ id: 'tb1', argv: [command], status: 'working' }])
  core.setStatus('t1', 'working', app)
  core.docs.set('', { value: doc, version: 1 })
}
if (scene === 'twins') {
  const doc = { spaces: [] as any[] }
  core.addSpace(doc, 'sp1', '/Users/sam/src/api', '', [
    { id: 'tb1', name: 'fix login', argv: ['claude'], status: 'working', msg: 'Running the login tests' },
    { id: 'tb2', argv: ['claude'], status: 'done', title: 'Billing refactor', msg: 'Moved invoices to the new table' },
    { id: 'tb3', argv: ['zsh'] },
  ])
  core.addSpace(doc, 'sp2', '/Users/sam/src/web', 'web', [{ id: 'tb4', argv: ['claude'], status: 'working', title: 'Checkout page', msg: 'Editing cart.tsx' }])
  core.run({ argv: ['claude'], parent: 't1', name: 'test runner' })
  core.docs.set('', { value: doc, version: 1 })
}
// `scene: "site"`: a made-up computer for the website's phone pictures (e2e/site-app.tsx): Claude
// Code at work in acme-api with a Pi helper, Kimi asking to trust billing, Pi done in worker and at work in web-app on
// a line typed from the phone (`params.typed`, in the phone's language), its colors for `params.scheme`.
if (scene === 'site') {
  const doc = { spaces: [] as any[] }
  const src = `${core.home}/src`
  core.git.set(`${src}/acme-api`, '# branch.oid 1\n# branch.head feature/login\n')
  core.git.set(`${src}/web-app`, '# branch.oid 1\n# branch.head main\n')
  core.addSpace(doc, 'sp1', `${src}/acme-api`, '', [{ id: 'tb1', argv: ['claude'], status: 'working' }])
  core.addSpace(doc, 'sp2', `${src}/billing`, '', [{ id: 'tb2', argv: ['kimi'] }])
  core.addSpace(doc, 'sp3', `${src}/worker`, '', [{ id: 'tb3', argv: ['pi'] }])
  core.addSpace(doc, 'sp4', `${src}/web-app`, '', [{ id: 'tb4', argv: ['pi'] }])
  const helper = core.run({ argv: ['pi'], parent: 't1', name: 'review', cwd: `${src}/acme-api` })
  core.setStatus(helper.address, 'working', 'pi')
  core.setStatus('t2', 'blocked', 'kimi-code', { msg: 'Workspace trust required' })
  core.terms.get('t3')!.title = 'π - worker'
  // Done shows for an agent seen working that stopped since: so Pi works a moment first.
  core.setStatus('t3', 'working', 'pi')
  setTimeout(() => core.setStatus('t3', 'done', 'pi'), 800)
  core.terms.get('t4')!.title = 'π - web-app'
  core.setStatus('t4', 'working', 'pi')
  // Pi's screen as it draws it at work: its startup lines, the line sent from the phone, its status and footer.
  const dim = (s: string) => `\x1b[38;5;244m${s}\x1b[0m`, rule = (s: string) => `\x1b[38;2;137;117;232m${s}\x1b[0m`
  const W = 44, line = '─'.repeat(W), light = params.scheme === 'light'
  const fill = light ? '48;2;221;232;240' : '48;2;31;58;74'
  // Pi's box is as wide as its rules; a CJK character takes two columns.
  const cols = (s: string) => [...s].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(c) ? 2 : 1), 0)
  const box = (s: string) => `\x1b[${fill}m${s}${' '.repeat(Math.max(0, W - cols(s)))}\x1b[0m`
  core.screens.set('t4', [
    dim(' Press ctrl+o to show full startup help.'), '',
    dim(' Pi can explain its own features and look up its'), dim(' docs. Ask it how to use or extend Pi.'), '',
    box(''), box(` ${params.typed ?? 'Add a logout test'}`).replace('m ', 'm\x1b[1m '), box(''), '',
    rule(`── ⠋ \x1b[1mWorking\x1b[22m ${'─'.repeat(W - 13)}`), '\x1b[7m \x1b[27m', rule(line),
    dim('~/src/web-app (main)'), dim(`0.1%/1.0M (auto)${' '.repeat(W - 40)}deepseek-v4-flash • high`),
  ].join('\n'))
  core.docs.set('', { value: doc, version: 1 })
}
// What each started terminal runs, in order (terminal.run's argv), where a test reads them (`app.storage()['fake-runs']`).
const runs: string[][] = []
const run = core.run.bind(core)
core.run = (p: any) => { runs.push(p.argv ?? []); void Storage.setItem('fake-runs', JSON.stringify(runs)); return run(p) }
// Keys pressed in a terminal, where a test reads them (`app.storage()['fake-keys']`); an answered agent goes on working.
const pressed: [string, string[]][] = []
core.onKeys = (addr, keys) => {
  pressed.push([addr, keys])
  void Storage.setItem('fake-keys', JSON.stringify(pressed))
  if (flowed(addr, { keys })) return
  const st = core.terms.get(addr)?.status
  if (st?.state === 'blocked') core.setStatus(addr, 'working', st.app)
}
// An agent that goes on through several screens, as Claude Code does through a call's questions: `app.host.send(
// 'fake.flow', { address, steps: [{ keys: ['2'], screen }, { text: 'mine', screen }, { keys: ['1'], state: 'working' }] })`.
// Keys or text that match the next step show its screen, the agent still blocked unless the step says another state.
const flows = new Map<string, { keys?: string[]; text?: string; screen?: string; state?: string }[]>()
host.on('fake.flow', (d: any) => { flows.set(d.address, [...d.steps]) })
function flowed(addr: string, got: { keys?: string[]; text?: string }): boolean {
  const step = flows.get(addr)?.[0]
  if (!step || JSON.stringify(step.keys ?? null) !== JSON.stringify(got.keys ?? null) || (step.text ?? null) !== (got.text ?? null)) return false
  flows.get(addr)!.shift()
  if (step.screen !== undefined) redraw(addr, step.screen)
  const st = core.terms.get(addr)?.status
  if (step.state) core.setStatus(addr, step.state, st?.app)
  return true
}
// The program draws a new screen, as a real one does when its menu moves on: viewers attached get it redrawn.
function redraw(addr: string, screen: string) {
  core.screens.set(addr, screen)
  core.output(addr, `\x1b[H\x1b[2J${screen.replace(/\n/g, '\r\n')}`)
}
// Someone at the computer answers in the terminal: the screen changes, the agent still blocked and its report the
// same: `app.host.send('fake.screen', { address, screen })`. The terminal's web page doesn't run in these tests, so
// nothing attaches to take those bytes: the store hears of them as the terminal view's stream would tell it
// (store.attach; store.test.ts has the stream itself). A flow's screens (the phone's own keys) don't: where no
// terminal is attached, as on the home page, no bytes come.
host.on('fake.screen', (d: any) => {
  redraw(d.address, d.screen)
  if (!core.viewers(d.address)) for (const st of stores) (st as any).drawn?.(d.address)
})
// A test moves an agent to another state: `app.host.send('fake.status', { address, state })`.
host.on('fake.status', (d: any) => {
  if (typeof d.screen === 'string') core.screens.set(d.address, d.screen)
  core.setStatus(d.address, d.state, 'app' in d ? d.app : core.terms.get(d.address)?.status?.app, { kind: d.kind, msg: d.msg })
})
// The computer's chat answer for every terminal (GET /api/chat/…): `params.chat` (JSON), else none; a test changes it
// with `app.host.send('fake.chat', answer)`, or makes the computer unreachable with `{ offline: true }`. Each ask is
// recorded in `fake-chat-asks`; a step's details are "input of <id>" and "output of <id>" (with an image when the id
// ends in "img"), unless the answer's `details` has the id; and "gone" is gone. Every image is a one-pixel PNG, or with
// `params.chatPicture` the drawn sunset (fixtures/picture.ts), to zoom (e2e/android-zoom.sh, ios-zoom.sh with CHAT=1).
// An answer with `slow` is replied that many ms after the ask.
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
let chatAnswer: any = params.chat ? JSON.parse(params.chat) : { chat: false }
const chatAsks: string[] = []
const fileAsks: string[] = []
host.on('fake.chat', (d: any) => { chatAnswer = d })
async function chat(url: string) {
  const path = url.replace(/^https?:\/\/[^/]+/, '')
  chatAsks.push(path)
  void Storage.setItem('fake-chat-asks', JSON.stringify(chatAsks))
  if (chatAnswer.offline) throw new Error('unreachable')
  if (/\/images\/[^/?]+$/.test(path)) return answer(200, { url: params.chatPicture ? SAMPLE_PICTURE : PIXEL })
  const step = /\/steps\/([^/?]+)$/.exec(path)
  if (!step) {
    const before = new URL(url).searchParams.get('before')
    if (before) {
      const page = chatAnswer.pages?.[before]
      if (!page) return answer(409, { error: 'history-changed' })
      if (page.slow) await new Promise((r) => setTimeout(r, page.slow))
      return answer(page.error ? 422 : 200, page)
    }
    // An answer with `slow` (ms) is the one current when asked, replied that much later, as a busy computer does.
    const now = chatAnswer
    if (now.slow) await new Promise((r) => setTimeout(r, now.slow))
    return answer(200, now)
  }
  const id = decodeURIComponent(step[1])
  if (chatAnswer.details?.[id]) return answer(200, chatAnswer.details[id])
  return id === 'gone' ? answer(404, { error: 'no such step' })
    : answer(200, { input: `input of ${id}`, output: `output of ${id}`, ...(id.endsWith('img') ? { images: [{ id: `${id}.0`, source: `/work/acme/${id}.png` }] } : {}) })
}
// The computer's chat setups (GET /api/chat-setups, PUT/DELETE /api/chat-setups/{agent}): `params.setups` (JSON), else
// none. Install over a "changed" file without ?force=1 is refused (409); each ask is recorded in `fake-setup-asks` as
// "METHOD path". As the Companion, which reads the file at each ask (internal/chat/pi/reader.go), a chat answer of
// setup-needed for that agent turns setup-not-loaded once it is installed, and back once it is removed.
let setups: any[] = params.setups ? JSON.parse(params.setups) : []
const setupAsks: string[] = []
host.on('fake.setups', (d: any) => { setups = d.setups })
function chatSetups(url: string, init: any) {
  const path = url.replace(/^https?:\/\/[^/]+/, '')
  const method = init?.method ?? 'GET'
  setupAsks.push(`${method} ${path}`)
  void Storage.setItem('fake-setup-asks', JSON.stringify(setupAsks))
  if (method === 'GET') return answer(200, { setups })
  const agent = decodeURIComponent(/\/api\/chat-setups\/([^/?]+)/.exec(path)?.[1] ?? '')
  const i = setups.findIndex((x) => x.agent === agent)
  if (i < 0) return answer(404, { error: 'no such setup' })
  const force = /[?&]force=1/.test(path)
  if (force && setups[i].confirmation && !path.includes(`confirmation=${encodeURIComponent(setups[i].confirmation)}`)) return answer(409, setups[i])
  if (setups[i].state === 'no-agent' || (setups[i].state === 'changed' && !force)) return answer(409, setups[i])
  setups[i] = { ...setups[i], state: method === 'PUT' ? 'installed' : 'absent' }
  if (chatAnswer.setup === agent) {
    if (method === 'PUT' && chatAnswer.unknown === 'setup-needed') chatAnswer = { ...chatAnswer, unknown: 'setup-not-loaded' }
    if (method === 'DELETE' && chatAnswer.unknown === 'setup-not-loaded') chatAnswer = { ...chatAnswer, unknown: 'setup-needed' }
  }
  return answer(200, setups[i])
}
// Another Herdr screen pins or unpins an agent: `app.host.send('fake.label', { address, labels: { 'herdr.pinned': '1' } })`.
host.on('fake.label', (d: any) => core.label(d.address, d.labels))
host.on('fake.foreground', (d: any) => {
  const term = core.terms.get(d.address)
  if (term) { term.foreground = d.foreground; core.emit('foreground', d.address, d.foreground) }
})
// A test drops the line: `app.host.send('fake.drop', {})`; the computer then stops answering.
host.on('fake.drop', () => core.drop('network'))
// Test-only trace for a real fake.drop while Chat and ConnBanner are mounted.
const connTrace = { inside: false, finished: false, limited: false, calls: 0,
  events: [] as { what: string; id?: number; inside: boolean }[] }
function traceConnDiag(what: string, fields: Record<string, string>) {
  if (params.traceConn !== '1') return
  if (what === 'connection-step' && fields.step === 'conn-before') {
    connTrace.inside = true; connTrace.finished = false; connTrace.calls = 0
    connTrace.events.push({ what: 'begin', inside: true })
  }
  if ((what === 'connection-step' && fields.step === 'conn-after') || what === 'connection-error') {
    connTrace.events.push({ what, inside: connTrace.inside })
    connTrace.inside = false
    connTrace.finished = what !== 'connection-error'
    void Storage.setItem('fake-conn-trace', JSON.stringify(connTrace))
  }
}
function traceConnSubscribers(store: Store) {
  if (params.traceConn !== '1') return
  const sub = store.conn.sub.bind(store.conn)
  type Follow = Parameters<typeof sub>[0]
  let next = 0
  const wrappers = new WeakMap<Follow, { id: number; follow: Follow }>()
  store.conn.sub = (f) => {
    let item = wrappers.get(f)
    if (!item) {
      const id = ++next
      item = { id, follow: (v) => {
        if (!connTrace.inside) { f(v); return }
        connTrace.events.push({ what: 'enter', id, inside: true })
        // Bound dispatch churn; the real callback and live Set are unchanged below this ceiling.
        if (++connTrace.calls > 64) {
          connTrace.limited = true
          throw new Error('test connection subscriber delivery limit')
        }
        try { f(v) } finally { connTrace.events.push({ what: 'leave', id, inside: connTrace.inside }) }
      } }
      wrappers.set(f, item)
    }
    const { id, follow } = item
    connTrace.events.push({ what: 'sub', id, inside: connTrace.inside })
    const off = sub(follow)
    return () => { connTrace.events.push({ what: 'off', id, inside: connTrace.inside }); return off() }
  }
}

// What the app told setDiag (src/diag.ts), in order: `fake-diag`.
const diags: string[] = []
setDiag((what, fields) => { traceConnDiag(what, fields); diags.push(`${what} ${Object.entries(fields).map(([k, v]) => `${k}=${v}`).join(' ')}`); void Storage.setItem('fake-diag', JSON.stringify(diags)) })
// The computer's daily check finds a release: `app.host.send('fake.latest', { version: '9.0.0' })`; the phone hears
// of it the next time it reads /api/info (`host.params.updateEveryMs` makes that soon).
host.on('fake.latest', (d: any) => { said = { ...said, latest: d.version } })
// herdr-core holds a method's answers until released, as it holds terminal.send for a half-typed line:
// `app.host.send('fake.hold', { method })`, then `app.host.send('fake.release', {})`.
host.on('fake.hold', (d: any) => core.holding.add(d.method))
host.on('fake.release', () => { core.holding.clear(); core.release() })
// A method the computer refuses from now on with this message: `app.host.send('fake.fail', { method, message })`; no message takes it back.
host.on('fake.fail', (d: any) => { if (d.message) core.failing.set(d.method, d.message); else core.failing.delete(d.method) })
// Text the app sent (`terminal.send`), where a test reads it (`app.storage()['fake-sent']`).
const sent: [string, string, boolean][] = []
core.onSend = (addr, text, force) => { sent.push([addr, text, force]); void Storage.setItem('fake-sent', JSON.stringify(sent)); flowed(addr, { text }) }
// What came to POST /api/files: its name, its machine, its size.
const put: [string, string, number][] = []
const landed = (q: URLSearchParams, size: number) => {
  put.push([q.get('name') ?? '', q.get('on') ?? '', size])
  void Storage.setItem('fake-put', JSON.stringify(put))
  return `/fake/uploads/${q.get('name')}`
}
// The computer's folders for the folder picker (GET/POST /api/folders); a folder made is recorded in `fake-created`.
const disk = new FakeFolders(core.home, ['src/api', 'src/demo-app', 'src/web', 'src/clients/northwind/storefront-redesign-2026/web', 'Documents', 'notes', '.config'],
  ['src/api', 'src/demo-app', 'src/clients/northwind/storefront-redesign-2026/web'])
const answer = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body })
async function folders(url: string, init: any) {
  if (init?.method === 'POST') {
    const path = await disk.create(JSON.parse(init.body).path)
    void Storage.setItem('fake-created', JSON.stringify(disk.created))
    return answer(200, { path, created: true })
  }
  const q = url.split('?')[1] ?? ''
  const r = await disk.list(decodeURIComponent(/(?:^|&)path=([^&]*)/.exec(q)?.[1] ?? ''), /(?:^|&)hidden=1/.test(q))
  return 'missing' in r ? answer(404, { error: 'no such folder', ...r }) : answer(200, r)
}
// GET /api/image as the computer answers it: notes.png isn't a picture, gone.png isn't there, any other is the sample
// screenshot; a relative path is in t1's folder. Each ask is written where a test reads it (`fake-pictures`).
const pictureAsks: string[] = []
function picture(url: string) {
  const q = new URLSearchParams(url.split('?')[1] ?? '')
  const path = q.get('path') ?? '', terminal = q.get('terminal') ?? ''
  pictureAsks.push(`${terminal} ${path}`)
  void Storage.setItem('fake-pictures', JSON.stringify(pictureAsks))
  const real = path.startsWith('/') ? path : path.startsWith('~/') ? `/Users/sam/${path.slice(2)}` : `/Users/sam/src/api/${path}`
  if (/slow\.png$/.test(path)) return new Promise(resolve => setTimeout(() => resolve(answer(200, { path: real, url: SAMPLE_PICTURE })), 3000))
  if (/notes\.png$/.test(path)) return answer(415, { error: 'not a picture', why: 'not_image', path: real })
  if (/gone\.png$/.test(path)) return answer(404, { error: 'no such file', why: 'missing', path: real })
  return answer(200, { path: real, url: SAMPLE_PICTURE })
}
// `params.picture`: a path tapped in t1 once the app is up, opening its sheet.
const tapPicture = (store: Store) => { if (params.picture) setTimeout(() => store.picture.set({ path: params.picture!, terminal: 't1' }), 50); return store }
// "unpaired": the computer refuses the saved token; a token from pairing again gets through.
let forgot = 0
const pipe = (l: Linker) => () => {
  // A second fake computer can reuse terminal addresses, but must start a fresh framed connection.
  if (params.freshPairedPipe === 'on' && l.link.get()?.token === 'new-token') {
    const paired = new FakeCore()
    paired.terms = new Map(core.terms)
    paired.docs = new Map(core.docs)
    paired.machines = [...core.machines]
    return paired
  }
  const forgotten = (scene === 'unpaired' && l.link.get()?.token === 'synthetic-token') || ((scene === 'link-forgotten' || scene === 'relaunch-forgotten') && !forgot++)
  if (forgotten) { const c = new FakeCore(); c.send = () => c.drop('unpaired'); return c }
  // "companion-off": through the tunnel nothing answers the saved link; a link from pairing again gets through.
  // `failure`: why TailPocket's last try failed (its lastFailure reason), as the Linker keeps it for the stuck hint.
  if (scene === 'companion-off' && l.link.get()?.token === 'synthetic-token') {
    const c = new FakeCore()
    c.send = () => { if (params.failure) l.failure.set(String(params.failure)); c.drop('no-answer') }
    return c
  }
  // "companion-refused": the computer at `url` refuses at once (nothing listens on the port).
  if (scene === 'companion-refused' && l.link.get()?.token === 'synthetic-token') { const c = new FakeCore(); c.send = () => c.drop('network'); return c }
  return core
}

const routes: (string | Route)[] = params.routes?.startsWith('[') ? JSON.parse(params.routes) : (params.routes ?? 'direct').split(',')
let updatePosts = 0
// `host.params.emoji` ("🐶 🌵 🔑 🚲"): pairing shows these, as a computer with the emoji check asks its user to compare
// them, and waits for the test's `fake.confirm` event ({ approve }); a no fails as TailPocket's does (unauthorized).
const confirmed = (emoji: string, onEmoji?: (e: string[]) => void) => new Promise<void>((resolve, reject) => {
  const off = host.on('fake.confirm', (d: any) => { off(); if (d?.approve) resolve(); else reject(Object.assign(new Error('unauthorized'), { code: 'unauthorized' })) })
  onEmoji?.(emoji.split(' '))
})
const fakeTunnel: Tunnel = {
  pair: async (_invite, _device, onEmoji) => {
    if (params.emoji) await confirmed(params.emoji, onEmoji)
    return JSON.stringify({ token: 'new-token', device: 'd2', name: 'studio' })
  },
  scan: async () => '', forget: () => {},
  connect: async () => ({
    baseUrl: 'http://127.0.0.1:1', close: () => {},
    path: async () => {
      const next = routes.length > 1 ? routes.shift()! : routes[0]
      if (typeof next !== 'string') return next
      if (next === 'throws') throw new Error('unreachable')
      const [route, relay] = next.split(':')
      return (route === 'relay' ? { route, relay } : { route }) as Route
    },
  }),
}
const tunnel = params.via === 'tailpocket' || params.tunnel === 'on' ? fakeTunnel : undefined
if (params.conn === 'lost') setTimeout(() => core.drop('network'), 0)

// How many times the key row's keys were drawn, where a test reads it (`app.storage()['fake-row-draws']`): each draw
// reads its key's label. A key drawn again while a finger is on it loses that press.
let rowDraws = 0
for (const k of rowKeys('keys')) {
  const label = k.label
  Object.defineProperty(k, 'label', { get: () => { void Storage.setItem('fake-row-draws', String(++rowDraws)); return label } })
}

// How many choice buttons were made, where a test reads it (`app.storage()['fake-choice-draws']`): a button made
// again while a finger is on it loses that press.
let choiceDraws = 0
const button = choiceRow.button.bind(choiceRow)
choiceRow.button = (...a) => { void Storage.setItem('fake-choice-draws', String(++choiceDraws)); return button(...a) }

// How many times the agents list was worked out, where a test reads it (`app.storage()['fake-views']`): the screens
// should share one per change, however many rows show it.
const stores: Store[] = []
function counted(store: Store) {
  traceConnSubscribers(store)
  stores.push(store)
  let views = 0
  const view = store.agentList.view.bind(store.agentList)
  store.agentList.view = (...a) => { void Storage.setItem('fake-views', String(++views)); return view(...a) }
  return store
}

mount(() => (
  <Root deps={{
    linker: new Linker({ ...io, write: contentWrite, ...(tunnel ? { tunnel } : {}) }),
    opensSettings: params.open === 'settings',
    prefs: new PrefStore(io),
    makeStore: (l) => { const s = new Store({ pipe: pipe(l), content: l.content(), tunnelled: () => l.link.get()?.via === 'tailpocket', slowSendMs: params.slowSendMs ? Number(params.slowSendMs) : undefined }); s.dialFailure = l.failure; return tapPicture(counted(s)) },
    device: 'Test phone',
    updateEveryMs: params.updateEveryMs ? Number(params.updateEveryMs) : undefined,
    tunnel,
    pairLink: opened || scene === 'relaunch-forgotten' ? String((host.params as any)?.link) : undefined,
    // Recorded where a test can read it: the app's own storage.
    pairLinkUsed: () => void Storage.setItem('pair-link-used', '1'),
    fetcher: (async (url: string, init: any) => {
      if (url.includes('/api/files')) return answer(200, { path: landed(new URLSearchParams(url.split('?')[1]), init.body.size) })
      if (url.includes('/api/folders')) return folders(url, init)
      if (url.includes('/api/chat-setups')) return chatSetups(url, init)
      if (/\/api\/chat\/[^/]+\/title$/.test(url)) {
        const asked = JSON.parse(memory.get('fake-title-asks') ?? '[]')
        asked.push(url.replace(/^https?:\/\/[^/]+/, ''))
        await Storage.setItem('fake-title-asks', JSON.stringify(asked))
        return params.savedTitle ? answer(200, JSON.parse(params.savedTitle)) : answer(404, {})
      }
      if (url.includes('/api/chat/')) return chat(url)
      // POST /api/file/check and GET /api/file: the files of the chat answer's `files` ({ path: { kind, size, text } }),
      // each asked for recorded in `fake-file-asks`; any other path is missing.
      if (url.includes('/api/file/link')) { const { path } = JSON.parse(init.body); fileAsks.push(`link ${path}`); void Storage.setItem('fake-file-asks', JSON.stringify(fileAsks)); return answer(200, { url: `/api/file?path=${encodeURIComponent(path)}&terminal=t1&key=k1` }) }
      if (url.includes('/api/file/check')) {
        const { paths } = JSON.parse(init.body)
        fileAsks.push(`check ${paths.join(' ')}`); void Storage.setItem('fake-file-asks', JSON.stringify(fileAsks))
        return answer(200, { files: paths.map((p: string) => { const f = chatAnswer.files?.[p]; return f ? { asked: p, path: `/work/acme/${p}`, name: p.split('/').pop(), kind: f.kind, size: f.size } : { asked: p, why: 'missing' } }) })
      }
      if (url.includes('/api/file?')) {
        const p = new URLSearchParams(url.split('?')[1]).get('path') ?? ''
        fileAsks.push(p); void Storage.setItem('fake-file-asks', JSON.stringify(fileAsks))
        const f = Object.values(chatAnswer.files ?? {}).find((x: any, i) => Object.keys(chatAnswer.files)[i] === p || `/work/acme/${Object.keys(chatAnswer.files)[i]}` === p) as any
        return f ? { ok: true, status: 200, json: async () => ({}), text: async () => f.text ?? '' } : answer(404, { why: 'missing' })
      }
      // POST /api/image/check: the same files as picture(): notes.png isn't a picture, gone.png isn't there.
      if (url.includes('/api/image/check')) { const { paths } = JSON.parse(init.body); return answer(200, { paths: paths.map((p: string) => ({ asked: p, picture: !/(notes|gone)\.png$/.test(p), ...(/notes\.png$/.test(p) ? { why: 'not_image' } : /gone\.png$/.test(p) ? { why: 'missing' } : {}) })) }) }
      if (url.includes('/api/image')) return picture(url)
      if (url.includes('/api/update/auto')) { const on = JSON.parse(init.body).on; said = { ...said, autoUpdate: on, ...(on ? { checks: 'on' } : {}) }; void Storage.setItem('update-auto', String(init.body)); return answer(200, {}) }
      if (url.includes('/api/update/checks')) { const on = JSON.parse(init.body).on; said = { ...said, checks: on ? 'on' : 'off', ...(on ? {} : { autoUpdate: false }) }; void Storage.setItem('update-checks', String(init.body)); return answer(200, { checks: JSON.parse(init.body).on ? 'on' : 'off' }) }
      if (url.includes('/api/update/check')) { void Storage.setItem('update-check-posts', String(++checkPosts)); return answer(200, { latest: '9.0.0' }) }
      if (url.includes('/api/update')) {
        void Storage.setItem('update-posts', String(++updatePosts))
        return answer(502, { error: 'the test computer says no' })
      }
      if (url.includes('/api/info')) return { ok: params.info !== 'none', json: async () => (params.info === 'none' ? {} : params.info ? { ...JSON.parse(params.info), ...said } : { version: '9.9.9' }) }
      const body = JSON.parse(init.body)
      const ok = body.code === 'GOOD-CODE'
      return { ok, status: ok ? 200 : 401, json: async () => (ok ? { token: 'new-token', device: 'd2', name: 'studio' } : { error: 'unknown pairing code' }) }
    }) as any,
  }} />
))
