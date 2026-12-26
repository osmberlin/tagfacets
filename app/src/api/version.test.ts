import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, test, vi } from 'vitest'
import { countQuery } from './queries'
import { noteVersion } from './version'

test('a new version of the data outdates earlier answers, but not those of Taginfo', () => {
  vi.useFakeTimers()
  const client = new QueryClient()
  client.setQueryData(['count', {}], 1)
  client.setQueryData(['taginfo-chronology', 'highway', null], 1)
  const outdated = () => {
    vi.runAllTimers()
    return client
      .getQueryCache()
      .getAll()
      .filter((query) => query.state.isInvalidated)
      .map((query) => query.queryKey[0])
  }

  noteVersion(client, 'monday')
  noteVersion(client, 'monday')
  noteVersion(client, null)
  expect(outdated()).toEqual([])

  noteVersion(client, 'tuesday')
  expect(outdated()).toEqual(['count'])
  vi.useRealTimers()
})

test('an answer from before the update that arrives late is asked for again', async () => {
  const bodies: Record<string, () => void> = {}
  let data = 'monday'
  vi.stubGlobal('fetch', (url: string) => {
    const version = data
    const dataset = new URL(url, 'http://test').searchParams.get('dataset') ?? ''
    const total = version === 'monday' ? 1 : 2
    const body = { total, by_type: { node: total, way: 0, relation: 0 } }
    const isSlow = dataset === 'slow' && version === 'monday'
    const arrived = isSlow ? new Promise<void>((resolve) => (bodies.slow = resolve)) : undefined
    return Promise.resolve({
      ok: true,
      headers: new Headers({ ETag: version }),
      json: async () => (await arrived, body),
    })
  })
  const client = new QueryClient()
  const watch = (dataset: string) =>
    new QueryObserver(client, countQuery({ dataset, filters: [], types: [] })).subscribe(() => {})
  const total = (dataset: string) =>
    client.getQueryData(countQuery({ dataset, filters: [], types: [] }).queryKey)?.total

  watch('slow')
  watch('first')
  await vi.waitFor(() => expect(total('first')).toBe(1))
  data = 'tuesday'
  watch('second')
  await vi.waitFor(() => expect([total('first'), total('second')]).toEqual([2, 2]))
  expect(total('slow')).toBe(undefined)
  bodies.slow?.()
  await vi.waitFor(() => expect(total('slow')).toBe(2))
  vi.unstubAllGlobals()
})
