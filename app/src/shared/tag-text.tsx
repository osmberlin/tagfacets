import { valueLabel } from '@/filter/describe-filter'

type Props = { name: string; value?: string | undefined }

/** A key or a tag. In a tag the value stands out, because that is what differs in a list. */
export const TagText = ({ name, value }: Props) => (
  <span className="font-mono wrap-anywhere">
    {name}
    {value !== undefined && (
      <>
        <span className="opacity-55">=</span>
        <strong className="font-bold">{valueLabel(value)}</strong>
      </>
    )}
  </span>
)
