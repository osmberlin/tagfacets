import { twMerge } from 'tailwind-merge'

const looks = {
  solid: 'h-9 bg-blue-700 px-3 text-white hover:bg-blue-800',
  outline: 'h-9 bg-white px-3 text-slate-900 shadow-xs ring-1 ring-slate-300 hover:bg-slate-50',
  quiet: 'h-9 px-2 text-slate-600 hover:bg-slate-100',
}

type Props = React.ComponentPropsWithoutRef<'button'> & { look?: keyof typeof looks }

export const buttonClasses = (look: keyof typeof looks) =>
  twMerge(
    'inline-flex cursor-pointer items-center gap-1.5 rounded-md text-sm font-semibold whitespace-nowrap ring-inset',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600',
    'disabled:cursor-default disabled:opacity-50',
    looks[look],
  )

export const Button = ({ look = 'outline', className, ...props }: Props) => (
  <button type="button" {...props} className={twMerge(buttonClasses(look), className)} />
)
