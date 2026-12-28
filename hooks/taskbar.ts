import { atom, read, update } from 'claude-code'
import type { ClientSurface, EngineInterface } from 'claude-code'

import type { Mirrored, TaskbarPlace } from '../types'
import Clawd from './clawd'
import { holds, keeper, oneOf } from './keeper'
import type { Access } from './keeper'
import { FRAME_MS } from './motion'
import { HELPER_WIDTH, MOST_HELPERS } from './scenes'
import type { Part } from './scenes'
import { paint as brush } from './pixels'

/**
 * He can also stand on top of the Windows taskbar, which is picked in his wardrobe. A mod can only draw inside Claude, so
 * out there he has a small window of his own, which `taskbar.ps1` shows. What is in it is drawn right here, by the very
 * module that draws him in the app, and sent over one picture at a time: he looks and moves the same in both places.
 */
export const TASKBAR = [
  ['off', 'Off'],
  ['on', 'On'],
] as const
export const WALKING = [
  ['off', 'Off'],
  ['on', 'On'],
] as const
export const PLACES = [
  ['left', 'Left'],
  ['middle', 'Middle'],
  ['right', 'Right'],
] as const
type Switch = 'off' | 'on'
/** Until it has been looked up here, there is nothing. */
export const taskbar = atom({ plugin: 'busy-clawd', key: 'taskbar' } as const, null as Switch | null)
export const walking = atom({ plugin: 'busy-clawd', key: 'walking' } as const, null as Switch | null)
export const taskbarPlace = atom({ plugin: 'busy-clawd', key: 'taskbarPlace' } as const, null as TaskbarPlace | null)

const keptOn = keeper<Switch>({ from: oneOf(TASKBAR) })
const keptWalk = keeper<Switch>({ from: oneOf(WALKING) })
const keptPlace = keeper<TaskbarPlace>({ from: kept => (kept === 'left' || kept === 'middle' ? kept : 'right') })
function heldOn($: EngineInterface): Access<Switch> {
  return holds<Switch>($, 'taskbar', () => read($, taskbar), latest => update($, taskbar, latest))
}
function heldWalk($: EngineInterface): Access<Switch> {
  return holds<Switch>($, 'walking', () => read($, walking), latest => update($, walking, latest))
}
function heldPlace($: EngineInterface): Access<TaskbarPlace> {
  return holds<TaskbarPlace>($, 'taskbarPlace', () => read($, taskbarPlace), latest => update($, taskbarPlace, latest))
}

type Props = Parameters<typeof Clawd>[0]
/** What he was last drawn with in the app, and how many times that has been told. */
let told: Props | undefined
let tellings = 0
/** Takes note of what he is drawn with in the app. It is called while the app draws, so it does nothing else. */
export function feed(props: Props): void {
  told = props
  tellings += 1
}

/** How long the last picture from the app counts, in milliseconds. After that he is drawn here. */
const MIRRORS_FOR = 3000
/** How often it is said again that this is the session being looked at. */
const WATCHED_EVERY = 500
let mirrored: (Mirrored & { at: number }) | undefined
/** Takes note of a picture as the app drew it, which is then the one to be seen out there. */
export function hearMirror(said: Mirrored): void {
  if (Array.isArray(said.mirror)) mirrored = { ...said, at: performance.now() }
}

/** Draws him as the app would, and gives a line for the window out there whenever there is something new to show. */
export function painter(): (props: Props, told: number, frames?: number) => string | undefined {
  let state: { parts: Part[] } | undefined
  let every: (() => void) | undefined
  let seen = -1
  let sent = ''
  let wasBusy = false
  let wasMirrored = false
  let watchedAt = Number.NEGATIVE_INFINITY
  const surface = {
    elements: { Box: 'Box', Text: 'Text' },
    every: (_ms: number, fn: () => void) => ((every = fn), () => undefined),
    onPointer: () => () => undefined,
    post: () => undefined,
    setState: (next: { parts: Part[] }) => void (state = next),
    get state() {
      return state
    },
    isWindowFocused: true,
    isMotionReduced: false,
  } as unknown as ClientSurface<any>

  return (props, now, frames = 1) => {
    const app = mirrored !== undefined && performance.now() - mirrored.at < MIRRORS_FOR ? mirrored : undefined
    const isWalking = keptWalk.known().now === 'on'
    const place = keptPlace.known().now
    // On his walks there is nobody beside him. Where he stays put, there is room for all his minis.
    // Out there he is always the size he is made in.
    const { size: _, ...dials } = props.dials ?? {}
    const own = { ...props, dials, room: isWalking ? 0 : MOST_HELPERS, arrives: undefined, style: undefined, rows: undefined, isPlain: undefined }
    let drawn: unknown
    // At the left edge `taskbar.ps1` flips the picture, so the time on his clock is drawn back to front.
    brush.isMirrored = !isWalking && place === 'left'
    try {
      if (app === undefined) {
        if (now !== seen || wasMirrored || every === undefined) drawn = Clawd(own, surface)
        seen = now
        // As many as have gone by, so that he is no slower out here than in the app.
        for (let i = 0; i < frames; i++) every?.()
      }
    } finally {
      brush.isMirrored = false
      wasMirrored = app !== undefined
    }
    // What was drawn last is what he was given, unless a frame has come since.
    // The app's picture has room for fewer minis in a narrow window. Out here he keeps his place, at its right end.
    const shift = app === undefined ? 0 : ((isWalking ? 0 : MOST_HELPERS) - app.room) * HELPER_WIDTH
    const parts = app === undefined ? (state?.parts ?? partsOf(drawn)) : app.mirror.map(([x, ...rest]): Part => [x + shift, ...rest])
    if (parts === undefined) return undefined
    const isBusy = props.act !== 'idle' || props.helpers.length > 0
    // The one who has just begun to work is the one to be seen, out of all the sessions.
    let claims = isBusy && !wasBusy ? 1 : 0
    // The one being looked at goes before all others, and says so for as long as it is.
    if (app?.focused === true && performance.now() - watchedAt >= WATCHED_EVERY) {
      claims = 2
      watchedAt = performance.now()
    }
    wasBusy = isBusy
    const line = `${isWalking ? 1 : 0};${place};${isBusy ? 1 : 0};${parts.map(part => part.join(',')).join(';')}`
    if (line === sent && claims === 0) return undefined
    sent = line

    return `${claims};${line}\n`
  }
}

