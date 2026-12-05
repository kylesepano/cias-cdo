import { useCallback, useMemo, useRef, useState } from 'react'
import { buildLayout, cleanDesign, itemLimits, makeAddition } from '../data/officeDesign.js'
import { prepareLayout } from '../sim/editorLayout.js'

const snap = number => Math.round(number * 4) / 4
const clamp = (value, limit) => Math.min(limit, Math.max(-limit, value))

function position(item, x, z) {
  const entrance = item.type === 'entrance'
  return {
    x: clamp(x, entrance ? itemLimits.entrance : itemLimits.x),
    ...(!entrance && { z: clamp(z, itemLimits.z) }),
  }
}

export function useOfficeEditor(saved, defaultDesign, commit, picker, viewport) {
  const [draft, setDraft] = useState(null)
  const [itemId, setItemId] = useState('')
  const [placing, setPlacing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const start = useRef(null)
  const drag = useRef(null)
  const layout = useMemo(() => draft ? buildLayout(draft) : saved.layout, [draft, saved])
  const activeItem = draft ? layout.byId.get(itemId) : null

  const select = useCallback(id => {
    setItemId(id)
    setPlacing(false)
  }, [])
  const pickObject = useCallback(object => {
    select(object.id.replace(/-chair$/, ''))
  }, [select])
  const change = update => {
    setDraft(current => update(current))
    setError('')
  }
  const updateItem = (id, patch) => change(current => current && cleanDesign({
    ...current, changes: { ...current.changes, [id]: { ...current.changes[id], ...patch } },
  }))
  const changeItem = patch => updateItem(itemId, patch)

  const begin = () => {
    setDraft(saved.design)
    select('')
    setError('')
  }
  const close = () => {
    drag.current = null
    setDragging(false)
    setDraft(null)
    select('')
    setError('')
  }
  const save = async (asDefault = false) => {
    if (saving) return
    const result = prepareLayout(draft)
    if (result.error) {
      setError(result.error)
      return
    }
    setSaving(true)
    setError('')
    try {
      await commit(result, asDefault)
      close()
    } catch (failure) { setError(failure.message) }
    finally { setSaving(false) }
  }
  const add = type => {
    let next = 1
    while (draft.added.some(item => item.id === 'custom-' + next)) next++
    const id = 'custom-' + next
    const x = -4.75 + ((next - 1) % 5) * 2.25
    const z = -1.4 - Math.floor((next - 1) / 5) % 3 * 1.3
    change(current => ({
      ...current, added: [...current.added, makeAddition(id, type, x, z)],
      changes: { ...current.changes, [id]: { x, z } },
    }))
    select(id)
  }
  const remove = () => {
    if (!itemId.startsWith('custom-')) changeItem({ hidden: true })
    else change(current => {
      const changes = { ...current.changes }
      delete changes[itemId]
      return { ...current, changes, added: current.added.filter(item => item.id !== itemId) }
    })
    select('')
  }
  const place = () => {
    setPlacing(!placing)
    if (!placing && window.matchMedia('(max-width: 760px)').matches) {
      viewport.current?.scrollIntoView({ block: 'start' })
    }
  }
  const onPointerDown = event => {
    if (saving || !(event.target instanceof HTMLCanvasElement) || event.button !== 0 || !event.isPrimary ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const { clientX, clientY, pointerId, currentTarget } = event
    if (placing) {
      start.current = [clientX, clientY]
      return
    }
    const id = picker.current?.itemAt(clientX, clientY)
    const item = layout.byId.get(id)
    const point = item && picker.current?.floorAt(clientX, clientY)
    if (!point) return
    select(id)
    drag.current = { item, point, pointerId, clientX, clientY, originalPatch: draft.changes[id] }
    currentTarget.setPointerCapture(pointerId)
    event.preventDefault()
    event.stopPropagation()
  }
  const onPointerMove = event => {
    const gesture = drag.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    if (!gesture.moved && Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) < 4) return
    const point = picker.current?.floorAt(event.clientX, event.clientY)
    if (!point) return
    const { item } = gesture
    const [dx, dz] = point.map((value, i) => snap(value - gesture.point[i]))
    const next = position(item, item.x + dx, item.z + dz)
    gesture.moved = true
    setDragging(true)
    if (gesture.last?.x === next.x && gesture.last?.z === next.z) return
    gesture.last = next
    updateItem(item.id, next)
  }
  const endDrag = (event, cancel = false) => {
    const gesture = drag.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    if (!cancel) onPointerMove(event)
    drag.current = null
    setDragging(false)
    if (cancel && gesture.moved) {
      change(current => {
        if (!current) return current
        const changes = { ...current.changes }
        if (gesture.originalPatch) changes[gesture.item.id] = gesture.originalPatch
        else delete changes[gesture.item.id]
        return { ...current, changes }
      })
    }
  }
  const onClick = event => {
    if (!placing || !activeItem || !(event.target instanceof HTMLCanvasElement)) return
    event.stopPropagation()
    const from = start.current
    start.current = null
    if (!from || Math.hypot(event.clientX - from[0], event.clientY - from[1]) > 7) return
    const point = picker.current?.floorAt(event.clientX, event.clientY)
    if (!point) return
    const [x, z] = point.map(snap)
    changeItem(position(activeItem, x, z))
    setPlacing(false)
  }

  return {
    draft, layout, activeItem, select, changeItem, add, remove, place, placing, begin, close, save, error, pickObject, saving,
    onPointerDown, onPointerMove, endDrag, onClick, dragging,
    reset: () => { change(() => defaultDesign); select('') },
    setTheme: theme => change(current => ({ ...current, theme, colors: {} })),
    setColor: (key, value) => change(current => ({ ...current, colors: { ...current.colors, [key]: value } })),
  }
}
