import { twJoin } from 'tailwind-merge'

/** `muted` stands for objects without a value, `strong` for what is selected or highest. */
export type Tone = 'normal' | 'strong' | 'light' | 'muted'

const tones: Record<Tone, string> = {
  normal: 'bg-blue-400',
  strong: 'bg-blue-600',
  light: 'bg-blue-300',
  muted: 'bg-slate-400',
}

type Props = { count: number; total: number; tone?: Tone; className?: string }

/** A share as a bar. Decoration: the number always stands next to it. */
export const Bar = ({ count, total, tone = 'normal', className = 'h-1.5' }: Props) => (
  <span aria-hidden className={twJoin('block bg-slate-100', className)}>
    <span
      className={twJoin('block h-full', tones[tone], count > 0 && 'min-w-0.5')}
      style={{ width: `${total === 0 ? 0 : (100 * count) / total}%` }}
    />
  </span>
)
