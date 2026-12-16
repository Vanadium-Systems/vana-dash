import { describe, expect, it } from 'vitest'
import { baseMime, nextRate, pickRecorderMime, resolveGesture, voiceFileName } from './gesture'

describe('resolveGesture', () => {
  it('does nothing for small movement', () => {
    expect(resolveGesture(-80, 0)).toBeNull()
    expect(resolveGesture(0, -80)).toBeNull()
    expect(resolveGesture(10, 10)).toBeNull()
  })
  it('cancels past 80px to the left', () => {
    expect(resolveGesture(-81, 0)).toBe('cancel')
    expect(resolveGesture(-120, -30)).toBe('cancel')
  })
  it('locks past 80px up', () => {
    expect(resolveGesture(0, -81)).toBe('lock')
    expect(resolveGesture(-20, -100)).toBe('lock')
  })
  it('lets the dominant axis win on a diagonal', () => {
    expect(resolveGesture(-90, -200)).toBe('lock')
    expect(resolveGesture(-200, -90)).toBe('cancel')
  })
})

describe('nextRate', () => {
  it('cycles 1x, 1.5x, 2x and back', () => {
    expect(nextRate(1)).toBe(1.5)
    expect(nextRate(1.5)).toBe(2)
    expect(nextRate(2)).toBe(1)
  })
  it('restarts at 1 for an unknown rate', () => {
    expect(nextRate(0.75)).toBe(1)
  })
})

describe('recorder mime', () => {
  it('takes the first supported candidate', () => {
    expect(pickRecorderMime(() => true)).toBe('audio/webm;codecs=opus')
    expect(pickRecorderMime((m) => m === 'audio/mp4')).toBe('audio/mp4')
    expect(pickRecorderMime(() => false)).toBeNull()
  })
  it('drops codec parameters and names the file by type', () => {
    expect(baseMime('audio/webm;codecs=opus')).toBe('audio/webm')
    expect(voiceFileName('audio/mp4', new Date('2026-12-17T10:20:30Z'))).toBe('voice-20261217T102030.m4a')
  })
})
