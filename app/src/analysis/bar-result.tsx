import * as m from '@/paraglide/messages'
import { Button } from '@/shared/button'
import { formatCount } from '@/shared/format'
import { BarTable } from './bar-table'
import { Stale } from './panel'

type Props = React.ComponentProps<typeof BarTable> & {
  /** What the list shows, in words. */
  sentence: string
  /** The numbers still belong to the previous question. */
  stale: boolean
  /** Entries in the list and entries there are. */
  listed: number
  distinct: number
  /** Makes the list longer. `undefined` if it cannot grow. */
  more: (() => void) | undefined
}

/** A sentence, a bar table and the way to see more of it. */
export const BarResult = ({ sentence, stale, listed, distinct, more, ...table }: Props) => (
  <Stale when={stale}>
    <p className="mb-3 text-sm text-zinc-700">{sentence}</p>
    <BarTable {...table} />
    {distinct > listed &&
      (more ? (
        <Button look="quiet" className="mt-2" onClick={more}>
          {m.show_more()}
        </Button>
      ) : (
        <p className="mt-2 text-sm text-zinc-600">{m.list_ends({ count: formatCount(listed) })}</p>
      ))}
  </Stale>
)
