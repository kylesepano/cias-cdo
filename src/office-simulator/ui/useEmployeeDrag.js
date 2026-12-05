import { useEffect, useEffectEvent, useRef, useState } from 'react'

export function useEmployeeDrag(picker, selectPerson, assignDesk, startMoving) {
  const pending = useRef(null)
  const suppressClick = useRef(null)
  const ghost = useRef(null)
  const [draggedId, setDraggedId] = useState(null)

  const startDrag = (event, id, canvas = false) => {
    if (event.button !== 0 || !event.isPrimary || pending.current) return false
    pending.current = { id, canvas, pointer: event.pointerId, x: event.clientX, y: event.clientY, moving: false }
    return true
  }

  const begin = useEffectEvent(() => startMoving())
  const finish = useEffectEvent((event, drag) => {
    if (!drag.moving) {
      if (drag.canvas) selectPerson(drag.id)
      return
    }
    const element = document.elementFromPoint(event.clientX, event.clientY)
    const desk = element?.closest('[data-drop-desk]')?.dataset.dropDesk ??
      (element instanceof HTMLCanvasElement ? picker.current?.deskAt(event.clientX, event.clientY) : null)
    if (desk) assignDesk(drag.id, desk)
  })

  useEffect(() => {
    let hovered
    const markTarget = next => {
      if (hovered === next) return
      hovered?.removeAttribute('data-hovered')
      next?.setAttribute('data-hovered', '')
      hovered = next
    }
    const clear = () => {
      if (!pending.current) return
      pending.current = null
      markTarget(null)
      setDraggedId(null)
    }
    const move = event => {
      const drag = pending.current
      if (drag?.pointer !== event.pointerId) return
      if (!drag.moving) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return
        drag.moving = true
        setDraggedId(drag.id)
        begin()
      }
      if (event.cancelable) event.preventDefault()
      if (ghost.current) ghost.current.style.transform = 'translate(' + event.clientX + 'px, ' + event.clientY + 'px)'
      markTarget(document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-drop-desk]'))
    }
    const end = event => {
      const drag = pending.current
      if (drag?.pointer !== event.pointerId) return
      if (drag.canvas || drag.moving) {
        suppressClick.current = { x: event.clientX, y: event.clientY, at: performance.now() }
      }
      finish(event, drag)
      clear()
    }
    const click = event => {
      const last = suppressClick.current
      suppressClick.current = null
      if (event.detail && last && performance.now() - last.at < 500 &&
          Math.hypot(event.clientX - last.x, event.clientY - last.y) < 5) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const escape = event => {
      if (event.key === 'Escape') clear()
    }
    const cancel = event => {
      if (event.pointerId === pending.current?.pointer) clear()
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', clear)
    window.addEventListener('keydown', escape)
    window.addEventListener('click', click, true)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', clear)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('click', click, true)
    }
  }, [])

  return { draggedId, ghost, startDrag }
}
