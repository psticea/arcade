// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TouchControls } from '../arcade/TouchControls.tsx'

function pointer(type: string, pointerId: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'pointerId', { value: pointerId })
  return event
}

describe('TouchControls multi-touch', () => {
  let log: string[]
  const record = (event: KeyboardEvent) => log.push(`${event.type}:${event.code}`)

  beforeEach(() => {
    log = []
    window.addEventListener('keydown', record)
    window.addEventListener('keyup', record)
  })

  afterEach(() => {
    cleanup()
    window.removeEventListener('keydown', record)
    window.removeEventListener('keyup', record)
  })

  it('lifting one thumb releases only that thumb\'s key', () => {
    render(
      <TouchControls keys={['left', 'right', 'up']} actionLabel="THRUST" layout="split" onPause={() => {}} />,
    )
    const thrust = screen.getByText('THRUST')
    const left = screen.getByText('◀')

    fireEvent(thrust, pointer('pointerdown', 1))
    fireEvent(left, pointer('pointerdown', 2))
    fireEvent(left, pointer('pointerup', 2))

    expect(log).toEqual(['keydown:ArrowUp', 'keydown:ArrowLeft', 'keyup:ArrowLeft'])

    fireEvent(thrust, pointer('pointerup', 1))
    expect(log.at(-1)).toBe('keyup:ArrowUp')
  })

  it('marks a button as held while a finger is on it, even with two thumbs down', () => {
    render(
      <TouchControls keys={['left', 'right', 'up']} actionLabel="THRUST" layout="split" onPause={() => {}} />,
    )
    const thrust = screen.getByText('THRUST')
    const left = screen.getByText('◀')

    fireEvent(thrust, pointer('pointerdown', 1))
    fireEvent(left, pointer('pointerdown', 2))
    expect(thrust.dataset.held).toBe('true')
    expect(left.dataset.held).toBe('true')

    fireEvent(left, pointer('pointerup', 2))
    expect(left.dataset.held).toBeUndefined()
    expect(thrust.dataset.held).toBe('true')

    fireEvent(window, pointer('pointerup', 1))
    expect(thrust.dataset.held).toBeUndefined()
  })

  it('a second finger on a held key is a fresh press, and the key stays down until both lift', () => {
    render(<TouchControls keys={['space']} actionLabel="FLIP" tapAnywhere onPause={() => {}} />)
    const surface = screen.getByText('TAP ANYWHERE TO FLIP')

    fireEvent(surface, pointer('pointerdown', 1))
    fireEvent(surface, pointer('pointerdown', 2))
    expect(log).toEqual(['keydown:Space', 'keyup:Space', 'keydown:Space'])

    fireEvent(surface, pointer('pointerup', 1))
    expect(log).toHaveLength(3)

    fireEvent(surface, pointer('pointerup', 2))
    expect(log.at(-1)).toBe('keyup:Space')
  })

  it('the swipe layout shows only the action button, with no d-pad', () => {
    render(
      <TouchControls keys={['left', 'right', 'up', 'down', 'space']} actionLabel="BANK" layout="swipe" onPause={() => {}} />,
    )
    expect(screen.getByText('BANK')).toBeTruthy()
    expect(screen.queryByText('◀')).toBeNull()
    expect(screen.queryByText('▲')).toBeNull()
  })
})
