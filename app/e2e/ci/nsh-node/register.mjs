// Runs app code that imports `nsh` in plain Node (node --import ./register.mjs): `nsh` is a stand-in with no host,
// English, and plain signals, enough for the Store with no screen.
import { register } from 'node:module'
register('./hook.mjs', import.meta.url)