/** The boxes of a drawing that has been made but not yet set as state, as the very first one is. */
function partsOf(drawn: unknown): Part[] | undefined {
  const { children } = (drawn ?? {}) as { children?: unknown }
  if (!Array.isArray(children)) return undefined
  const boxes = children.flat() as { props?: Record<string, unknown> }[]

  return boxes.flatMap(({ props }): Part[] =>
    props === undefined ? [] : [[Math.round(Number(props.left) * (16 / 3) * 2) / 2, Math.round(Number(props.top) * 12 * 2) / 2, Math.round(Number(props.width) * (16 / 3) * 2) / 2, Math.round(Number(props.height) * 12 * 2) / 2, String(props.backgroundColor)]],
  )
}

/** How many frames are made up for at once, if the last one took long. */
const MOST_FRAMES = 6

/** Which window of his this session has open, and which start of it that is. */
let token: Awaited<ReturnType<EngineInterface['process']['open']>>['token'] | undefined
let start = 0

async function letOut($: EngineInterface): Promise<void> {
  if (token !== undefined) return
  const mine = ++start
  const env = await $.process.hookEnv()
  const script = `${env.CLAUDE_PLUGIN_ROOT}/hooks/taskbar.ps1`
  const child = await $.process.open({
    argv: ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-WindowStyle', 'Hidden', '-File', script, '-Parent', env.CLAUDE_PID ?? '0'],
  })
  // Called back, or let out a second time, while it was starting.
  if (mine !== start || token !== undefined) return void $.process.close({ token: child.token }).catch(() => undefined)
  token = child.token
  const paint = painter()
  let drawnAt = performance.now()
  const next = async (): Promise<void> => {
    if (mine !== start) return
    try {
      const frames = Math.max(1, Math.min(MOST_FRAMES, Math.round((performance.now() - drawnAt) / FRAME_MS)))
      drawnAt = performance.now()
      const line = told === undefined ? undefined : paint(told, tellings, frames)
      if (line !== undefined) await $.process.send({ token: child.token, text: line })
    } catch (error) {
      // The window is gone, or he can't be drawn. The next message lets him out again.
      if (mine === start) token = undefined
      $.ui.log(`taskbar: ${String(error)}`, { to: 'debug' })
      return
    }
    $.clock.after(FRAME_MS, () => void next())
  }
  await next()
}

/** Calls him back, also from the windows that other sessions started. */
async function callBack($: EngineInterface): Promise<void> {
  const open = token
  token = undefined
  start += 1
  if (open !== undefined) await $.process.close({ token: open }).catch(() => undefined)
  await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', "try { [void][Threading.EventWaitHandle]::OpenExisting('Local\\BusyClawdTaskbarStop').Set() } catch {}"])
}

export async function keepTaskbar($: EngineInterface, which: Switch): Promise<void> {
  await keptOn.keep(heldOn($), which)
  void (which === 'on' ? letOut($) : callBack($)).catch(() => undefined)
}
export async function keepWalking($: EngineInterface, which: Switch): Promise<void> {
  await keptWalk.keep(heldWalk($), which)
}
export async function keepPlace($: EngineInterface, which: TaskbarPlace): Promise<void> {
  await keptPlace.keep(heldPlace($), which)
}

/** Whether he is out there, whether he walks there, and where he stays if not: for his wardrobe. */
export async function onTaskbarNow($: EngineInterface): Promise<Switch> {
  return keptOn.now(heldOn($))
}
export async function walkingNow($: EngineInterface): Promise<Switch> {
  return keptWalk.now(heldWalk($))
}
export async function placeNow($: EngineInterface): Promise<TaskbarPlace> {
  return keptPlace.now(heldPlace($))
}

export async function lookAtWalking($: EngineInterface): Promise<void> {
  await keptWalk.lookAgain(heldWalk($))
}
export async function lookAtPlace($: EngineInterface): Promise<void> {
  await keptPlace.lookAgain(heldPlace($))
}
/** Takes over what was last picked, in this session or another, and lets him out if he is to be out there. */
export async function lookAtTaskbar($: EngineInterface): Promise<void> {
  await keptOn.lookAgain(heldOn($))
  if (keptOn.known().now === 'on') void letOut($).catch(error => $.ui.log(`taskbar: ${String(error)}`, { to: 'debug' }))
}
