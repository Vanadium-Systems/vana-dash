import { describe, expect, it } from 'vitest'
import { matchMembers, mentionedUserIds, openMention, splitMentions } from './mentions'

const ana = { id: 'a1', name: 'Ana Pop' }
const ion = { id: 'i1', name: 'Ion' }
const stefan = { id: 's1', name: 'Ștefan' }
const targets = [ana, ion, stefan]

describe('openMention', () => {
  it('opens at the start and after a space, with what follows the @', () => {
    expect(openMention('@')).toEqual({ start: 0, query: '' })
    expect(openMention('salut @An')).toEqual({ start: 6, query: 'An' })
  })

  it('does not open inside a word (an email) or once the word is closed', () => {
    expect(openMention('ion@example.com')).toBeNull()
    expect(openMention('@Ion ')).toBeNull()
  })
})

describe('matchMembers', () => {
  it('matches the start of any word of the name, without case or diacritics', () => {
    expect(matchMembers(targets, 'pop', 5)).toEqual([ana])
    expect(matchMembers(targets, 'ste', 5)).toEqual([stefan])
    expect(matchMembers(targets, '', 2)).toEqual([ana, ion])
  })
})

describe('mentionedUserIds', () => {
  it('lists each mentioned person once, in order of appearance', () => {
    expect(mentionedUserIds('@Ion și @Ana Pop, iar @Ion din nou', targets)).toEqual(['i1', 'a1'])
  })

  it('ignores a name that is only a prefix of a longer word, and plain text', () => {
    expect(mentionedUserIds('@Ionescu are ideea; Ion nu', targets)).toEqual([])
  })

  it('finds a name with diacritics and one followed by punctuation', () => {
    expect(mentionedUserIds('Mulțumesc @Ștefan!', targets)).toEqual(['s1'])
  })

  it('treats regex characters in a name as text', () => {
    expect(mentionedUserIds('hei @A.B (x)', [{ id: 'x', name: 'A.B (x)' }])).toEqual(['x'])
    expect(mentionedUserIds('hei @AxB', [{ id: 'x', name: 'A.B' }])).toEqual([])
  })
})

describe('splitMentions', () => {
  it('keeps the text around the mentions and the original characters', () => {
    expect(splitMentions('da @Ion, ok', targets)).toEqual([{ text: 'da ' }, { text: '@Ion', userId: 'i1' }, { text: ', ok' }])
  })

  it('prefers the longer name when two overlap', () => {
    const parts = splitMentions('@Ana Pop', [{ id: 'short', name: 'Ana' }, ana])
    expect(parts).toEqual([{ text: '@Ana Pop', userId: 'a1' }])
  })
})
