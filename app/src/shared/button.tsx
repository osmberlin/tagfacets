import { twMerge } from 'tailwind-merge'

const looks = {
  solid: 'bg-blue-700 px-3 py-1.5 text-white shadow-sm hover:bg-blue-800',
  outline: 'bg-white px-3 py-1.5 text-zinc-800 shadow-xs ring-1 ring-zinc-300 hover:bg-zinc-50',
  quiet: 'px-2 py-1 text-blue-700 hover:bg-blue-50',
}

type Props = React.ComponentPropsWithoutRef<'button'> & { look?: keyof typeof looks }

export const buttonClasses = (look: keyof typeof looks) =>
  twMerge(
    'inline-flex cursor-pointer items-center gap-1.5 rounded-md text-sm font-medium',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700',
    'disabled:cursor-default disabled:opacity-50',
    looks[look],
  )

export const Button = ({ look = 'outline', className, ...props }: Props) => (
  <button type="button" {...props} className={twMerge(buttonClasses(look), className)} />
)
