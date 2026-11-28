// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { InitialsEntry } from '../arcade/InitialsEntry.tsx'
import { asksForInitials, getLastInitials, qualifies, setLastInitials, submitScore } from '../arcade/scores.ts'

describe('initials entry', () => {
  afterEach(() => cleanup())

  it('starts from the last initials so a returning player confirms with one tap', () => {
    let submitted = ''
    render(<InitialsEntry score={100} touch initial="AB" onSubmit={(value) => { submitted = value }} />)
    fireEvent.click(screen.getByText('CONFIRM'))
    expect(submitted).toBe('AB')
  })

  it('ignores presses until armed, so taps at the moment of death cannot confirm', () => {
    let submitted = ''
    const onSubmit = (value: string) => { submitted = value }
    const { rerender } = render(<InitialsEntry score={100} initial="AB" armed={false} onSubmit={onSubmit} />)
    for (let i = 0; i < 4; i++) fireEvent.keyDown(window, { code: 'Space' })
    expect(submitted).toBe('')

    rerender(<InitialsEntry score={100} initial="AB" armed onSubmit={onSubmit} />)
    for (let i = 0; i < 3; i++) fireEvent.keyDown(window, { code: 'Space' })
    expect(submitted).toBe('AB')
  })

  it('remembers only well-formed initials', () => {
    const data = new Map<string, string>()
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value) },
    } as Storage
    setLastInitials(storage, 'RJ')
    expect(getLastInitials(storage)).toBe('RJ')
    storage.setItem('arcade.initials.v1', '<script>')
    expect(getLastInitials(storage)).toBe('')
  })

  it('asks for initials only for a podium finish once the player is known', () => {
    const data = new Map<string, string>()
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value) },
    } as Storage
    expect(asksForInitials(storage, 'g', 'm', 50)).toBe(true)

    setLastInitials(storage, 'RJ')
    for (const score of [300, 200, 100]) {
      submitScore(storage, 'g', 'm', { initials: 'RJ', score, date: '' })
    }
    expect(asksForInitials(storage, 'g', 'm', 150)).toBe(true)
    expect(asksForInitials(storage, 'g', 'm', 90)).toBe(false)
    expect(qualifies(storage, 'g', 'm', 90)).toBe(true)
  })
})
