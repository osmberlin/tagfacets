import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom'
import { useEffect, useEffectEvent, useId, useState } from 'react'
import { createPortal } from 'react-dom'

/** Focus can be in one table while the pointer is over another. Only the latest hint stays open. */
let closeOpenHint: (() => void) | undefined

/**
 * One hint for many targets, such as the cells of a table. It opens on hover, focus and tap;
 * `target` says for which one. The text belongs to the caller, so it follows the data.
 */
export const useHint = <T,>() => {
  const [active, setActive] = useState<{ target: T; anchor: Element }>()
  const id = useId()
  const close = () => setActive(undefined)
  const open = (target: T, anchor: Element) => {
    closeOpenHint?.()
    closeOpenHint = close
    setActive({ target, anchor })
  }
  const closeAt = (anchor: Element) =>
    setActive((now) => (now?.anchor === anchor ? undefined : now))

  return {
    id,
    target: active?.target,
    anchor: active?.anchor,
    close,
    /** Event handlers for the element that explains `target`. */
    on: (target: T) => ({
      onPointerEnter: (event: React.PointerEvent) => open(target, event.currentTarget),
      onPointerLeave: (event: React.PointerEvent) => {
        // A finger "leaves" when it lifts. The hint then stays until the next tap.
        if (event.pointerType !== 'touch') closeAt(event.currentTarget)
      },
      onFocus: (event: React.FocusEvent) => open(target, event.currentTarget),
      onBlur: (event: React.FocusEvent) => closeAt(event.currentTarget),
    }),
  }
}

type Props = {
  id: string
  anchor: Element | undefined
  close: () => void
  children: React.ReactNode
}

export const Hint = ({ anchor, ...props }: Props) =>
  anchor && createPortal(<OpenHint anchor={anchor} {...props} />, document.body)

const OpenHint = ({ id, anchor, close, children }: Props & { anchor: Element }) => {
  const {
    refs: { setFloating },
    floatingStyles,
  } = useFloating({
    elements: { reference: anchor },
    placement: 'top-end',
    strategy: 'fixed',
    middleware: [offset(6), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  })
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape') close()
  })
  const onPointerDown = useEffectEvent((event: PointerEvent) => {
    if (event.target instanceof Node && !anchor.contains(event.target)) close()
  })
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [])

  return (
    <div
      ref={setFloating}
      id={id}
      role="tooltip"
      style={floatingStyles}
      className="pointer-events-none z-30 w-max max-w-[min(22rem,calc(100vw-1rem))] space-y-1 rounded-md bg-slate-900 px-3 py-2 text-sm wrap-anywhere text-white shadow-lg"
    >
      {children}
    </div>
  )
}
