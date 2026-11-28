// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { InitialsEntry } from '../arcade/InitialsEntry.tsx'
import { getLastInitials, setLastInitials } from '../arcade/scores.ts'

describe('initials entry', () => {
  afterEach(() => cleanup())

  it('starts from the last initials so a returning player confirms with one tap', () => {
    let submitted = ''
    render(<InitialsEntry score={100} touch initial="AB" onSubmit={(value) => { submitted = value }} />)
    fireEvent.click(screen.getByText('CONFIRM'))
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
})
