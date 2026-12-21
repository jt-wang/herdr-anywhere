// The live connection to herdr-core and the world it shows, driven the way herdr-app's window is
// (herdr-app/src/window.rs): every change folds into the model, the model is reconciled with the core's
// terminals, and this machine's layout document is written back with compare-and-set.
import type { CliResult, FileApi, ImageApi } from './link.ts'
import type { Cli } from './model/progress.ts'
import { HcClient, HcError, type Pipe, type Stream, type StreamHandlers, type Hello } from './hc/client.ts'
import { Model, type FolderInfo, type Space, type Tab, newTab, local, machineOfAddress, spaceActiveTab, shownNode, focusedPaneOf, withPane } from './model/model.ts'
import { captureDoc, replaceDoc, captureView, applyView, parseView, type View } from './model/doc.ts'
import { Terminals, cleanTitle, type Term } from './model/terminals.ts'
import { AgentList, tellingTitle, type AgentInfo } from './model/agents.ts'
import { PIN_ORDER, missingPlaces, moveWrites, pinOrder, placeAfterLast, type Write } from './model/pin-order.ts'
import { programOf, agentArgv, INSTALLED_PROBE, installedPowershell, parseInstalled, powershell, startable, type Program } from './model/programs.ts'
const AGENT_KEYS = new Set(startable().map((p) => p.key))
import { addresses, find, modBlock, panes, parentOf, terminalOf, type Axis, type Node } from './model/layout.ts'
import { recentFolders } from './model/folders.ts'
import { activity, asks } from './model/answers.ts'
import type { Restart } from './restart.ts'
import { t as tr, type Key } from './strings/index.ts'
import { readMenu, type Menu } from './model/menu.ts'
import type { Step } from './model/ask.ts'
import { spaceMarks } from './model/marks.ts'
import { KittyImages } from './model/kitty.ts'
import type { ChatApi, ChatAnswer } from './model/chat.ts'
import { Content, type ContentIO, type CachedChat } from './content.ts'
import { diag } from './diag.ts'

function connectionErrorName(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  return ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError'].includes(name) ? name : 'other'
}

/** The herdr-core label that pins a terminal's agent to the top of the agent lists (Herdr 0.1.12 and later). */
const PIN_LABEL = 'herdr.pinned'

export type Conn = 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'failed' | 'unpaired'
export type Toast = { id: number; title: string; body?: string; level: 'info' | 'error'; action?: { pane?: string; terminal?: string; run?: () => void } }
export type Machine = { name: string; host?: string; state?: string; temporary?: boolean }
export type Slot = { version: number; last: string; available: boolean; loaded: boolean; error?: string; writing: boolean }

export type StoreIO = {
  /** Opens a byte pipe to herdr-core (a WebSocket to the companion, a fake core in tests). */
  pipe: () => Pipe
  /** The pipe goes through TailPocket: its socket ends at the phone's own forward, so how fast it fails says nothing
   *  about the computer, and a failure before it answered is no answer. */
  tunnelled?: () => boolean
  setInterval?: typeof setInterval
  clearInterval?: typeof clearInterval
  setTimeout?: typeof setTimeout
  clearTimeout?: typeof clearTimeout
  now?: () => number
  /** How long a call to herdr-core waits for its answer (HcClient's default, 10 s, when not set). */
  callTimeoutMs?: number
  /** How long a send from the input box goes unanswered before the store asks why (SLOW_SEND_MS when not set). */
  slowSendMs?: number
  /** Keeps this screen's view (focus, zoom, seen) across launches. */
  load?: (key: string) => Promise<string | null>
  save?: (key: string, value: string) => void
  /** Pairing-scoped content, separate from the older phone-wide view preferences. */
  content?: ContentIO
  /** Runs a command of the companion's own program (link.ts companionCli); null from a companion without it. */
  cli?: (args: string[]) => Promise<CliResult | null>
}

/** A send from the input box unanswered this long is told apart: herdr-core holding it, or a slow line. herdr-core 0.1.20
 *  answered a program printing all the time within about 3.2 s and refused one still starting at 5 s; only a half-typed
 *  line in the terminal held it longer (59.2 s). */
const SLOW_SEND_MS = 5000
/** How long the question that tells them apart may take: other calls answered in under 2 ms while a send was held. */
const PROBE_MS = 3000

/** What the input box of a terminal has sent and herdr-core has not answered. `held`, once it has gone unanswered
 *  SLOW_SEND_MS: `draft` when herdr-core answers other calls at once, so it is holding this one for a line typed in
 *  the terminal; `line` when it answers nothing else either. `failed` when it did not go: the box takes the text back. */
export type Sending = { address: string; text: string; held?: 'draft' | 'line'; failed?: boolean }

/** A socket that closes sooner than this after the attempt began, never having opened, was refused. */
const REFUSED_MS = 3000
const ENV = { TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'herdr' }
const BORN_GRACE_MS = 5000
/** How many left terminals the phone keeps its width on (Store.hold). */
const HELD_MAX = 6
/** Whether bytes from a terminal draw on its screen: not only titles. Codex 0.167.1, waiting on a question, blinks its
 *  title about once a second (`[ ! ] Action Required`, then `[ . ]`) and draws nothing else. */
function drawsScreen(b: Uint8Array): boolean {
  const s = new TextDecoder().decode(b).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
  return s.length > 0
}

/** How long an agent's screen stays still after it drew before its menu is read again (store.drawn), and the most
 *  it waits while the screen keeps drawing. */
const SETTLE_MS = 200
const SETTLE_MAX_MS = 1000
/** The pipe's close reasons (src/hc/ws.ts), as the status line says them. A socket that never opened is told apart by
 *  how soon it closed: a refused connection (the computer is up, nothing listens: the companion stopped) closes at once,
 *  one to a computer that is asleep or away only when the connect times out. */
export const LOST_TEXT: Record<string, Key> = {
  'no-core': 'lostNoCore',
  network: 'lostNetwork',
  refused: 'lostRefused',
  unreachable: 'lostUnreachable',
  tunnel: 'lostTunnel',
  'no-route': 'lostNoRoute',
  'no-answer': 'lostNoAnswer',
  'binary-unsupported': 'lostSlower',
  stuck: 'lostStuck',
}

/** How long the line may stay down, for no reason more telling than no answer, before the banner says what may be in
 *  the way (a network that holds connections until someone signs in, such as hotel or plane Wi-Fi; a computer that got
 *  new keys) and offers what to do. Tailcat alone can take 10–15 s to come up on a slow network. */
export const STUCK_MS = 18_000
/** Reasons that already say what is wrong and what to do: no stuck hint over them. */
const TOLD = new Set(['no-core', 'refused', 'no-route', 'binary-unsupported'])
/** What the stuck hint's first button opens: a plain-HTTP page that a network holding connections until sign-in
 *  replaces with its sign-in page (the page iOS checks for one with). */
export const SIGN_IN_CHECK_URL = 'http://captive.apple.com'

// Read only by the test connection hook; Signal ignores this registration metadata.
export type ConnSubscriberSite = 'Updates.follow' | 'Root.unpaired' | 'kit.useSignal' | 'kit.useRev' | 'ProgressData.poll'
  | 'TerminalSession' | 'Store.whenConnected' | 'Settings.ask'

/** Tiny observable so views can follow the store without knowing NSH (and tests can run without a screen). */
export class Signal<T> {
  private subs = new Set<(v: T) => void>()
  constructor(private v: T) {}
  get() { return this.v }
  set(v: T) { this.v = v; for (const s of [...this.subs]) if (this.subs.has(s)) s(v) }
  sub(f: (v: T) => void, _site?: ConnSubscriberSite) { this.subs.add(f); return () => this.subs.delete(f) }
}

/** Allow three missed 15 s core heartbeats without manufacturing business requests to keep the line alive.
 *  The socket alone doesn't tell:
 *  a close from the computer can fail to reach the phone, which then goes on saying Connected. */
const QUIET_MS = 45_000
/** A check later than this after the last one: the app was suspended, so nothing could have been heard. */
const ASLEEP_MS = 5_000
/** How long something the person just asked for waits for a lost line to come back before it fails. */
const COMEBACK_MS = 10_000

export class Store {
  readonly model = new Model()
  readonly terms = new Terminals()
  readonly agentList = new AgentList()
  readonly conn = new Signal<Conn>('idle')
  readonly error = new Signal<string>('')
  /** Why the line is down, as a code (LOST_TEXT's keys); '' while it is up. The banner adds what to do for some. */
  readonly lostWhy = new Signal<string>('')
  /** Opens pairing again, keeping this link until a new one pairs (set by the screens). */
  pairAgain?: () => void
  /** Opens Settings › Connection (set by the screens). */
  openConnection?: () => void
  /** Sets Settings › Connection back to Automatic, which takes every route the computer offers (set by the screens). */
  useAutomatic?: () => void
  /** What to run on the computer so this phone connects again, from how it was paired (restart.ts; set by the screens). */
  restart?: Restart
  /** Through TailPocket: why its last try failed (the Linker's `failure`), which the stuck hint names first. */
  dialFailure?: Signal<string>
  readonly rev = new Signal(0)
  readonly toasts = new Signal<Toast[]>([])
  readonly machines = new Signal<Machine[]>([])
  /** Composer text typed while the line was down: sent, in order, once it is back. */
  readonly pending = new Signal<{ address: string; text: string }[]>([])
  readonly sending = new Signal<Sending[]>([])
  /** Unsubmitted input belongs to this paired store, including while its composer is unmounted. Not persisted. */
  private readonly composerDrafts = new Map<string, Signal<string>>()
  composerDraft(addr: string) {
    let draft = this.composerDrafts.get(addr)
    if (!draft) { draft = new Signal(''); this.composerDrafts.set(addr, draft) }
    return draft
  }
  private settleComposerDraft(addr: string, sent: string) {
    const draft = this.composerDrafts.get(addr)
    if (draft?.get().startsWith(sent)) draft.set(draft.get().slice(sent.length).trimStart())
  }
  private broughtBack = false
  hello?: Hello
  home = ''
  shell = '/bin/zsh'
  slots = new Map<string, Slot>()
  /** What the person can see: the app is in front and a tab's panes are on screen. */
  readonly activity = new Signal(true)
  /** The visible chat decision owns its attention accent; duplicate navigation summaries stay neutral. */
  readonly chatAttention = new Signal<string | null>(null)
  readonly backgroundWatch = new Signal(true)
  get appActive() { return this.activity.get() }
  set appActive(front: boolean) {
    if (front === this.appActive) return
    this.activity.set(front)
    if (front && this.connected) {
      this.sync()
      void this.refreshMachines()
    }
    // A try made on coming back counts its own time: the time away is no sign of a network in the way.
    if (front) { this.downAt = 0; this.reconnectNow() }
    this.polling()
  }
  setBackgroundWatch(on: boolean) { this.backgroundWatch.set(on); this.polling() }
  viewingTab = false
  /** Tabs this phone draws whole, every pane on screen; the others show the focused pane. Forgotten when the app restarts. */
  shownWhole = new Set<string>()
  /** An alert, or (`again`) new words for the last one of its terminal, to be put on its notification without a sound. */
  onAlert?: (kind: 'blocked' | 'done', toast: Toast, again?: boolean) => void
  /** Each terminal's last alert while its state stays the one it rang for: Claude Code says what it did a moment after
   *  it reports done (store.test.ts "told again"). */
  private rung = new Map<string, { kind: 'blocked' | 'done'; state: string; body?: string; said: string }>()
  /** Which alerts the person wants (Settings › Alerts). */
  wants: (kind: 'blocked' | 'done') => boolean = () => true
  /** Whether agent rows say the program's name (Settings › Look, Show agent names); read where the rows draw. */
  showNames: () => boolean = () => true

