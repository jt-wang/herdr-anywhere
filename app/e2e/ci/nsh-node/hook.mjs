// The module loader hook register.mjs installs: `nsh` resolves to the stand-in below.
const STAND_IN = `
const noop = () => undefined
export const host = new Proxy({}, { get: () => noop })
export const locale = () => 'en-US'
export function signal(v) { const s = () => v; s.set = (x) => { v = typeof x === 'function' ? x(v) : x }; return s }
`
export async function resolve(spec, ctx, next) {
  if (spec === 'nsh') return { url: 'data:text/javascript,' + encodeURIComponent(STAND_IN), shortCircuit: true }
  return next(spec, ctx)
}
