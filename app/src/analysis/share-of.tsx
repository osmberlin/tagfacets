import type { Selection } from '@/api/queries'
import { RichText } from '@/shared/rich-text'
import { wholeSentence } from './share-sentence'

/** Says once for a whole list of shares what 100 % is. */
export const ShareOf = ({ selection, total }: { selection: Selection; total: number }) => (
  <p className="text-sm text-pretty wrap-anywhere text-slate-600">
    <RichText text={wholeSentence(selection, total)} />
  </p>
)
