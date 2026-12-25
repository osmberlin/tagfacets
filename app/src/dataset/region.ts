import type { Dataset } from '@/api/schemas'
import { getLocale } from '@/paraglide/runtime'
import { formatDay } from '@/shared/format'

/** Country codes of the names that Geofabrik uses for its extracts. */
const countries: Record<string, string> = {
  austria: 'AT',
  belgium: 'BE',
  'czech-republic': 'CZ',
  denmark: 'DK',
  france: 'FR',
  germany: 'DE',
  italy: 'IT',
  luxembourg: 'LU',
  netherlands: 'NL',
  poland: 'PL',
  spain: 'ES',
  switzerland: 'CH',
}

/** `germany` → `Deutschland`, `ile-de-france` → `Ile De France`. */
export const regionLabel = (region: string) => {
  const code = countries[region]
  const name = code && new Intl.DisplayNames(getLocale(), { type: 'region' }).of(code)
  return (
    name ||
    region.replaceAll(
      /(^|-)(\p{L})/gu,
      (_, dash, letter) => `${dash && ' '}${letter.toUpperCase()}`,
    )
  )
}

/** All states of a region, oldest first. States without a time cannot be put in order. */
export const statesOf = (datasets: Dataset[], region: string) =>
  datasets
    .flatMap((d) =>
      d.region === region && d.timestamp !== null ? { ...d, timestamp: d.timestamp } : [],
    )
    .toSorted((a, b) => a.timestamp - b.timestamp)

/** Datasets to start a comparison with: the current one, then the others. */
export const firstAreas = (datasets: Dataset[], dataset: Dataset) =>
  [dataset, ...datasets.filter((other) => other !== dataset)].slice(0, 4).map(({ id }) => id)

/** The name of the region, with the date if the dataset is not the latest one of it. */
export const datasetLabel = (datasets: Dataset[], dataset: Dataset) => {
  const name = regionLabel(dataset.region)
  const latest = statesOf(datasets, dataset.region).at(-1)
  return dataset.timestamp === null || !latest || latest.id === dataset.id
    ? name
    : `${name} (${formatDay(dataset.timestamp)})`
}
