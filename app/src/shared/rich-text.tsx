// Messages are plain text. Two characters that no tag contains mark the parts to stress.
const OPEN = '\uE000'
const CLOSE = '\uE001'

export const bold = (text: string) => `${OPEN}${text}${CLOSE}`

/** The text without marks, for labels and titles. */
export const plain = (text: string) => text.replaceAll(OPEN, '').replaceAll(CLOSE, '')

export const RichText = ({ text }: { text: string }) =>
  text.split(OPEN).map((part, at) => {
    const [stressed = '', rest] = part.split(CLOSE)
    return at === 0 || rest === undefined ? (
      part
    ) : (
      <span key={at}>
        <strong className="font-semibold">{stressed}</strong>
        {rest}
      </span>
    )
  })
