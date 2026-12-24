import { twJoin } from 'tailwind-merge'

type Props<T extends string> = {
  label: string
  options: readonly { value: T; label: string }[]
  selected: readonly T[]
  onToggle: (value: T) => void
}

/** A row of joined toggle buttons. Whether one or several can be on is up to `onToggle`. */
export const Segmented = <T extends string>({ label, options, selected, onToggle }: Props<T>) => (
  <div role="group" aria-label={label} className="inline-flex rounded-md shadow-xs">
    {options.map(({ value, label: text }) => (
      <button
        key={value}
        type="button"
        aria-pressed={selected.includes(value)}
        onClick={() => onToggle(value)}
        className={twJoin(
          '-ml-px cursor-pointer px-3 py-1.5 text-sm font-medium ring-1 ring-inset first:ml-0 first:rounded-l-md last:rounded-r-md',
          'focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-blue-700',
          selected.includes(value)
            ? 'relative bg-blue-50 text-blue-800 ring-blue-700'
            : 'bg-white text-zinc-700 ring-zinc-300 hover:bg-zinc-50',
        )}
      >
        {text}
      </button>
    ))}
  </div>
)