  private hc?: HcClient
  private io: Required<Omit<StoreIO, 'load' | 'save' | 'content' | 'callTimeoutMs' | 'slowSendMs' | 'cli'>> & Pick<StoreIO, 'load' | 'save' | 'content' | 'callTimeoutMs' | 'slowSendMs' | 'cli'>
  private content: Content
  /** The restored layout is display-only until a complete fresh snapshot replaces it. */
  private restored = false
  private contentLoaded = false
  private restoringEvents?: any[]
  private applyingSnapshot = false
  private loop?: ReturnType<typeof setInterval>
  private pollEvery = 0
  private quietLoop?: ReturnType<typeof setInterval>
  private heardAt = 0
  private checkedAt = 0
  private born = new Map<string, number>()
  private checking = new Set<string>()
  private adopting = new Set<string>()
  /** The tabs (`space tab`) this screen is starting a terminal in and places it itself: herdr-core reports the terminal
   *  (`created`) before terminal.run answers, and adopting it then put the space or tab in twice (seen on Android). */
  private placing = new Set<string>()
  /** Original panes for terminals this screen placed but has not yet persisted in the shared document. */
  private unpersisted = new Map<string, string>()
  private firstSync = true
  /** Places a move is writing (pin-order.ts), shown until herdr-core's `labels` event for the terminal comes back. */
  private moving = new Map<string, string>()
  /** Place writes on their way (address → place), and the ones herdr-core refused: each goes out once a connection. */
  private placeWrites = new Map<string, string>()
  private placeRefused = new Set<string>()
  private savedView?: View
  private toastId = 0
  private wantConnected = false
  private retry = 0
  private gitAt = new Map<string, number>()
  private gitInfo = new Map<string, FolderInfo>() // the last lookup per folder, for panes that open there before the next
  private dirty = false
  installed = new Map<string, string[]>()
  /** Why the agents installed on a computer couldn't be read, by machine ('' for this one); none once they were. */
  installedError = new Map<string, string>()
  /** Blocked agents' menus read off their screens (model/menu.ts); a key with no menu was read and had none. */
  private menus = new Map<string, Menu | undefined>()

