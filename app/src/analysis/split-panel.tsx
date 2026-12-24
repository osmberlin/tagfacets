import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react'
import { ChevronDownIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { useState } from 'react'
import type { Selection } from '@/api/queries'
import * as m from '@/paraglide/messages'
import { Button, buttonClasses } from '@/shared/button'
import { KeyDocs } from '@/wiki/key-docs'
import { Breakdown } from './breakdown'
import { CrossTable } from './cross-table'
import { ItemBreakdown } from './item-breakdown'
import { KeyList } from './key-list'
import { Panel } from './panel'
import { useAnalysis } from './use-analysis'

const STEP = 20

/** Split the selected objects by one key, by the items in its values, or by two keys. */
export const SplitPanel = () => {
  const { selection, search, update } = useAnalysis()
  const { by, cross, items } = search

  const controls = (
    <>
      <KeyButton
        label={by === undefined ? m.split_choose() : by}
        selection={selection}
        onSelect={(key) => update({ by: key, items: undefined })}
      />
      {by !== undefined && !items && (
        <span className="flex items-center">
          <KeyButton
            label={cross === undefined ? m.cross_choose() : `× ${cross}`}
            selection={selection}
            onSelect={(key) => update({ cross: key })}
          />
          {cross !== undefined && (
            <Button
              look="quiet"
              aria-label={m.cross_remove()}
              title={m.cross_remove()}
              onClick={() => update({ cross: undefined, cells: undefined })}
            >
              <XMarkIcon className="size-4" />
            </Button>
          )}
        </span>
      )}
      {by !== undefined && cross === undefined && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-700">
          <input
            type="checkbox"
            className="form-checkbox rounded-sm border-zinc-400 text-blue-700 focus:ring-blue-700"
            checked={items === true}
            onChange={(event) => update({ items: event.target.checked || undefined })}
          />
          {m.split_items()}
        </label>
      )}
    </>
  )

  return (
    <Panel title={m.split_title()} controls={controls}>
      {by !== undefined && <KeyDocs name={by} />}
      {cross !== undefined && <KeyDocs name={cross} />}
      <SplitContent key={`${by} ${cross} ${items}`} />
    </Panel>
  )
}

const SplitContent = () => {
  const { selection, search } = useAnalysis()
  const [limit, setLimit] = useState(STEP)
  const { by, cross, items } = search
  const more = () => setLimit(limit * 2)

  if (by === undefined) return <p className="text-sm text-zinc-600">{m.split_empty()}</p>
  if (cross !== undefined) return <CrossTable selection={selection} rowKey={by} columnKey={cross} />
  if (items) return <ItemBreakdown selection={selection} by={by} limit={limit} onMore={more} />
  return <Breakdown selection={selection} by={by} limit={limit} onMore={more} />
}

type KeyButtonProps = { label: string; selection: Selection; onSelect: (key: string) => void }

const KeyButton = ({ label, selection, onSelect }: KeyButtonProps) => (
  <Popover>
    <PopoverButton className={buttonClasses('outline')}>
      <span className="max-w-48 truncate">{label}</span>
      <ChevronDownIcon className="size-4" />
    </PopoverButton>
    <PopoverPanel
      anchor="bottom end"
      className="z-20 w-80 max-w-[calc(100vw-2rem)] rounded-xl bg-white p-4 shadow-lg ring-1 ring-zinc-200 [--anchor-gap:--spacing(2)] [--anchor-padding:--spacing(4)]"
    >
      {({ close }) => (
        <KeyList
          selection={selection}
          onSelect={(key) => {
            onSelect(key)
            close()
          }}
        />
      )}
    </PopoverPanel>
  </Popover>
)
