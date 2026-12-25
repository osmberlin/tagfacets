import { useState } from 'react'

const arrows: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

const onKeyDown = (event: React.KeyboardEvent<HTMLTableElement>) => {
  const step = arrows[event.key]
  if (!step || !(event.target instanceof HTMLTableCellElement)) return
  event.preventDefault()
  const row = event.target.closest('tr')
  if (!row) return
  // Headings between two parts of a table have no number. The way goes on behind them.
  const { rows } = event.currentTarget
  const column = event.target.cellIndex + step.x
  let at = row.rowIndex + step.y
  const isHeading = () => {
    const next = rows[at]
    return next !== undefined && next.cells[column]?.tagName !== 'TD'
  }
  while (step.y !== 0 && isHeading()) at += step.y
  const next = rows[at]?.cells[column]
  if (next?.tagName === 'TD') next.focus()
}

/**
 * The cell of a table that a sentence above it explains: the one under the pointer, otherwise the one
 * chosen last, as long as it `exists`. One cell takes part in the tab order, the arrow keys move on from there.
 */
export const useCellFocus = (start: string, exists: (id: string) => boolean) => {
  const [chosen, setChosen] = useState<string>()
  const [hovered, setHovered] = useState<string>()
  const picked = chosen !== undefined && exists(chosen) ? chosen : start
  return {
    active: hovered !== undefined && exists(hovered) ? hovered : picked,
    table: { role: 'grid', onKeyDown },
    cell: (id: string) => ({
      tabIndex: id === picked ? 0 : -1,
      onFocus: () => setChosen(id),
      // Safari does not focus table cells on a click.
      onClick: () => setChosen(id),
      onPointerEnter: (event: React.PointerEvent) => {
        if (event.pointerType === 'mouse') setHovered(id)
      },
      onPointerLeave: () => setHovered(undefined),
    }),
  }
}