  constructor(io: StoreIO) {
    this.content = new Content(io.content)
    this.io = {
      setInterval: globalThis.setInterval.bind(globalThis), clearInterval: globalThis.clearInterval.bind(globalThis),
      setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis), now: () => Date.now(), tunnelled: () => false, ...io,
    }
    this.model.now = this.io.now
  }

  // ---- connection -------------------------------------------------------------------------------

  async connect(): Promise<void> {
    this.wantConnected = true
    this.attemptAt = this.io.now()
    this.attempt++
    this.clearSavedTitles()
    this.titleUnsupportedAttempt = undefined
    this.opened = false
    if (!this.downAt) {
      if (this.stuckLoop !== undefined) this.io.clearInterval(this.stuckLoop)
      this.downAt = this.io.now()
      this.stuckLoop = this.io.setInterval(() => this.checkStuck(), STUCK_MS)
    }
    diag('connection-connect', { attempt: String(this.attempt), step: 'start' })
    this.conn.set(this.retry ? 'reconnecting' : 'connecting')
    try {
      if (!this.contentLoaded) {
        this.contentLoaded = true
        await this.content.load()
        const home = this.content.home
        if (home) {
          for (const [m, doc] of home.docs) replaceDoc(doc, this.model, m ?? undefined)
          applyView(home.view, this.model)
          this.model.folderInfo = new Map(home.folders)
          this.terms.snapshot(-1, home.terms)
          this.home = home.home
          this.syncedAt = home.at
          this.restored = true
        }
        this.pending.set(this.content.pending)
        this.sending.set(this.content.sending.map((s) => ({ ...s, failed: true })))
        for (const s of this.content.sending) this.toast({ title: tr('maybeNotSent'), body: tr('sendClosed'), level: 'error', action: { terminal: s.address } })
        this.rev.set(this.rev.get() + 1)
      }
      if (!this.savedView && this.io.load) {
        const v = await this.io.load('view')
        if (v) try { this.savedView = parseView(JSON.parse(v)) } catch {}
        const changed = await this.io.load('agents.changed')
        if (changed) try { this.agentList.changed = JSON.parse(changed) } catch {}
        const seen = await this.io.load('seen')
        if (seen) try { this.seen = new Map(JSON.parse(seen)) } catch {}
        const sort = await this.io.load('agents.sort')
        if (sort === 'grouped' || sort === 'priority') this.agentList.sort = sort
      }
      if (!this.broughtBack && this.io.load) {
        this.broughtBack = true
        // Sends the app closed on, killed or swiped away while herdr-core held them: herdr-core dropped them with their
        // sender. Their text goes back to the input box, which says so.
        let left: Sending[] = []
        // New outboxes are pairing-scoped; only installations without one use the legacy send recovery.
        if (!this.content.present) try { left = JSON.parse((await this.io.load('sending')) ?? '[]') } catch {}
        if (Array.isArray(left) && left.length) {
          this.sending.set(left.map((x) => ({ address: String(x.address), text: String(x.text), failed: true })))
          for (const x of left) this.toast({ title: tr('maybeNotSent'), body: tr('sendClosed'), level: 'error', action: { terminal: String(x.address) } })
          if (this.io.content) { await this.keepSending(); this.io.save?.('sending', '[]') }
        }
      }
      this.agentList.onPersist = () => {
        this.io.save?.('agents.changed', JSON.stringify(this.agentList.changed))
      }
      const hc = new HcClient(this.io.pipe(), { timeoutMs: this.io.callTimeoutMs })
      this.hc = hc
      hc.onClose = (r) => this.lost(r)
      hc.onHeard = () => { this.heardAt = this.io.now() }
      diag('connection-connect', { attempt: String(this.attempt), step: 'hello-before' })
      this.hello = await hc.hello()
      diag('connection-connect', { attempt: String(this.attempt), step: 'hello-after' })
      this.opened = true
      diag('connection-connect', { attempt: String(this.attempt), step: 'subscribe-before' })
      if (this.restored) this.restoringEvents = []
      const snap = await hc.subscribe((m) => this.event(m))
      diag('connection-connect', { attempt: String(this.attempt), step: 'subscribe-after' })
      if (!this.restored) this.terms.snapshot(snap.seq, snap.terminals)
      await this.readEnv()
      await this.refreshMachines()
      if (this.restored) {
        // Fetch before touching the read model. Unavailable machines retain their cached spaces with unavailable
        // slots: reconcile and doc.set already exclude them. An authoritative empty layout replaces the cache.
        const docs = await Promise.all(this.machineNames().map(async (m) => {
          try { return { m, d: await this.call<{ value: unknown; version: number }>('doc.get', { name: 'herdr-app', ...(m ? { on: m } : {}) }) } }
          catch (e) { return { m, error: explain(e) } }
        }))
        if (this.hc !== hc) throw new HcError(tr('notConnected'))
        this.savedView = captureView(this.model)
        this.applyingSnapshot = true
        this.model.spaces = this.model.spaces.filter((s) => docs.some((r) => r.m === s.machine && !r.d))
        this.model.agents.clear()
        this.model.folderInfo.clear()
        this.slots.clear()
        this.terms.snapshot(snap.seq, snap.terminals)
        for (const { m, d, error } of docs) {
          if (d) await this.readDoc(m, d)
          else this.slots.set(m ?? '', { version: 0, last: '', available: false, loaded: true, writing: false, error })
        }
        this.restored = false
        this.applyingSnapshot = false
        const events = this.restoringEvents ?? []
        this.restoringEvents = undefined
        for (const e of events) this.event(e)
        this.bump()
      } else {
        await Promise.all(this.machineNames().map((m) => this.readDoc(m)))
      }
      this.retry = 0
      this.firstSync = true
      this.moving.clear()
      this.placeWrites.clear()
      this.placeRefused.clear()
      this.sync()
      this.conn.set('ready')
      this.refreshTitles()
      this.keepHome()
      void this.flushPending()
      this.error.set('')
      this.lostWhy.set('')
      this.upAgain()
      this.polling()
      this.heardAt = this.checkedAt = this.io.now()
      this.quietLoop = this.io.setInterval(() => this.checkQuiet(), 1000)
      void this.refreshInstalled(undefined)
      diag('connection-connect', { attempt: String(this.attempt), step: 'ready' })
    } catch (e: any) {
      this.restoringEvents = undefined
      diag('connection-connect-catch', { attempt: String(this.attempt), name: connectionErrorName(e) })
      this.hc?.close()
      this.hc = undefined
      // A lost line already says why and tries again.
      if (this.conn.get() !== 'unpaired' && !this.retrying) {
        this.error.set(explain(e))
        this.conn.set('failed')
      }
      throw e
    }
  }

  /** Since when the line has been down while wanted (the first try's start); 0 while it is up. */
  private downAt = 0
  /** Checks every STUCK_MS while the line is down whether it has been down that long. */
  private stuckLoop?: ReturnType<typeof setInterval>

  private upAgain() {
    this.downAt = 0
    if (this.stuckLoop !== undefined) this.io.clearInterval(this.stuckLoop)
    this.stuckLoop = undefined
  }

  /** Down STUCK_MS, still for no telling reason: the banner says what may be in the way. */
  private checkStuck() {
    const c = this.conn.get()
    if (!this.downAt || this.io.now() - this.downAt < STUCK_MS || !this.wantConnected || c === 'ready' || c === 'unpaired' || c === 'idle') return
    const was = this.lostWhy.get()
    if (was === 'stuck' || TOLD.has(was)) return
    diag('connection-stuck', { attempt: String(this.attempt), was: was || c })
    this.lostWhy.set('stuck')
    this.error.set(tr('lostStuck'))
  }

  /** The stuck hint's Try again: a try now, and the hint again only if this one gets nowhere for STUCK_MS too. A try
   *  still waiting is ended; its close starts the next one at once. */
  retryNow() {
    if (!this.wantConnected || this.conn.get() === 'ready') return
    this.downAt = 0
    this.retry = 0
    if (this.lostWhy.get() === 'stuck') { this.lostWhy.set(''); this.error.set('') }
    if (!this.hc) return this.reconnectNow()
    this.closedByUs = true
    this.hc.close()
  }
  /** The line's next close is Try again ending the try that was waiting: it says nothing about the computer. */
  private closedByUs = false

  disconnect() {
    this.wantConnected = false
    this.upAgain()
    this.stopLoops()
    this.hc?.close()
    this.hc = undefined
    this.conn.set('idle')
  }

  private stopLoops() {
    this.clearSavedTitles()
    if (this.loop) this.io.clearInterval(this.loop)
    if (this.quietLoop) this.io.clearInterval(this.quietLoop)
    this.loop = this.quietLoop = undefined
    this.pollEvery = 0
  }

  /** Terminal state arrives on the event stream. Poll only as a fallback for machine discovery and reconciliation. */
  private polling() {
    const tasks = this.pending.get().length > 0 || this.terms.list().some((t) => t.state === 'live' && this.program(t.address).agent &&
      (!t.reported || t.status?.state === 'working' || t.status?.state === 'blocked'))
    const every = !this.connected ? 0 : this.appActive ? 30_000 : this.backgroundWatch.get() && tasks ? 60_000 : 0
    if (every === this.pollEvery) return
    if (this.loop !== undefined) this.io.clearInterval(this.loop)
    this.pollEvery = every
    this.loop = every ? this.io.setInterval(() => { this.sync(); void this.refreshMachines() }, every) : undefined
  }

  private checkQuiet() {
    const now = this.io.now()
    if (now - this.checkedAt > ASLEEP_MS) this.heardAt = now
    this.checkedAt = now
    if (now - this.heardAt >= QUIET_MS) this.hc?.close()
  }

  private attemptAt = 0
  private attempt = 0
  /** The attempt whose line already said why it was lost. */
  private lostAttempt = -1
  private opened = false
  private retrying = false
  private syncedAt = 0

  /** How old the state on screen is while the line is down. */
  staleFor(): number | undefined {
    return this.conn.get() !== 'ready' && this.syncedAt ? this.io.now() - this.syncedAt : undefined
  }

  private lost(reason: string) {
    diag('connection-lost', { wanted: String(this.wantConnected), retrying: String(this.retrying), attempt: String(this.attempt) })
    let step = 'entry'
    const mark = (next: string) => {
      step = next
      diag('connection-step', { attempt: String(this.attempt), step })
    }
    const returned = (why: string) => diag('connection-return', { attempt: String(this.attempt), reason: why })
    try {
      // A retry fails after its line closed, and the close already said why (a tunnel left unanswered): keep that.
      if (reason === 'retry failed' && this.lostAttempt === this.attempt) { returned('same-attempt'); return }
      this.lostAttempt = this.attempt
      mark('stop-loops-before')
      this.stopLoops()
      mark('stop-loops-after')
      mark('clear-client-before')
      this.hc = undefined
      mark('clear-client-after')
      this.held.clear()
      if (!this.wantConnected) { returned('not-wanted'); return }
      if (reason === 'unpaired') {
        this.wantConnected = false
        this.content = new Content()
        mark('conn-before')
        this.conn.set('unpaired')
        mark('conn-after')
        mark('error-before')
        this.error.set(tr('forgotten'))
        mark('error-after')
        returned('unpaired')
        return
      }
      mark('conn-before')
      this.conn.set('reconnecting')
      mark('conn-after')
      const plain = reason === 'network' || reason === 'closed' || reason === 'retry failed'
      const ours = this.closedByUs
      this.closedByUs = false
      const why = ours ? '' : !plain || this.opened ? reason
        : this.io.tunnelled() ? 'no-answer'
        : this.io.now() - this.attemptAt < REFUSED_MS ? 'refused' : 'unreachable'
      // Once the hint is up, or due, a try that fails for no more telling reason keeps it.
      const due = this.lostWhy.get() === 'stuck' || (this.downAt > 0 && this.io.now() - this.downAt >= STUCK_MS)
      const shown = due && !ours && !TOLD.has(why) ? 'stuck' : why
      mark('lost-why-before')
      this.lostWhy.set(shown)
      mark('lost-why-after')
      mark('error-before')
      this.error.set(ours ? tr('reconnecting') : LOST_TEXT[shown] ? tr(LOST_TEXT[shown]) : plain ? tr('lostNetwork') : tr('lostReason', { reason }))
      mark('error-after')
      if (this.retrying) { returned('retry-pending'); return }
      // Back off like the desktop's 1 s retry, capped so a phone in a tunnel doesn't spin.
      const wait = Math.min(1000 * 2 ** this.retry, 15000)
      this.retry++
      this.retrying = true
      this.io.setTimeout(() => {
        diag('connection-retry-fired', { attempt: String(this.attempt), wanted: String(this.wantConnected), hasClient: String(!!this.hc) })
        this.retrying = false
        if (this.wantConnected && !this.hc) this.connect().catch(() => { if (this.wantConnected && !this.hc) this.lost('retry failed') })
      }, wait)
      diag('connection-retry-scheduled', { attempt: String(this.attempt), delay: String(wait) })
    } catch (e) {
      diag('connection-error', { attempt: String(this.attempt), step, name: connectionErrorName(e) })
      throw e
    }
  }

  /** Try again now (the network came back, the app came to the front). */
  reconnectNow() {
    if (!this.wantConnected || this.hc) return
    this.retry = 0
    this.connect().catch(() => this.lost('retry failed'))
  }

  /** The line a network report is checking, so a burst of reports asks once. */
  private lineCheck?: HcClient

  /** A new usable network can leave the old socket open but unreachable: ask over it, and rebuild that line, not the
   *  pane, only when the answer does not come. iOS reports any change in a path's details as a new path, every few
   *  seconds on some Wi-Fi networks, so a line that still answers stays. */
  networkChanged() {
    const hc = this.hc
    if (!this.connected || !hc) return this.reconnectNow()
    if (this.lineCheck === hc) return
    this.lineCheck = hc
    hc.call('server.status').then(() => {}, (e) => { if (this.hc === hc && e instanceof HcError && e.kind === 'timeout') hc.close() })
      .finally(() => { if (this.lineCheck === hc) this.lineCheck = undefined })
  }

  get connected() {
    return !!this.hc && this.conn.get() === 'ready'
  }

  /** A phone's line drops for a moment often: what the person asks for then waits for it, and has it retried at once. */
  private whenConnected(): Promise<void> {
    if (this.connected || !this.wantConnected) return Promise.resolve()
    return new Promise<void>((resolve) => {
      let off = () => {}
      const done = () => { off(); resolve() }
      off = this.conn.sub((c) => { if (this.connected || c === 'unpaired' || c === 'idle') done() }, 'Store.whenConnected') as () => void
      this.io.setTimeout(done, COMEBACK_MS)
      this.reconnectNow()
    })
  }

  call<T = any>(method: string, params: object = {}, opts: { timeoutMs?: number } = {}): Promise<T> {
    if (!this.hc) return Promise.reject(new HcError(tr('disconnected'), 'disconnected'))
    return this.hc.call<T>(method, params, opts)
  }

  /** The computer's home and the shell agents start in. A Windows computer runs machine.exec's line in cmd.exe, which
   *  has no printf: there PowerShell says them, and agents start in PowerShell 7 (pwsh) when it's installed, else in
   *  the Windows PowerShell every Windows has, as Herdr starts them (herdr-app window.rs `shell`). */
  private async readEnv() {
    try {
      const r = await this.call('machine.exec', { line: 'printf "%s\\n%s\\n" "$HOME" "$SHELL"', timeout: 10 })
      const [home, shell] = b64text(r.stdout).split('\n')
      if (r.code === 0 && home.startsWith('/')) {
        this.home = home
        this.shell = shell || '/bin/zsh'
        return
      }
    } catch {}
    try {
      const r = await this.call('machine.exec', { argv: ['powershell.exe', '-NoLogo', '-NoProfile', '-Command',
        "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $env:USERPROFILE; $p = Get-Command pwsh.exe -ErrorAction SilentlyContinue; if ($p) { $p.Source } else { 'powershell.exe' }"], timeout: 15 })
      const [home, shell] = b64text(r.stdout).split(/\r?\n/)
      if (r.code === 0 && /^[A-Za-z]:\\/.test(home) && shell) {
        this.home = home
        this.shell = shell
      }
    } catch {}
  }

  async refreshMachines() {
    try {
      const r = await this.call<{ machines: Machine[] }>('machine.list', {})
      const list = (r.machines ?? []).filter((m) => !m.temporary)
      const before = this.machineNames().join(',')
      if (JSON.stringify(list) !== JSON.stringify(this.machines.get())) this.machines.set(list)
      for (const m of list) {
        const slot = this.slots.get(m.name)
        const up = m.state === undefined || m.state === 'connected'
        if (!this.restored && (!slot || (up && !slot.available))) void this.readDoc(m.name)
      }
      if (this.machineNames().join(',') !== before) this.bump()
    } catch {}
  }

  machineNames(): (string | undefined)[] {
    return [undefined, ...this.machines.get().map((m) => m.name)]
  }

  // ---- events and documents ---------------------------------------------------------------------

  private event(msg: any) {
    if (this.restored) { this.restoringEvents?.push(msg); return }
    const r = this.terms.apply(msg)
    if (r.rereadDocs) this.cursorPrograms.clear()
    if (r.terminal && this.cursorPrograms.get(r.terminal) !== this.cursorChatKey(r.terminal)) this.cursorPrograms.delete(r.terminal)
    if (r.type === 'labels' && r.terminal && this.moving.delete(r.terminal)) r.changed = true
    if (r.rereadDocs) for (const m of this.machineNames()) void this.readDoc(m)
    if (r.doc && r.doc.name === 'herdr-app') {
      const slot = this.slots.get(r.doc.machine ?? '')
      if (!slot || slot.version !== r.doc.version) void this.readDoc(r.doc.machine)
    }
    if (!r.changed) return
    // Metadata can change without changing the status word (including switching away from an agent).
    this.dirty = true
    // A status is read now, not after the read it came in: herdr-core clears a status as soon as the program that
    // reported it exits, and words reported just before that came in the same read as the clearing.
    if (r.type === 'status') { this.sync(); return }
    this.schedule()
  }

  private scheduled = false
  private schedule() {
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      this.sync()
    })
  }

  async readDoc(machine: string | undefined, fetched?: { value: unknown; version: number }) {
    if (this.restored && !fetched) return
    const key = machine ?? ''
    try {
      const d = fetched ?? await this.call<{ value: unknown; version: number }>('doc.get', machine ? { name: 'herdr-app', on: machine } : { name: 'herdr-app' })
      const slot = this.slots.get(key)
      if (slot && slot.writing) return
      if (slot && slot.loaded && slot.version >= d.version) return
      const view = captureView(this.model)
      const created = [...this.unpersisted].flatMap(([address, pane]) => {
        const space = this.model.spaceOf(pane)
        const tab = this.model.tabOf(pane)
        if (!space || !tab || space.machine !== machine) return []
        const parent = parentOf(tab.root, pane)
        const siblings = panes(parent ?? tab.root)
        const target = siblings[siblings.findIndex(n => n.id === pane) - 1]?.id
        return [{ address, pane, space, tab, target, axis: parent?.type === 'column' ? 'column' as const : 'row' as const }]
      })
      replaceDoc(d.value, this.model, machine)
      const last = JSON.stringify(captureDoc(this.model, machine))
      // Only replay unacknowledged creations. All other layout edits retain the remote-wins policy.
      for (const c of created) {
        const existing = this.model.paneOf(c.address)
        if (existing === c.pane) {
          this.unpersisted.delete(c.address)
        } else if (existing) {
          // The other screen may already have adopted terminal.run's labels, with its own pane ID.
          const tab = this.model.tabOf(existing)!
          find(tab.root, existing)!.id = c.pane
          const parent = parentOf(tab.root, c.pane)
          if (parent?.active === existing) parent.active = c.pane
        } else if (!this.model.space(c.space.id)) {
          this.model.addSpace(c.space.id, c.space.name, c.space.folder, newTab(c.tab.id, c.tab.name, c.pane, c.address), machine)
        } else if (!this.model.tab(c.tab.id)) {
          this.model.addTab(c.space.id, newTab(c.tab.id, c.tab.name, c.pane, c.address))
        } else {
          const tab = this.model.tab(c.tab.id)!
          const target = c.target && find(tab.root, c.target) ? c.target : panes(tab.root).at(-1)?.id
          if (target) this.model.split(target, c.axis, c.pane, c.address)
        }
      }
      if (created.length) applyView(view, this.model)
      if (!slot?.loaded && this.savedView) applyView(this.savedView, this.model)
      this.slots.set(key, { version: d.version, last, available: true, loaded: true, writing: false })
      // Connecting already ends with sync. Later document changes need their own pass, not the slow fallback.
      if (this.connected || created.length && JSON.stringify(captureDoc(this.model, machine)) !== last) this.schedule()
      this.bump()
    } catch (e: any) {
      const slot = this.slots.get(key)
      this.slots.set(key, { version: slot?.version ?? 0, last: slot?.last ?? '', available: false, loaded: true, writing: false, error: explain(e) })
      this.bump()
    }
  }

  /** Writes with compare-and-set; remote edits win conflicts, while unpersisted terminal creations survive. */
  private async flush() {
    for (const machine of this.machineNames()) {
      const key = machine ?? ''
      const slot = this.slots.get(key)
      if (!slot || !slot.available || slot.writing) continue
      const doc = captureDoc(this.model, machine)
      const text = JSON.stringify(doc)
      if (text === slot.last) continue
      slot.writing = true
      try {
        const r = await this.call<{ version: number }>('doc.set', { name: 'herdr-app', ...(machine ? { on: machine } : {}), version: slot.version, value: doc })
        slot.version = r.version
        slot.last = text
        for (const [address, pane] of this.unpersisted) {
          if (machineOfAddress(address) !== machine) continue
          if (doc.spaces.some(s => s.tabs.some(t => panes(t.root).some(p => p.id === local(pane, machine) && terminalOf(p) === local(address, machine))))) this.unpersisted.delete(address)
        }
      } catch (e: any) {
        if (e instanceof HcError && e.kind === 'conflict') {
          slot.writing = false
          await this.readDoc(machine)
          this.toast({ title: tr('layoutChanged'), body: tr('layoutChangedBody'), level: 'info' })
          continue
        }
      } finally {
        slot.writing = false
      }
    }
  }

  private requireDoc(machine: string | undefined) {
    const slot = this.slots.get(machine ?? '')
    if (slot?.available) return
    throw new HcError(slot?.error ?? (machine ? tr('noMachine', { machine }) : tr('layoutUnavailable')))
  }

  // ---- event-driven sync and slow fallback: status, seen, alerts, reconcile, flush ---------------

  sync() {
    if (!this.hc || this.restored) return
    this.syncedAt = this.io.now()
    const live = new Map(this.terms.list().filter((t) => t.state === 'live').map((t) => [t.address, t]))
    const visible = new Set(this.model.visibleAddresses())
    const looking = (a: string) => this.appActive && this.viewingTab && visible.has(a)
    let changed = this.dirty
    this.dirty = false
    for (const t0 of this.terms.list()) {
      // Codex says done: whether it waits on "Implement this plan?" is on its screen only. Its word waits for that read.
      if (t0.reported && t0.status?.app === 'codex' && t0.status.state === 'done' && !this.planSeen.has(t0.status)) {
        if (this.firstSync) this.planQuiet.add(t0.address)
        void this.readPlan(t0)
        continue
      }
      const t = this.asShown(t0)
      // The plan's dialog closed with "No, stay in Plan mode": Codex says idle, and nothing finished.
      if (t !== t0) this.planWaits.add(t.address)
      else if (this.planWaits.delete(t.address) && t.status?.state === 'idle') this.planQuiet.add(t.address)
      const word = t.reported && t.status?.state ? t.status.state : undefined
      const prev = this.model.agents.get(t.address)?.word
      if (!this.model.setWord(t.address, word, t.status?.app ?? undefined, looking(t.address))) { this.ringAgain(t); continue }
      this.rung.delete(t.address)
      changed = true
      if (this.firstSync || this.planQuiet.delete(t.address)) continue
      const sub = !!t.parent && this.model.paneOf(t.address) === undefined
      const kind = this.model.alertFor(t.address, sub, prev, word, looking(t.address))
      if (kind) this.ring(kind, t)
    }
    if (this.appActive && this.viewingTab && this.model.markSeen([...visible])) changed = true
    for (const t0 of this.terms.list()) {
      const t = this.asShown(t0)
      const blocked = t.state === 'live' && t.reported && t.status?.state === 'blocked'
      if (blocked && !this.menus.has(t.address)) { this.menus.set(t.address, undefined); void this.readChoices(t.address, 3) }
      else if (!blocked && this.menus.delete(t.address)) { this.menuTries.delete(t.address); changed = true }
    }
    for (const t of this.terms.list()) {
      const cwd = t.foreground?.cwd ?? t.cwd
      const p = this.model.paneOf(t.address)
      if (p && cwd && this.model.paneFolders.get(p) !== cwd) {
        this.model.paneFolders.set(p, cwd)
        changed = true
      }
    }
    this.firstSync = false
    this.keepPlaces()
    void this.flushPending()
    if (this.reconcile(live)) changed = true
    void this.flush()
    if (this.appActive) void this.refreshGit()
    this.polling()
    this.refreshTitles()
    if (changed) this.bump()
  }

  private ring(kind: 'blocked' | 'done', t: Term) {
    const toast = this.alertToast(kind, t)
    const pane = this.model.paneOf(t.address)
    const tab = pane ? this.model.tabOf(pane) : undefined
    if (tab?.settled !== undefined) this.model.unsettle(tab.id)
    if (!this.wants(kind)) return
    if (t.status?.state) this.rung.set(t.address, { kind, state: t.status.state, body: toast.body, said: saidBy(t) })
    if (!(this.appActive && this.viewingTab && this.model.visibleAddresses().includes(t.address))) this.toast(toast)
    this.onAlert?.(kind, toast)
  }

  /** Same state, new words: the last alert of this terminal says them. */
  private ringAgain(t: Term) {
    const r = this.rung.get(t.address)
    if (!r || t.status?.state !== r.state) return
    // The alert's words come from what the agent reports: unchanged, they are the same words, and working them out
    // again on every pass for every agent that rang cost a whole agents list each.
    const said = saidBy(t)
    if (said === r.said) return
    r.said = said
    const toast = this.alertToast(r.kind, t)
    if (toast.body === r.body) return
    r.body = toast.body
    this.onAlert?.(r.kind, toast, true)
  }

  private alertToast(kind: 'blocked' | 'done', t: Term): Toast {
    const pane = this.model.paneOf(t.address)
    const space = pane ? this.model.spaceOf(pane) : undefined
    const tab = pane ? this.model.tabOf(pane) : undefined
    // Named as its row is: its tab's name or title, quoted so it reads as a name; with none, its program's name.
    const p0 = this.program(t.address)
    const shown = p0.agent ? this.agentsView().detail.get(t.address) : undefined
    const title = shown && shown !== p0.name ? shown : undefined
    const name = this.terminalName(t)
    // What it asks or did, in its own words, then where it is. Folded, a notification shows the first line alone: on
    // Android because MainActivity.notify gives it that line only (Android itself would join the lines with spaces).
    const place = space && tab ? `${this.spaceName(space)} › ${Model.tabName(space, tab)}` : undefined
    // Any program can report its state; only an agent's title is its summary of the task (a shell's is user@host:path).
    const p = this.program(t.address)
    const said = activity(t.status, p.agent ? cleanTitle(t.title) : '', p.name)
    // Not twice: an agent whose title says what it did is named by it already, as its row hides that line too.
    const body = [said === title ? '' : said, place].filter(Boolean).join('\n') || undefined
    return kind === 'blocked'
      ? { id: 0, title: title ? tr('titleNeedsYou', { name: title }) : tr('nameNeedsYou', { name }), body, level: 'error', action: { terminal: t.address } }
      : { id: 0, title: title ? tr('titleFinished', { name: title }) : tr('nameFinished', { name }), body, level: 'info', action: { terminal: t.address } }
  }

  private reconcile(live: Map<string, Term>): boolean {
    const now = this.io.now()
    let changed = false
    // A sub-agent in more than one pane: up to 0.1.26 every Keep of it added another tab. Its first pane stays and the
    // others go, without ending it: herdr-app keeps one pane per terminal (window.rs `keep_terminal`).
    const shown = new Set<string>()
    for (const c of [...this.model.tabs()]) for (const n of panes(c.root)) {
      const a = terminalOf(n)
      if (!a || !live.get(a)?.parent) continue
      if (!shown.has(a)) { shown.add(a); continue }
      if (!this.slots.get(machineOfAddress(a) ?? '')?.available) continue
      this.model.removePane(n.id)
      changed = true
    }
    // Panes whose terminal is gone: ask whether it ended (it may be on its way back after a core restart).
    for (const c of this.model.tabs()) for (const n of panes(c.root)) {
      const a = terminalOf(n)
      if (!a || live.has(a) || this.checking.has(a) || now - (this.born.get(a) ?? 0) < BORN_GRACE_MS) continue
      const machine = machineOfAddress(a)
      if (!this.slots.get(machine ?? '')?.available) continue
      this.checking.add(a)
      this.call('terminal.get', { terminal: a }).then(
        (r) => r.state !== 'live' && (r.reason === 'exited' || r.reason === 'killed'),
        (e) => e instanceof HcError && e.kind === 'not_found',
      ).then((closed) => {
        this.checking.delete(a)
        const pane = this.model.paneOf(a)
        if (!closed || !pane) return
        this.model.removePane(pane)
        // Only a change earns another pass now; otherwise the next loop asks again (no change → no loop).
        if (this.model.paneOf(a) === pane) return
        this.dirty = true
        this.schedule()
      })
    }
    // Live terminals labeled for a space that no pane shows: place them (started by an agent, a script, another screen).
    const orphans = [...live.values()].filter((t) => this.model.paneOf(t.address) === undefined && !this.adopting.has(t.address))
      .map((t) => {
        const machine = machineOfAddress(t.address)
        const space = t.labels?.['herdr.space']
        if (!space || !this.slots.get(machine ?? '')?.available) return undefined
        const tab = t.labels?.['herdr.tab'] || undefined
        return { t, machine, space: machine ? `${machine}/${space}` : space, tab: tab && machine ? `${machine}/${tab}` : tab }
      }).filter((o): o is NonNullable<typeof o> => !!o)
      .sort((a, b) => (a.t.address < b.t.address ? -1 : 1))
    for (const o of orphans) {
      this.adopting.add(o.t.address)
      void (async () => {
        try {
          const rec = await this.call<Term>('terminal.get', { terminal: o.t.address })
          const labels = rec.labels ?? {}
          if (rec.state !== 'live' || labels['herdr.space'] !== local(o.space, o.machine)) return
          if (rec.keep !== true) await this.call('terminal.keep', { terminal: o.t.address, keep: true })
          if (this.model.paneOf(o.t.address) !== undefined || this.placing.has(`${o.space} ${o.tab}`)) return
          this.model.adopt(o.t.address, o.space, o.tab, rec.foreground?.cwd ?? rec.cwd ?? this.home)
          if (this.model.paneOf(o.t.address) === undefined) return
          this.dirty = true
          this.schedule()
        } catch {} finally {
          this.adopting.delete(o.t.address)
        }
      })()
    }
    return changed
  }

  private bump() {
    if (this.applyingSnapshot) return
    this.io.save?.('view', JSON.stringify(captureView(this.model)))
    this.keepHome()
    this.rev.set(this.rev.get() + 1)
  }

  private keepHome() {
    if (!this.io.content || this.conn.get() !== 'ready' || this.restored || this.machineNames().some((m) => !this.slots.get(m ?? '')?.available)) return
    this.content.home = {
      at: this.syncedAt,
      docs: this.machineNames().map((m) => [m ?? null, captureDoc(this.model, m)]),
      // No terminal bytes, records, images or command output: only the metadata the home rows use.
      terms: this.terms.list().map(({ address, name, state, argv, cwd, labels, parent, title, status, reported, foreground }) =>
        ({ address, name, state, argv, cwd, labels, parent, title, status, reported, foreground })),
      folders: [...this.model.folderInfo], view: captureView(this.model), home: this.home,
    }
    void this.saveContent().catch((e) => this.cacheError(e))
  }

  private saveContent() {
    this.content.pending = this.pending.get()
    this.content.sending = this.sending.get().map(({ address, text }) => ({ address, text }))
    return this.content.save()
  }

  private cacheError(e: unknown) { this.toast({ title: String(e instanceof Error ? e.message : e), level: 'error' }) }

  cachedChat(address: string) { return this.content.chats.get(address) }

  rememberChat(address: string, answer: CachedChat) {
    this.content.remember(address, { ...answer, reading: this.cachedChat(address)?.reading })
    void this.saveContent().catch((e) => this.cacheError(e))
  }

  rememberChatPosition(address: string, reading: CachedChat['reading']) {
    const answer = this.cachedChat(address)
    if (!answer) return
    this.content.remember(address, { ...answer, reading })
    void this.saveContent().catch((e) => this.cacheError(e))
  }

  toast(t: Omit<Toast, 'id'>) {
    const toast = { ...t, id: ++this.toastId }
    this.toasts.set([...this.toasts.get(), toast].slice(-4))
    this.io.setTimeout(() => this.dismiss(toast.id), 5000)
  }

  dismiss(id: number) {
    this.toasts.set(this.toasts.get().filter((t) => t.id !== id))
  }

  // ---- what the screens show ---------------------------------------------------------------------

  term(addr: string | undefined) {
    const t = addr ? this.terms.get(addr) : undefined
    return t && this.asShown(t)
  }

  /** Codex's done reports, read on its screen (readPlan): true when it waits on "Implement this plan?". */
  private planSeen = new WeakMap<object, boolean>()
  private planReading = new WeakSet<object>()
  /** Terminals whose next word is set without an alert: read at the first pass, as every other one then; or their
   *  plan's dialog was closed. */
  private planQuiet = new Set<string>()
  /** Terminals shown waiting on "Implement this plan?". */
  private planWaits = new Set<string>()

  /** A terminal as the screens show it: a Codex waiting on "Implement this plan?" is blocked on a permission for
   *  the plan, as Claude Code reports its own (status kind "permission", msg "approve plan"). */
  private asShown(t: Term): Term {
    const st = t.status
    if (!st || st.app !== 'codex' || st.state !== 'done' || this.planSeen.get(st) !== true) return t
    return { ...t, status: { ...st, state: 'blocked', kind: 'permission', msg: 'approve plan' } }
  }

  /** Reads a Codex's screen once per done report for "Implement this plan?" (Codex 0.167.1 reports done meanwhile,
   *  and its status and events say nothing else after a finished turn, measured), then passes again. */
  private async readPlan(t: Term) {
    const st = t.status!
    if (this.planReading.has(st)) return
    this.planReading.add(st)
    let menu: Menu | undefined
    try { menu = readMenu('codex', (await this.call<{ text: string }>('terminal.read', { terminal: t.address, lines: 0 })).text ?? '') } catch {}
    const plan = menu?.question === 'Implement this plan?'
    this.planSeen.set(st, plan)
    if (plan && this.terms.get(t.address)?.status === st) { this.menus.set(t.address, menu); this.menuTries.set(t.address, 0) }
    this.dirty = true
    this.sync()
  }

  program(addr: string | undefined): Program {
    const t = this.term(addr)
    if (addr && this.cursorPrograms.get(addr) === this.cursorChatKey(addr)) return programOf('cursor', [])
    return programOf(t?.status?.app ?? null, t?.foreground?.argv ?? t?.argv ?? [])
  }

  private cursorPrograms = new Map<string, string>()
  private savedTitles = new Map<string, { key: string; at: number; title?: string; session?: string; pending: boolean; controller: AbortController }>()
  private titleRequests = new Set<AbortController>()
  private titleUnsupportedAttempt?: number

  private clearSavedTitles() {
    const hadTitles = this.savedTitles.size > 0
    this.savedTitles.clear()
    for (const controller of this.titleRequests) controller.abort()
    this.titleRequests.clear()
    if (hadTitles) this.bump()
  }

  /** This is process ownership, not activity: working/done changes do not invalidate a saved name. */
  private titleKey(addr: string): string {
    const t = this.term(addr), pane = this.model.paneOf(addr), tab = pane ? this.model.tabOf(pane) : undefined
    const p = this.program(addr)
    if (addr.includes('/') || !t || t.state !== 'live' || !tab || (tab.name && tab.name !== p.name) || t.name || !['claude', 'codex', 'pi', 'omp', 'opencode', 'cursor', 'antigravity'].includes(p.key)) return ''
    if (tellingTitle(cleanTitle(t.title), p.name, p.key)) return ''
    // Match Companion Service.pane: only this app's reported session IDs, independent of record order/activity.
    const sessions = Object.entries(t.records ?? {}).filter(([, record]) =>
      typeof t.status?.app === 'string' && record !== null && typeof record === 'object'
      && 'app' in record && record.app === t.status.app).map(([id]) => id).sort()
    return JSON.stringify([this.attempt, p.key, t.pid, t.created_ms, t.argv, t.foreground?.pid, t.foreground?.argv,
      t.identity, t.labels?.['herdr-anywhere.chat.pid'], t.labels?.['herdr-anywhere.chat.session'], sessions])
  }

  private savedTitle(addr: string): string | undefined {
    const entry = this.savedTitles.get(addr)
    return entry && entry.key === this.titleKey(addr) ? entry.title : undefined
  }

  /** Home needs names too. Reuse sync's existing foreground timer; at most two reads and one per pane per 30 s. */
  private refreshTitles() {
    let changed = false
    for (const [addr, entry] of this.savedTitles) if (entry.key !== this.titleKey(addr)) {
      this.savedTitles.delete(addr); entry.controller.abort(); changed ||= !!entry.title
    }
    if (changed) this.bump()
    if (!this.connected || !this.appActive || !this.chat?.title || this.titleUnsupportedAttempt === this.attempt) return
    for (const t of this.terms.list()) {
      if (this.titleRequests.size >= 2) break
      const key = this.titleKey(t.address)
      if (!key) continue
      const previous = this.savedTitles.get(t.address), now = this.io.now()
      if (previous && (previous.pending || now - previous.at < 30_000)) continue
      const controller = new AbortController()
      const entry = { key, at: now, title: previous?.title, session: previous?.session, pending: true, controller }
      this.savedTitles.set(t.address, entry)
      this.titleRequests.add(controller)
      const read = this.chat.title.bind(this.chat)
      let abort: () => void = () => {}
      const aborted = new Promise<never>((_, reject) => {
        abort = () => reject(new Error('title-aborted'))
        controller.signal.addEventListener('abort', abort, { once: true })
      })
      const timeout = this.io.setTimeout(() => controller.abort(), 5000)
      void Promise.race([Promise.resolve().then(() => {
        if (controller.signal.aborted) throw new Error('title-aborted')
        return read(t.address, controller.signal)
      }), aborted]).then((answer) => {
        if (controller.signal.aborted || !this.connected || this.savedTitles.get(t.address) !== entry || key !== this.titleKey(t.address)) return
        if (answer.unsupported) {
          this.titleUnsupportedAttempt = this.attempt
          this.clearSavedTitles()
          return
        }
        const title = answer.session && answer.title?.trim() ? answer.title.trim() : undefined
        entry.session = answer.session
        if (entry.title !== title) { entry.title = title; this.bump() }
      }).catch(() => {}).finally(() => {
        this.io.clearTimeout(timeout)
        controller.signal.removeEventListener('abort', abort)
        entry.pending = false
        this.titleRequests.delete(controller)
        this.refreshTitles()
      })
    }
  }
  readonly chatSetupRevision = new Signal(0)

  chatSetupChanged(agent: string) {
    if (agent === 'cursor') this.chatSetupRevision.set(this.chatSetupRevision.get() + 1)
  }

  /** Labels are only a discovery hint. Only the companion can validate the process and its terminal ancestry. */
  cursorChatKey(addr: string): string {
    const t = this.term(addr)
    if (!t || t.state !== 'live') return ''
    const p = programOf(t.status?.app ?? null, t.foreground?.argv ?? t.argv)
    if (p.key !== 'cursor' && (t.status?.app || t.foreground || (!p.shell && !t.labels['herdr-anywhere.chat.cursor.cwd']))) return ''
    return JSON.stringify([this.attempt, t.pid, t.argv, t.foreground, t.status, t.labels['herdr-anywhere.chat.pid'],
      t.labels['herdr-anywhere.chat.session'], t.labels['herdr-anywhere.chat.cursor.cwd']])
  }

  acceptChatProgram(addr: string, key: string, answer: ChatAnswer) {
    if (!key || key !== this.cursorChatKey(addr)) return
    const before = this.cursorPrograms.get(addr)
    if (answer.chat && answer.program === 'cursor') this.cursorPrograms.set(addr, key)
    else this.cursorPrograms.delete(addr)
    if (before !== this.cursorPrograms.get(addr)) { this.dirty = true; this.sync() }
  }

  terminalName(t: Term | undefined): string {
    if (!t) return tr('terminal')
    const p = this.program(t.address)
    return t.name || (p.shell ? cleanTitle(t.title) || p.name : p.name)
  }

  /** What an agent is doing or did, in its own words (model/answers.ts). */
  activityOf(addr: string | undefined): string {
    const t = this.term(addr)
    if (!t) return ''
    const p = this.program(t.address)
    return p.agent ? this.asksOf(t.address) || activity(t.status, cleanTitle(t.title), p.name) : ''
  }

  /** Position metadata for a row, separate from activity and notification text. */
  contextOf(addr: string): { cwd: string; branch?: string } | undefined {
    const t = this.term(addr)
    if (!t) return undefined
    const cwd = t.foreground?.cwd || t.cwd
    if (typeof cwd !== 'string' || !cwd) return undefined
    // Only use Git metadata cached for this exact machine/folder, never a previous folder's branch.
    return { cwd, branch: this.gitInfo.get(this.gitKey(t))?.branch }
  }

  /** What a blocked agent asks: the question on its screen once its choices were read there, else its report's words.
   *  Claude Code 2.1.325 keeps the first question's words in its report through every question of one ask
   *  (its status read at every step of a three-question ask), so the report alone would show the first question to the end. */
  asksOf(addr: string | undefined): string {
    const t = this.term(addr)
    if (!t || t.status?.state !== 'blocked') return ''
    const m = t.status.kind === 'question' ? this.menus.get(t.address) : undefined
    return m?.question || asks(t.status)
  }

  /** A pane header's name (herdr-app defaults/mods/pane): a shell or an agent by its program, anything else by its title. */
  paneName(addr: string | undefined): string {
    const t = this.term(addr)
    if (!t) return tr('terminal')
    const p = this.program(t.address)
    return (p.agent || p.shell ? p.name : cleanTitle(t.title)) || p.name
  }

  spaceName(s: Space) {
    return this.model.spaceName(s, this.home)
  }

  /** Each space's badge colour, by space id (model/marks.ts). */
  spaceMarks(): Record<string, string> {
    return spaceMarks(this.model.spaces.map((s) => ({ id: s.id, name: this.spaceName(s) })))
  }

  /** A tab's caption: its name; an automatic one shows its program, as the tab bar does. */
  tabLabel(s: Space, c: Tab): string {
    if (c.name) return c.name
    const lead = this.leadPane(c)
    const a = lead && terminalOf(lead)
    if (!a) return Model.tabName(s, c)
    const p = this.program(a)
    return p.shell ? tr('terminal') : p.name
  }

  leadPane(c: Tab): Node | undefined {
    const all = panes(c.root).filter((n) => terminalOf(n))
    return all.find((n) => this.program(terminalOf(n)).agent && this.term(terminalOf(n))?.reported) ?? all.find((n) => n.id === c.focused) ?? all[0]
  }

  /** An agent: it reports its status, or runs an agent program that reports none (OpenCode before 2.2, see agents()). */
  isAgent(addr: string | undefined): boolean {
    const p = this.program(addr)
    return p.agent || AGENT_KEYS.has(p.key)
  }

  statusOf(addr: string | undefined) {
    return addr ? this.model.status(addr) : undefined
  }

  tabStatus(c: Tab) {
    return this.model.rollup(addresses(c.root))
  }

  spaceStatus(s: Space) {
    return this.model.rollup(s.tabs.flatMap((c) => addresses(c.root)))
  }

  /** Terminals whose program reports a status, in space, tab, pane order (herdr's `agents()`), and the agents that never
   *  report one (OpenCode before 2.2 prints no OSC 7501: its packages/tui/src/context/program-status.ts came in
   *  with anomalyco/opencode#55172, is in the v2.2.0 release and not in v1.19.5), known by what they run. */
  agents(): AgentInfo[] {
    const out: AgentInfo[] = []
    const focusedPane = this.viewingTab ? this.model.focusedPane() : undefined
    for (const s of this.model.spaces) for (const [ti, c] of s.tabs.entries()) for (const n of panes(c.root)) {
      const a = terminalOf(n)
      const t = a ? this.term(a) : undefined
      const st = a ? this.model.status(a) : undefined
      if (!a || !t || t.state !== 'live') continue
      const p = this.program(a)
      if (!st && !AGENT_KEYS.has(p.key)) continue
      out.push({
        address: a, pane: n.id, space: s.id, space_name: this.spaceName(s), tab: c.id, tab_name: c.name || String(ti + 1), named: !!c.name,
        status: st, app: t.status?.app ?? null, title: cleanTitle(t.title), terminalName: t.name || undefined, savedTitle: this.savedTitle(a), seq: this.model.agents.get(a)?.seq ?? 0,
        focused: n.id === focusedPane, pinned: !!t.labels?.[PIN_LABEL], place: this.moving.get(a) ?? t.labels?.[PIN_ORDER], programName: p.name, programKey: p.key,
        kind: t.status?.state === 'blocked' ? t.status?.kind ?? null : null, msg: t.status?.state === 'blocked' ? t.status?.msg ?? '' : '',
      })
    }
    return out
  }

  /** Pins or unpins an agent on the computer, as the desktop's `terminal.pin` does: the label shows on every screen
   *  when herdr-core's `labels` event comes back. An empty value removes the label (herdr-core 0.1.18).
   *  Herdr 0.1.13 writes the same values, "1" or "". In the same call, its place in Pinned: last, or none. */
  async pin(addr: string, pinned: boolean) {
    const place = pinned ? placeAfterLast(this.pinnedRows().filter((a) => a.address !== addr)) : ''
    await this.call('terminal.label', { terminal: addr, labels: { [PIN_LABEL]: pinned ? '1' : '', [PIN_ORDER]: place } })
  }

  /** Pinned's rows in their order (pin-order.ts). */
  pinnedRows(): AgentInfo[] {
    return this.shown().view.groups.find((g) => g.id === 'pinned')?.members ?? []
  }

  /** Moves a pinned agent to index `to` of Pinned: writes its place (and its neighbours' when they have none to go
   *  between), showing the new order at once; a refused write puts it back and rejects. */
  async movePin(addr: string, to: number) {
    if (!this.hc) throw new HcError(tr('disconnected'), 'disconnected')
    const writes = moveWrites(this.pinnedRows(), addr, to)
    if (!writes.length) return
    for (const w of writes) this.moving.set(w.address, w.place)
    this.bump()
    try {
      await Promise.all(writes.map((w) => this.call('terminal.label', { terminal: w.address, labels: { [PIN_ORDER]: w.place } })))
    } catch (e) {
      for (const w of writes) if (this.moving.get(w.address) === w.place) this.moving.delete(w.address)
      this.bump()
      throw e
    }
  }

  /** Each sync: a place for every pinned agent without one (pinned in Herdr Desktop App, which writes herdr.pinned
   *  alone: last, the first time a phone sees it), and no place left on an agent unpinned there. herdr.pinned is
   *  never written here. Works over agents(), not the view, so a sync works the list out no more often. */
  private keepPlaces() {
    const writes: Write[] = missingPlaces(pinOrder(this.agents().filter((a) => a.pinned)))
    for (const t of this.terms.list()) if (t.state === 'live' && !t.labels?.[PIN_LABEL] && t.labels?.[PIN_ORDER] !== undefined) writes.push({ address: t.address, place: '' })
    for (const w of writes) {
      const key = `${w.address}=${w.place}`
      if (this.placeWrites.has(w.address) || this.placeRefused.has(key)) continue
      this.placeWrites.set(w.address, w.place)
      this.call('terminal.label', { terminal: w.address, labels: { [PIN_ORDER]: w.place } })
        .catch(() => this.placeRefused.add(key))
        .finally(() => this.placeWrites.delete(w.address))
    }
  }

  agentsView() {
    return this.agentList.view(this.agents(), this.terms.list(), this.io.now())
  }

  /** The agents and their view as the screens show them, worked out once per change: every row of a redraw reads this
   *  one. Each row working it out again, over every terminal, made one redraw of the home screen with 28 agents take
   *  150 ms on the Android emulator, and taps waited behind it. Every change the screens follow moves `rev` (model
   *  edits go through changed(), the terminals' records through `terms.version`). */
  shown(): { agents: AgentInfo[]; view: ReturnType<AgentList['view']> } {
    const key = `${this.rev.get()} ${this.terms.version} ${this.viewingTab} ${this.agentList.sort} ${this.conn.get()}`
    const machines = this.machines.get()
    if (this.shownMemo?.key !== key || this.shownMemo.machines !== machines) {
      const agents = this.agents()
      this.shownMemo = { key, machines, agents, view: this.agentList.view(agents, this.terms.list(), this.io.now()) }
    }
    return this.shownMemo
  }
  private shownMemo?: { key: string; machines: unknown; agents: AgentInfo[]; view: ReturnType<AgentList['view']> }

  /** Every agent that waits on you, across the spaces, the longest wait first. */
  queue(): AgentInfo[] {
    return this.shown().agents.filter((a) => a.status === 'blocked').sort((x, y) => this.agentList.since(x) - this.agentList.since(y))
  }

  /** "space › tab", as the pane's header says it. */
  place(a: AgentInfo): string {
    const sp = this.model.space(a.space)
    const tab = sp?.tabs.find((c) => c.id === a.tab)
    return sp && tab ? `${this.spaceName(sp)} › ${this.tabLabel(sp, tab)}` : a.space_name
  }

  private pictures = new Map<string, KittyImages>()
  /** A terminal's Kitty pictures (model/kitty.ts), kept while the app runs: herdr-core sends a pane opened again as one
   *  screen of placeholders, without them. The 4 terminals opened last keep theirs, each up to its limit there. */
  picturesOf(addr: string) {
    const k = this.pictures.get(addr) ?? new KittyImages()
    this.pictures.delete(addr)
    this.pictures.set(addr, k)
    while (this.pictures.size > 4) this.pictures.delete(this.pictures.keys().next().value!)
    return k
  }

  private seen = new Map<string, { at: number; tail: string[] }>()
  /** When you last looked at a pane and the last lines you saw there (model/seen.ts), kept on the phone. */
  lastSeen(addr: string) { return this.seen.get(addr) }
  saw(addr: string, tail: string[], at = this.io.now()) {
    this.seen.delete(addr)
    this.seen.set(addr, { at, tail })
    while (this.seen.size > 200) this.seen.delete(this.seen.keys().next().value!)
    this.io.save?.('seen', JSON.stringify([...this.seen]))
  }

  private composeFocus: string | undefined
  /** `addr`'s composer takes the focus when its pane shows it (a choice on home that wants text), once. */
  focusComposerOn(addr: string | undefined) { this.composeFocus = addr }
  wantsComposerFocus(addr: string): boolean { return this.composeFocus === addr }

  /** Answers a blocked agent's prompt (its keys off its screen, model/menu.ts): presses them, then types `text` and Enter for a reply.
   * herdr-core sends both once nobody has typed for a moment; `force` lets the text reach a blocked program. */
  /** A choice tapped (the terminal view's row, the home page's): its keys, then the screen read again as after a
   *  card's tap (follow), so the row shows the next question even where no terminal is attached to say it changed. */
  async answer(addr: string, a: { keys: string[] }, text?: string) {
    const before = JSON.stringify(this.menus.get(addr) ?? null)
    await this.call('terminal.keys', { terminal: addr, keys: a.keys })
    if (text !== undefined) await this.call('terminal.send', { terminal: addr, text, force: true })
    void this.follow(addr, before)
  }

  /** A decision card's tap (model/ask.ts): its keys and text in order, then the screen read again until it shows
   *  something else, 5 times 400 ms apart at most. 'moved': the agent went on (another screen, or not blocked any
   *  more); 'same': the screen didn't change, and the card stays as it was. */
  async press(addr: string, steps: Step[]): Promise<'moved' | 'same'> {
    const before = JSON.stringify(this.menus.get(addr) ?? null)
    for (const st of steps) {
      if ('keys' in st) await this.call('terminal.keys', { terminal: addr, keys: st.keys })
      else await this.call('terminal.send', { terminal: addr, text: st.text, force: true })
    }
    return this.follow(addr, before)
  }

  /** After the phone's own keys: the screen read again until it shows something else than `before`, 5 times 400 ms
   *  apart at most, and only then. */
  private async follow(addr: string, before: string): Promise<'moved' | 'same'> {
    if (!this.menus.has(addr)) return 'moved'
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => this.io.setTimeout(r, 400))
      if (!this.menus.has(addr)) return 'moved'
      let menu: Menu | undefined
      try { menu = readMenu(this.terms.get(addr)?.status?.app, (await this.call<{ text: string }>('terminal.read', { terminal: addr, lines: 0 })).text ?? '') } catch { continue }
      if (!this.menus.has(addr)) return 'moved'
      if (JSON.stringify(menu ?? null) === before) continue
      this.menus.set(addr, menu)
      if (!menu) void this.readChoices(addr, 3)
      this.bump()
      return 'moved'
    }
    return 'same'
  }

  /** The blocked agent's choices as its screen shows them, when its layout is known (model/menu.ts). */
  menuFor(addr: string | undefined): Menu | undefined {
    return addr ? this.menus.get(addr) : undefined
  }

  /** Whether the blocked agent's screen was read (a menu or not), so the phone can say the keys are the way. */
  menuRead(addr: string | undefined): boolean {
    return !!addr && this.menuTries.get(addr) === 0
  }

  private menuTries = new Map<string, number>()

  /** Reads the screen for the menu; Claude Code may report blocked a moment before it draws it, so a screen
   *  without one is read again 700 ms later, `tries` times in all. */
  private async readChoices(addr: string, tries: number) {
    this.menuTries.set(addr, tries)
    let menu: Menu | undefined
    try {
      const r = await this.call<{ text: string }>('terminal.read', { terminal: addr, lines: 0 })
      menu = readMenu(this.terms.get(addr)?.status?.app, r.text ?? '')
    } catch {}
    if (!this.menus.has(addr)) return
    if (menu) { this.menus.set(addr, menu); this.menuTries.set(addr, 0); this.bump(); return }
    if (tries > 1) this.io.setTimeout(() => { if (this.menus.has(addr) && !this.menus.get(addr)) void this.readChoices(addr, tries - 1) }, 700)
    else { this.menuTries.set(addr, 0); this.bump() }
  }

  /** The phone's composer: the text, pasted into the pane and submitted with Enter (herdr-core's terminal.send, with
   *  `force` so it also reaches an agent that asked for text). Typed while the line is down, it waits as pending.
   *  No time limit: herdr-core (from 0.1.20) answers once a person sends or clears what they typed in that terminal, up
   *  to 60 s after their last key by default, set per computer, and says nothing of it while it waits. It ends with
   *  the answer or when the line goes; then herdr-core drops it, its sender gone. */
  async compose(addr: string, text: string, fromComposer = false) {
    // One at a time: herdr-core runs each send it is given, so a second while the first is held would arrive too.
    if (this.sending.get().some((x) => x.address === addr && !x.failed)) return
    if (this.conn.get() !== 'ready' || !this.hc) {
      const draft = { address: addr, text }
      this.pending.set([...this.pending.get(), draft])
      try { await this.saveContent(); if (fromComposer) this.settleComposerDraft(addr, text) }
      catch (e) { this.pending.set(this.pending.get().filter((x) => x !== draft)); throw e }
      return
    }
    const mark = (patch: Partial<Sending> | null) => this.sending.set(this.sending.get().flatMap((x) =>
      x.address !== addr ? [x] : patch ? [{ ...x, ...patch }] : []))
    this.sending.set([...this.sending.get().filter((x) => x.address !== addr), { address: addr, text }])
    const slow = this.io.slowSendMs ?? SLOW_SEND_MS
    let going = true
    const ask = () => {
      if (!going) return
      void this.call('server.status', {}, { timeoutMs: Math.min(PROBE_MS, slow) })
        .then(() => 'draft' as const, () => 'line' as const)
        .then((held) => { if (going) { mark({ held }); timer = setTimeout(ask, slow) } })
    }
    let timer = setTimeout(ask, slow)
    try {
      await this.keepSending()
      await this.call('terminal.send', { terminal: addr, text, force: true }, { timeoutMs: 0 })
      going = false
      // Every mounted composer follows the same draft, including a view reopened before this acknowledgement.
      if (fromComposer) this.settleComposerDraft(addr, text)
      mark(null)
      void this.keepSending().catch((e) => this.cacheError(e))
    } catch (e) {
      going = false
      mark({ failed: true })
      throw e
    } finally { going = false; clearTimeout(timer) }
  }

  /** The input box has taken back the text of a send that failed. */
  forget(addr: string) {
    this.sending.set(this.sending.get().filter((x) => x.address !== addr))
    void this.keepSending().catch((e) => this.cacheError(e))
  }

  /** What is sending, kept across launches: the input box gets back what the app closed on. */
  private keepSending() {
    if (this.io.content) return this.saveContent()
    this.io.save?.('sending', JSON.stringify(this.sending.get().map(({ address, text }) => ({ address, text }))))
    return Promise.resolve()
  }

  /** Sends what the composer attaches to the computer (link.ts); the screens that start the store set it. */
  files?: FileApi
  /** The chat view's calls (link.ts chatApi); none: no pane has a chat. */
  chat?: ChatApi
  /** Whether an agent's pane opens in its chat view: the view picked last, kept with the phone's settings. */
  chatFirst = { get: () => false, set: (_v: boolean) => {} }
  /** The agents whose chat setup the phone has asked about once by itself, kept with the phone's settings. */
  chatSetupAsked = { has: (_agent: string) => false, add: (_agent: string) => {} }
  /** Reads a picture a terminal shows (link.ts imageApi); set as `files` is. */
  images?: ImageApi
  /** The picture shown in its sheet (ui/picture-sheet.tsx) until closed: a path tapped in a terminal, read from the
   *  computer (`full`: on the whole screen, as a chat's file card opens it); or an image of a chat, already fetched
   *  (`url`, a data: URL), with the path it came from when the record says, on the whole screen. */
  readonly picture = new Signal<{ path: string; terminal: string; full?: boolean } | { url: string; path?: string } | null>(null)

  private flushing = false
  private async flushPending() {
    if (this.flushing || !this.pending.get().length || this.conn.get() !== 'ready') return
    this.flushing = true
    try {
      while (this.pending.get().length && this.conn.get() === 'ready') {
        // Off the queue first: when the line goes before the answer comes, the computer may have it, and sending it
        // again would run it twice.
        const first = this.pending.get()[0]
        if (this.sending.get().some((x) => x.address === first.address)) break
        this.pending.set(this.pending.get().slice(1))
        await this.compose(first.address, first.text)
          .catch(() => this.toast({ title: tr('sendUnsure', { text: first.text }), level: 'error' }))
      }
    } finally { this.flushing = false }
  }

  counts() {
    const list = this.shown().agents
    return { agents: list.length, needsYou: list.filter((a) => a.status === 'blocked').length }
  }

  /** The folders this computer's spaces and terminals use, most recently used first: the folder picker's Recent. */
  recentFolders(): string[] {
    const used: { folder: string; at: number }[] = []
    for (const t of this.terms.list()) {
      if (t.address.includes('/')) continue
      used.push({ folder: t.foreground?.cwd ?? t.cwd ?? '', at: Math.max(Number(t.status_ms) || 0, Number(t.created_ms) || 0) })
    }
    for (const sp of this.model.spaces) if (!sp.machine && sp.folder) used.push({ folder: sp.folder, at: 0 })
    return recentFolders(used)
  }

  /** Where new terminals of a space start: the shown pane's live folder when it's in that space, else the space's. */
  folderFor(spaceId: string): string {
    const p = this.model.space(spaceId)
    const tab = p && spaceActiveTab(p)
    const pane = tab && focusedPaneOf(tab)
    const a = pane ? this.model.addressOf(pane) : undefined
    const t = a ? this.terms.get(a) : undefined
    return t?.foreground?.cwd ?? t?.cwd ?? p?.folder ?? this.home
  }

  // ---- commands (herdr-app src/commands.rs) ------------------------------------------------------

  /** Starts a terminal labeled for `space`/`tab` and lets `place` put it in the layout, adopting nothing there meanwhile. */
  private async spawnInto(argv: string[] | undefined, cwd: string, space: string, tab: string, on: string | undefined, place: (addr: string) => void): Promise<string> {
    const key = `${space} ${tab}`
    this.placing.add(key)
    try {
      const addr = await this.spawn(argv, cwd, space, tab, on)
      place(addr)
      const pane = this.model.paneOf(addr)
      if (pane) this.unpersisted.set(addr, pane)
      return addr
    } finally {
      this.placing.delete(key)
    }
  }

  private async spawn(argv: string[] | undefined, cwd: string, space: string, tab: string, on: string | undefined): Promise<string> {
    await this.whenConnected()
    this.requireDoc(on)
    const r = await this.call<{ address: string }>('terminal.run', {
      argv: argv ?? [], ...(cwd ? { cwd } : {}), env: ENV, keep: true,
      labels: { 'herdr.space': local(space, on), 'herdr.tab': local(tab, on) }, ...(on ? { on } : {}),
      ...(this.display ? { display: this.display } : {}),
    })
    const addr = on && !r.address.includes('/') ? `${on}/${r.address}` : r.address
    this.born.set(addr, this.io.now())
    return addr
  }

  private agentCommand(argv: string[] | undefined, task: string | undefined, on: string | undefined) {
    return agentArgv(argv, task, on, this.shell) ?? argv
  }

  async newSpace(o: { name?: string; folder?: string; tab?: string; argv?: string[]; task?: string; machine?: string } = {}) {
    const on = o.machine || undefined
    const folder = o.folder ?? (on ? '' : this.home)
    const [space, tab, pane] = [this.model.freshId('sp', on), this.model.freshId('tb', on), this.model.freshId('p', on)]
    const addr = await this.spawnInto(this.agentCommand(o.argv, o.task, on), folder, space, tab, on,
      (a) => this.model.addSpace(space, (o.name ?? '').trim(), folder, newTab(tab, (o.tab ?? '').trim(), pane, a), on))
    this.changed()
    return { space, tab, terminal: addr, pane }
  }

  async newTab(o: { space?: string; name?: string; folder?: string; argv?: string[]; task?: string } = {}) {
    const space = o.space ?? this.model.activeSpace()?.id
    if (!space) return this.newSpace({ name: '', argv: o.argv, task: o.task })
    const p = this.model.space(space)
    if (!p) throw new HcError(tr('noSpace', { id: space }))
    const on = p.machine
    const [tab, pane] = [this.model.freshId('tb', on), this.model.freshId('p', on)]
    const addr = await this.spawnInto(this.agentCommand(o.argv, o.task, on), o.folder ?? this.folderFor(space), space, tab, on,
      (a) => this.model.addTab(space, newTab(tab, (o.name ?? '').trim(), pane, a)))
    this.model.active = space
    this.changed()
    return { space, tab, terminal: addr, pane }
  }

  async newModTab(mod: string, props: unknown, name = '') {
    const space = this.model.activeSpace()
    if (!space) throw new HcError(tr('noSpaceYet'))
    this.requireDoc(space.machine)
    const [tab, pane] = [this.model.freshId('tb', space.machine), this.model.freshId('p', space.machine)]
    this.model.addTab(space.id, withPane(tab, name, modBlock(pane, mod, props)))
    this.changed()
    return { tab, pane }
  }

  async splitPane(paneId: string | undefined, direction: 'right' | 'down', argv?: string[]) {
    const target = paneId ?? this.model.focusedPane()
    if (!target) throw new HcError(tr('noPaneToSplit'))
    const p = this.model.spaceOf(target)
    const c = this.model.tabOf(target)
    if (!p || !c) throw new HcError(tr('noPane', { id: target }))
    const targetAddr = this.model.addressOf(target)
    const t = targetAddr ? this.terms.get(targetAddr) : undefined
    const cwd = t?.foreground?.cwd ?? t?.cwd ?? p.folder
    const on = (targetAddr && machineOfAddress(targetAddr)) ?? p.machine
    const fresh = this.model.freshId('p', on)
    const addr = await this.spawnInto(argv, cwd, p.id, c.id, on, (a) => this.model.split(target, direction === 'right' ? 'row' : 'column' as Axis, fresh, a))
    this.changed()
    return { pane: fresh, terminal: addr }
  }

  showWhole(tab: string, on: boolean) {
    if (on) this.shownWhole.add(tab)
    else this.shownWhole.delete(tab)
    this.changed()
  }

  /** Closes a pane and ends its terminal; the last pane takes its tab (and the last tab its space). */
  closePane(paneId: string) {
    const c = this.model.tabOf(paneId)
    if (!c) return
    const n = find(c.root, paneId)
    if (n?.closable === false) return
    const s = this.model.spaceOf(paneId)!
    this.requireDoc(s.machine)
    if (panes(c.root).length === 1) return this.closeTab(c.id)
    const addr = this.model.addressOf(paneId)
    this.model.removePane(paneId)
    this.kill(addr ? [addr] : [])
    this.changed()
  }

  closeTab(id: string) {
    const s = this.model.spaceOf(id)
    if (!s) return
    this.requireDoc(s.machine)
    if (s.tabs.length === 1) return this.closeSpace(s.id)
    const [addrs] = this.model.removeTab(id)
    this.kill(addrs)
    this.changed()
  }

  closeSpace(id: string) {
    const s = this.model.space(id)
    if (!s) return
    this.requireDoc(s.machine)
    this.kill(this.model.removeSpace(id))
    this.changed()
  }

  /** Ends terminals and their sub-agents that no space keeps (herdr-app window.rs `kill`). */
  kill(addrs: string[]) {
    const doomed = [...addrs]
    for (let i = 0; i < doomed.length; i++) {
      for (const t of this.terms.list()) {
        const kept = !!t.labels?.['herdr.space']
        if (t.parent === doomed[i] && !kept && !doomed.includes(t.address)) doomed.push(t.address)
      }
    }
    for (const a of doomed) void this.call('terminal.kill', { terminal: a }).catch(() => {})
  }

  renameSpace(id: string, name: string) {
    const s = this.model.space(id)
    if (!s) return
    this.requireDoc(s.machine)
    s.name = name.trim()
    this.changed()
  }

  renameTab(id: string, name: string) {
    const c = this.model.tab(id)
    if (!c) return
    this.requireDoc(this.model.spaceOf(id)?.machine)
    c.name = name.trim()
    this.changed()
  }

  moveSpace(id: string, index: number) {
    if (this.model.moveSpace(id, index)) this.changed()
  }

  moveTab(id: string, index: number) {
    if (this.model.moveTab(id, index)) this.changed()
  }

  selectSpace(id: string) {
    if (!this.model.space(id)) return
    this.model.active = id
    this.changed()
  }

  selectTab(id: string) {
    if (this.model.selectTab(id)) this.changed()
  }

  /** The tab beside the space's selected one; none past either end. */
  stepTab(spaceId: string, dir: 'next' | 'prev') {
    const sp = this.model.space(spaceId)
    const at = sp ? sp.tabs.findIndex((c) => c.id === spaceActiveTab(sp)?.id) : -1
    const to = sp?.tabs[at + (dir === 'next' ? 1 : -1)]
    if (at >= 0 && to) this.selectTab(to.id)
  }

  focusPane(paneId: string) {
    if (this.model.focusPane(paneId)) this.changed()
  }

  focusTerminal(addr: string): boolean {
    const p = this.model.paneOf(addr)
    if (!p) return false
    this.focusPane(p)
    return true
  }

  zoom(paneId?: string) {
    const pane = paneId ?? this.model.focusedPane()
    const c = pane ? this.model.tabOf(pane) : undefined
    if (!c || !pane || panes(c.root).length < 2) return
    c.zoomed = c.zoomed === pane ? undefined : pane
    this.changed()
  }

  swapPane(paneId: string, direction: 'left' | 'right' | 'up' | 'down') {
    const target = this.neighbor(paneId, direction)
    if (target && this.model.movePane(paneId, target)) this.changed()
  }

  /** The nearest pane in a direction, by the tab's split tree. */
  neighbor(paneId: string, direction: 'left' | 'right' | 'up' | 'down'): string | undefined {
    const c = this.model.tabOf(paneId)
    if (!c) return undefined
    const rects = layoutRects(shownNode(c), 0, 0, 1, 1)
    const me = rects.get(paneId)
    if (!me) return undefined
    const cx = me.x + me.w / 2, cy = me.y + me.h / 2
    let best: string | undefined, bestD = Infinity
    for (const [id, r] of rects) {
      if (id === paneId) continue
      const ok = direction === 'left' ? r.x + r.w <= me.x + 1e-6 : direction === 'right' ? r.x >= me.x + me.w - 1e-6
        : direction === 'up' ? r.y + r.h <= me.y + 1e-6 : r.y >= me.y + me.h - 1e-6
      if (!ok) continue
      const d = Math.hypot(r.x + r.w / 2 - cx, r.y + r.h / 2 - cy)
      if (d < bestD) { bestD = d; best = id }
    }
    return best
  }

  settleTab(id: string) {
    if (this.model.settle(id, this.io.now())) this.changed()
  }

  unsettleTab(id: string) {
    if (this.model.unsettle(id)) this.changed()
  }

  /** A sub-agent (no pane) becomes a tab of its own in its parent's space; one that has a tab already is shown there
   *  (herdr-app window.rs `keep_terminal`). */
  async keepTerminal(addr: string) {
    if (this.focusTerminal(addr)) return
    const t = this.terms.get(addr)
    if (!t) return
    const parentPane = t.parent ? this.model.paneOf(t.parent) : undefined
    const space = (parentPane && this.model.spaceOf(parentPane)) || this.model.activeSpace()
    if (!space) throw new HcError(tr('noSpaceToKeep'))
    const tab = this.model.freshId('tb', space.machine)
    // Its new labels come back as an event before these answers, and the store places a labeled terminal that no pane
    // shows (reconcile): unguarded, that made a second tab with the same id (e2e/run.sh with herdr-core 0.1.21). As
    // spawnInto, nothing is adopted into this tab meanwhile.
    const key = `${space.id} ${tab}`
    this.placing.add(key)
    try {
      await this.call('terminal.label', { terminal: addr, labels: { 'herdr.space': local(space.id, space.machine), 'herdr.tab': local(tab, space.machine) } })
      await this.call('terminal.keep', { terminal: addr, keep: true })
      if (!this.model.paneOf(addr)) this.model.addTab(space.id, newTab(tab, '', this.model.freshId('p', space.machine), addr))
    } finally {
      this.placing.delete(key)
    }
    this.focusTerminal(addr)
    this.model.active = space.id
    this.changed()
  }

  /** The phone's terminal colours (`#rrggbb`), for programs it starts: herdr-core answers their colour queries with them. */
  display?: { fg: string; bg: string; cursor: string }

  /** Attachments to terminals the phone left, newest last. herdr-core sizes a terminal to its last used viewer and,
   *  when that one detaches, to the last used of those left: leaving would hand the width to an idle split on the
   *  computer, and what an agent prints meanwhile stays that narrow in its history (measured on the emulator). Kept, a
   *  left terminal stays the phone's width until someone uses another viewer. */
  private held = new Map<string, Stream>()

  /** The phone left this terminal: keep its attachment (its output unread) for the last HELD_MAX terminals. */
  hold(addr: string, s: Stream) {
    this.release(addr)
    this.held.set(addr, s)
    for (const [a, old] of this.held) {
      if (this.held.size <= HELD_MAX) break
      this.held.delete(a)
      old.detach()
    }
  }

  /** Let go of a left terminal's attachment: the phone attached to it again, or it ended. */
  release(addr: string) {
    const s = this.held.get(addr)
    if (!s) return
    this.held.delete(addr)
    s.detach()
  }

  async attach(addr: string, size: { cols: number; rows: number }, on: StreamHandlers, opts: { observe?: boolean; resumed?: boolean; display?: any } = {}): Promise<Stream> {
    if (!this.hc) throw new HcError(tr('disconnected'), 'disconnected')
    return this.hc.attach({ terminal: addr, cols: size.cols, rows: size.rows, history: 2000, ...opts }, { ...on, data: (b) => { on.data(b); if (drawsScreen(b)) this.drawn(addr) } })
  }

  /** When each attached terminal waiting on a choice last drew, and since when it has been drawing. */
  private drawing = new Map<string, { first: number; last: number }>()

  /** An agent waiting on a choice drew on its screen (its next question, or the cursor moved, whoever pressed the
   *  keys: a button here, its keyboard, someone at the computer): its menu is read again once the screen has been
   *  still for SETTLE_MS, or after SETTLE_MAX_MS of drawing. Only while it waits (blocked: `menus` has it), so an
   *  agent at work, drawing all the time, is never read for it. No bytes, no reads: herdr-core's events don't say a
   *  screen changed, and only an attached terminal's bytes do. */
  private drawn(addr: string) {
    if (!this.menus.has(addr)) return
    const now = this.io.now()
    const d = this.drawing.get(addr)
    if (d) { d.last = now; return }
    this.drawing.set(addr, { first: now, last: now })
    const check = () => {
      const d = this.drawing.get(addr)
      if (!d) return
      const t = this.io.now()
      if (t - d.last < SETTLE_MS && t - d.first < SETTLE_MAX_MS) { this.io.setTimeout(check, SETTLE_MS - (t - d.last)); return }
      this.drawing.delete(addr)
      void this.reread(addr)
    }
    this.io.setTimeout(check, SETTLE_MS)
  }

  /** The menu read again off the screen; set (and shown) only when it says something else. */
  private async reread(addr: string) {
    if (!this.menus.has(addr)) return
    let menu: Menu | undefined
    try { menu = readMenu(this.terms.get(addr)?.status?.app, (await this.call<{ text: string }>('terminal.read', { terminal: addr, lines: 0 })).text ?? '') } catch { return }
    if (!this.menus.has(addr) || JSON.stringify(menu ?? null) === JSON.stringify(this.menus.get(addr) ?? null)) return
    this.menus.set(addr, menu)
    if (!menu) void this.readChoices(addr, 3)
    this.bump()
  }

  /** A command of the companion's own program: each of its runs through the companion's /api/cli while they exit 0;
   *  from a companion older than that, its POSIX shell line through machine.exec. */
  async companion(c: Cli, timeout = 30): Promise<CliResult> {
    let r: CliResult | null = null
    for (const [i, args] of c.runs.entries()) {
      r = this.io.cli ? await this.io.cli(args) : null
      // The shell line is every run again: only before the first has run. A companion that stops answering
      // /api/cli after that (replaced by an older one meanwhile) fails the command instead.
      if (!r && !i) return this.exec(c.line, { timeout })
      if (!r) throw new Error(tr('cantReachComputer'))
      if (r.code !== 0) break
    }
    return r!
  }

  async exec(line: string, o: { on?: string; cwd?: string; timeout?: number } = {}) {
    const r = await this.call('machine.exec', { line, ...(o.on ? { on: o.on } : {}), ...(o.cwd ? { cwd: o.cwd } : {}), timeout: o.timeout ?? 30 })
    return { code: r.code as number | null, stdout: b64text(r.stdout), stderr: b64text(r.stderr) }
  }

  /** Which agents a computer can start, asked of the shell they start in (herdr-app programs.rs `installed`). A probe
   *  that fails says why, instead of reading as no agents installed. */
  async refreshInstalled(on: string | undefined) {
    const commands = startable().map((p) => p.run![0])
    const key = on ?? ''
    let why = ''
    // Asked again after the computer's shell couldn't be read either: read it first.
    if (!on && !this.home) await this.readEnv()
    try {
      let r: { code: number | null; stdout: string; stderr: string }
      if (!on && powershell(this.shell)) {
        const x = await this.call('machine.exec', { argv: installedPowershell(this.shell, commands), timeout: 30 })
        r = { code: x.code, stdout: b64text(x.stdout), stderr: b64text(x.stderr) }
      } else {
        const words = commands.map((c) => `'${c.replace(/'/g, '')}'`).join(' ')
        r = await this.exec(`${this.shell} -ic ${shQuote(`sh -c '${INSTALLED_PROBE.replace(/'/g, '')}' sh ${words}`)}`, { on, timeout: 15 })
      }
      const found = r.code === 0 ? parseInstalled(r.stdout, commands) : null
      if (found) this.installed.set(key, found)
      // All of what it said, on one line: cmd.exe says why over two ("'x' is not recognized as …,\r\noperable program …").
      else why = r.stderr.replace(/\s+/g, ' ').trim().slice(0, 300) || `exit ${r.code}`
    } catch (e: any) {
      why = e?.message || String(e)
    }
    if (why) this.installedError.set(key, why)
    else this.installedError.delete(key)
    this.bump()
  }

  private gitKey(t: Term) { return JSON.stringify([machineOfAddress(t.address) ?? null, t.foreground?.cwd ?? t.cwd]) }

  /** Branch, ahead/behind and repo top for each pane's folder (herdr's spaces mod), at most once a minute per folder. */
  private async refreshGit() {
    const now = this.io.now()
    const todo = new Map<string, { on?: string; cwd: string }>()
    for (const t of this.terms.list()) {
      if (t.state !== 'live' || !this.model.paneOf(t.address)) continue
      const cwd = t.foreground?.cwd ?? t.cwd
      const on = machineOfAddress(t.address)
      const key = this.gitKey(t)
      if (!cwd) continue
      if (now - (this.gitAt.get(key) ?? -Infinity) < 60_000) {
        const known = this.gitInfo.get(key)
        if (known && this.model.folderInfo.get(t.address) !== known) { this.model.folderInfo.set(t.address, known); this.bump() }
        continue
      }
      todo.set(key, { on, cwd })
    }
    for (const [key, e] of todo) {
      this.gitAt.set(key, now)
      try {
        const r = await this.exec('git --no-optional-locks status --porcelain=v2 --branch && echo @@herdr && git rev-parse --show-toplevel', { on: e.on, cwd: e.cwd, timeout: 10 })
        if (r.code !== 0) continue
        const [status, top] = r.stdout.split('@@herdr\n')
        let branch: string | undefined, ahead = 0, behind = 0
        for (const line of status.split('\n')) {
          if (line.startsWith('# branch.head ')) branch = line.slice(14)
          else if (line.startsWith('# branch.ab ')) {
            const [a, b] = line.slice(12).split(' ')
            ahead = Math.abs(parseInt(a, 10)) || 0
            behind = Math.abs(parseInt(b, 10)) || 0
          }
        }
        const info = { top: (top ?? '').trim() || e.cwd, branch, ahead, behind }
        this.gitInfo.set(key, info)
        // Every pane in the folder now, also one that opened while git ran.
        for (const t of this.terms.list()) if (this.model.paneOf(t.address) && this.gitKey(t) === key) this.model.folderInfo.set(t.address, info)
        this.bump()
      } catch {}
    }
  }

  private changed() {
    this.sync()
    this.bump()
  }
}

