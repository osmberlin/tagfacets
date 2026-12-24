import { expect, test } from 'vitest'
import { wikiPage, wikiUrl } from './wiki-page'

const page = (title: string, description = '') => ({ title, description })

test('prefers a page with a description', () => {
  const entry = { status: null, projects: 0, en: page('Key:x'), de: page('DE:Key:x', 'Etwas') }
  expect(wikiPage(entry)?.title).toBe('Key:x')
  expect(wikiPage({ ...entry, en: null })?.title).toBe('DE:Key:x')
  expect(wikiPage({ ...entry, en: null, de: null })).toBeNull()
})

test('links to the page', () => {
  expect(wikiUrl('Tag:name=a b?')).toBe('https://wiki.openstreetmap.org/wiki/Tag:name%3Da_b%3F')
})
