import { twJoin } from 'tailwind-merge'

type Props<T extends string> = {
  label: string
  options: readonly { value: T; label: React.ReactNode }[]
  selected: T | undefined
  onSelect: (value: T) => void
  small?: boolean
}

/** A row of joined buttons. One of them is on. */
export const Segmented = <T extends string>(props: Props<T>) => {
  const { label, options, selected, onSelect, small } = props
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex max-w-full overflow-x-auto rounded-md ring-1 ring-slate-300 ring-inset"
    >
      {options.map(({ value, label: text }) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === selected}
          onClick={() => onSelect(value)}
          className={twJoin(
            'cursor-pointer text-sm font-semibold whitespace-nowrap first:rounded-l-md last:rounded-r-md',
            'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600',
            small ? 'h-8 px-3' : 'h-9 px-2.5 sm:px-3.5',
            value === selected
              ? 'bg-blue-700 text-white focus-visible:outline-white'
              : 'text-slate-700 hover:bg-slate-100',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