/** What a terminal reports that an alert's words are made of: its status and its title. */
const saidBy = (t: Term) => `${JSON.stringify(t.status ?? null)}\u0000${t.title ?? ''}`

/** Fractions of the tab each pane takes, from the split tree's weights. */
export function layoutRects(n: Node, x: number, y: number, w: number, h: number, out = new Map<string, { x: number; y: number; w: number; h: number }>()) {
  if (n.type === 'block') {
    out.set(n.id, { x, y, w, h })
    return out
  }
  const kids = (n.children ?? []).filter((c) => !c.hidden)
  if (n.type === 'stack') {
    const a = kids.find((c) => c.id === n.active) ?? kids[0]
    if (a) layoutRects(a, x, y, w, h, out)
    return out
  }
  const weights = kids.map((c) => (c.size && 'weight' in c.size ? c.size.weight : 1))
  const total = weights.reduce((s, v) => s + v, 0) || 1
  let at = 0
  kids.forEach((c, i) => {
    const f = weights[i] / total
    if (n.type === 'row') layoutRects(c, x + at * w, y, f * w, h, out)
    else layoutRects(c, x, y + at * h, w, f * h, out)
    at += f
  })
  return out
}

export function b64text(s: string | undefined): string {
  if (!s) return ''
  const bin = atob(s)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

export function shQuote(s: string) {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

export function explain(e: any): string {
  if (e instanceof HcError) return e.hint ? `${e.message} (${e.hint})` : e.message
  return String(e?.message ?? e)
}
