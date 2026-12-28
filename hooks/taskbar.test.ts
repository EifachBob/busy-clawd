import { expect, test } from 'claude-code/testing'

import Clawd from './clawd'
import { drawnBy, paint } from './pixels'
import { timeAt } from './spent'
import { hearMirror, painter } from './taskbar'
import { everyoneFrom } from './wardrobe'

const DOING = { act: 'idle', task: null, computer: 0, helpers: [], born: 0, room: 5, most: 5, everyone: everyoneFrom(undefined) }

test('out on the taskbar he is drawn by the module that draws him in the app, one line for each new picture', () => {
  const line = painter()(DOING as never, 1) ?? ''
  const [claims, walks, place, busy, ...parts] = line.trim().split(';')

  expect([claims, walks, place, busy]).toEqual(['0', '0', 'right', '0'])
  expect(parts.length > 0 && parts.every(part => part.split(',').length === 5)).toBe(true)
})

test('where the picture gets flipped, the time on his clock is drawn back to front, so that it reads right', () => {
  const draw = (): string[] => drawnBy(() => timeAt(0, 0, '14:37', '#000000')).map(([x, y, w, h]) => [x, y, w, h].join(',')).sort()
  const plain = draw()
  paint.isMirrored = true
  const flipped = drawnBy(() => timeAt(0, 0, '14:37', '#000000')).map(([x, y, w, h]) => [21 - x - w, y, w, h].join(',')).sort()
  paint.isMirrored = false

  expect(flipped).toEqual(plain)
})

test('what the app drew is what is out there, at the right end also where the app has room for fewer minis', () => {
  hearMirror({ mirror: [[1, 2, 3, 4, '#000000']], room: 3, focused: true })
  const paint = painter()

  expect(paint(DOING as never, 1)).toBe('2;0;right;0;77,2,3,4,#000000\n')
  // Nothing new, and it was only just said that this one is being looked at.
  expect(paint(DOING as never, 1)).toBe(undefined)
  hearMirror({ mirror: [[5, 2, 3, 4, '#000000']], room: 5, focused: false })
  expect(paint(DOING as never, 1)).toBe('0;0;right;0;5,2,3,4,#000000\n')
})

test('with the taskbar on, the drawing in the app hands each picture on, focused or not', () => {
  for (const isFocused of [true, false]) {
    const posted: { mirror: unknown[]; room: number; focused: boolean }[] = []
    let every: (() => void) | undefined
    let state: unknown
    const surface = {
      elements: { Box: 'Box', Text: 'Text' },
      every: (_ms: number, fn: () => void) => ((every = fn), () => undefined),
      onPointer: () => () => undefined,
      post: (said: (typeof posted)[number]) => void posted.push(said),
      setState: (next: unknown) => void (state = next),
      get state() {
        return state
      },
      isWindowFocused: isFocused,
      isMotionReduced: false,
    }
    Clawd({ ...DOING, tells: 'plain' } as never, surface as never)
    every?.()

    expect([posted.length, posted[0]?.room, posted[0]?.focused, (posted[0]?.mirror.length ?? 0) > 0]).toEqual([1, 5, isFocused, true])
  }
})
