import { InformationCircleIcon } from '@heroicons/react/20/solid'
import { useState } from 'react'
import * as m from '@/paraglide/messages'
import { Button } from '@/shared/button'

const storageKey = (id: string) => `tagfacets-intro-read:${id}`

// Private windows can refuse storage. The text then simply opens again next time.
const wasRead = (id: string) => {
  try {
    return localStorage.getItem(storageKey(id)) !== null
  } catch {
    return false
  }
}
const markRead = (id: string) => {
  try {
    localStorage.setItem(storageKey(id), new Date().toISOString())
  } catch {
    // See above.
  }
}

/** Whether the text about a view is open. It opens by itself until someone has read it. */
export const useIntro = (id: string) => {
  const [open, setOpen] = useState(() => !wasRead(id))
  const toggle = () => {
    if (open) markRead(id)
    setOpen(!open)
  }
  return { open, toggle }
}

type Props = { title: string; text: string; close: () => void }

export const Intro = ({ title, text, close }: Props) => (
  <section
    aria-label={m.intro_label()}
    className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-lg bg-blue-50 p-4 sm:flex-nowrap"
  >
    <InformationCircleIcon className="mt-0.5 size-5 shrink-0 text-blue-700" />
    <div className="max-w-5xl flex-1 basis-64">
      <h2 className="font-semibold">{title}</h2>
      <p className="text-pretty text-slate-700">{text}</p>
    </div>
    <Button onClick={close} className="ml-auto">
      {m.intro_close()}
    </Button>
  </section>
)
