import { useId, useState } from 'react'
import { Armchair, Check, MapPin, Move, Palette, Plus, RotateCcw, RotateCw, Trash2, X } from 'lucide-react'
import { additions, itemLimits, itemSizing, themes } from '../data/officeDesign.js'

const colorControls = { floor: 'Floor', wall: 'Walls', wood: 'Tabletops', fabric: 'Cubicle panels', door: 'Door frames' }
const categories = {
  desk: 'Cubicles & executive desks', service: 'Office furniture', storage: 'Utility storage', 'water-storage': 'Water storage', plant: 'Plants',
  'paper-box': 'Paper storage', mop: 'Cleaning supplies',
  rug: 'Rugs', table: 'Side tables', 'rectangular-table': 'Rectangular tables', 'round-table': 'Round tables', chair: 'Chairs',
  oven: 'Ovens', 'small-fridge': 'Fridges', 'small-printer': 'Small printers', cabinet: 'Storage cabinets',
  tv: 'TVs', shredder: 'Paper shredders', purifier: 'Air purifiers',
  dispenser: 'Water dispensers', wall: 'Partitions', entrance: 'Main entrance',
}
const itemColors = {
  service: '#dce4dc', 'small-printer': '#dce4dc', oven: '#a5adb0', 'small-fridge': '#dce5e5', dispenser: '#e6eee9',
  tv: '#343f45', shredder: '#435258', purifier: '#e5ebe7',
  'water-storage': '#75a9ca', 'paper-box': '#b98a60', mop: '#927152',
}

function NumberField({ label, value, min, max, step = .25, change }) {
  const [text, setText] = useState(null)
  const apply = input => {
    const next = Number(input)
    if (input === '' || !Number.isFinite(next)) return
    change(Math.max(min, Math.min(max, next)))
  }
  return <label className="editor-field">{label}<input type="number" {...{ min, max, step }}
    value={text ?? Number(value.toFixed(2))}
    onChange={event => { setText(event.target.value); apply(event.target.value) }}
    onBlur={() => setText(null)}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
}

export function OfficeEditor({ draft, layout, activeItem, select, changeItem, setTheme, setColor, add, remove,
  place, placing, reset, close, save, error, saving }) {
  const controlId = useId()
  const [newType, setNewType] = useState('plant')
  const [tab, setTab] = useState('layout')
  const item = activeItem
  const entrance = item?.type === 'entrance'
  const wall = item?.type === 'wall'
  const removable = item && Object.hasOwn(additions, item.type)
  const xLimit = entrance ? itemLimits.entrance : itemLimits.x
  const itemColor = item?.color ?? itemColors[item?.type] ?? (wall ? layout.palette.wall : entrance ? layout.palette.door :
    item?.type === 'plant' ? item.variant ? '#bf7865' : '#f3dfbd' :
      item?.opening || ['chair', 'rug', 'storage'].includes(item?.type) ? layout.palette.fabric : layout.palette.wood)
  const tabId = controlId + '-item'

  return <>
    <div className="editor-heading">
      <span className="side-heading-icon"><Move size={18} /></span>
      <div><h2>Office editor</h2><p>Simulation paused</p></div>
      <button type="button" className="icon-button" aria-label="Close office editor" title="Cancel edits" onClick={close} disabled={saving}><X size={18} /></button>
    </div>
    <div className="side-tabs" role="group" aria-label="Editor view" inert={saving}>
      <button type="button" aria-pressed={tab === 'layout'} className={tab === 'layout' ? 'tab-active' : ''} onClick={() => setTab('layout')}><Armchair size={15} /> Layout</button>
      <button type="button" aria-pressed={tab === 'style'} className={tab === 'style' ? 'tab-active' : ''} onClick={() => setTab('style')}><Palette size={15} /> Appearance</button>
    </div>
    <div className="editor-body" inert={saving}>
      {tab === 'style' ? <>
        <label className="editor-field" htmlFor={controlId + '-theme'}>Office theme</label>
        <select id={controlId + '-theme'} className="editor-select" value={draft.theme} onChange={event => setTheme(event.target.value)}>
          {Object.entries(themes).map(([key, theme]) => <option key={key} value={key}>{theme.name}</option>)}
        </select>
        <div className="theme-swatch" aria-hidden="true">{['floor', 'wall', 'wood', 'fabric', 'door'].map(key =>
          <i key={key} style={{ backgroundColor: layout.palette[key] }} />)}</div>
        <div className="paint-fields">{Object.entries(colorControls).map(([key, label]) =>
          <label key={key}>{label}<input type="color" value={layout.palette[key]} onChange={event => setColor(key, event.target.value)} /></label>)}</div>
      </> : <>
        <label className="editor-field" htmlFor={tabId}>Select an item</label>
        <select id={tabId} className="editor-select" value={item?.id ?? ''} onChange={event => select(event.target.value)}>
          <option value="">Choose an item or click the scene</option>
          {Object.entries(categories).map(([type, name]) => {
            const all = layout.items.filter(item => item.type === type)
            return all.length > 0 && <optgroup key={type} label={name}>{all.map(item =>
              <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>
          })}
        </select>
        {item && <div className="item-editor" key={item.id}>
          <h3>{item.name}</h3>
          <button type="button" className="secondary-button place-button" aria-pressed={placing} onClick={place}><MapPin size={15} />
            {placing ? 'Choose a spot in the scene' : 'Place in scene'}</button>
          <div className="editor-fields">
            <NumberField label="Position X" value={item.x} min={-xLimit} max={xLimit} change={x => changeItem({ x })} />
            {!entrance && <NumberField label="Position Z" value={item.z} min={-itemLimits.z} max={itemLimits.z} change={z => changeItem({ z })} />}
            {(wall || entrance) && <NumberField label={entrance ? 'Door width' : 'Wall length'} value={item.width}
              min={entrance ? 1.4 : .65} max={entrance ? 4 : 16} change={width => changeItem({ width, ...(wall && { gap: Math.min(item.gap, Math.max(0, width - .45)) }) })} />}
            {(wall || entrance) && <>
              <NumberField label={entrance ? 'Door height' : 'Wall height'} value={item.height}
                min={entrance ? 1.55 : .65} max={entrance ? 3.6 : 2.6} change={height => changeItem({ height })} />
              <NumberField label={entrance ? 'Frame depth' : 'Wall thickness'} value={item.depth}
                min={.08} max={.45} step={.02} change={depth => changeItem({ depth })} />
            </>}
            {wall && <NumberField label="Door opening" value={item.gap} min={0} max={Math.max(0, item.width - .45)}
              change={gap => changeItem({ gap })} />}
            {!wall && !entrance && [['Width (%)', 'sizeX'], ['Depth (%)', 'sizeZ'], ['Height (%)', 'sizeY']].map(([label, axis]) =>
              <NumberField key={axis} label={label} value={(item[axis] ?? 1) * 100} min={itemSizing.min * 100} max={itemSizing.max * 100}
                step={5} change={percent => changeItem({ [axis]: percent / 100 })} />)}
          </div>
          {wall && <p className="editor-note">Set the opening to zero for a continuous wall.</p>}
          {(wall || entrance) && <label className="editor-field">Finish
            <select aria-label="Finish" value={item.style} onChange={event => changeItem({ style: event.target.value })}>
              <option value="glass">Glass</option><option value="solid">Solid</option>
            </select>
          </label>}
          <label className="item-color">Item color<input type="color" value={itemColor} onChange={event => changeItem({ color: event.target.value })} /></label>
          <div className="item-actions">
            {!entrance && <><button type="button" className="secondary-button" aria-label="Rotate item left" onClick={() => changeItem({ angle: item.angle - 90 })}><RotateCcw size={15} /></button>
              <button type="button" className="secondary-button" aria-label="Rotate item right" onClick={() => changeItem({ angle: item.angle + 90 })}><RotateCw size={15} /></button></>}
            {removable && <button type="button" className="secondary-button remove-item" onClick={remove}><Trash2 size={14} /> Remove</button>}
          </div>
        </div>}
        <div className="add-decoration">
          <label className="editor-field" htmlFor={controlId + '-new'}>Add to the office</label>
          <div>
            <select id={controlId + '-new'} className="editor-select" value={newType} onChange={event => setNewType(event.target.value)}>
              {Object.entries(additions).map(([key, type]) => <option key={key} value={key}>{type.name}</option>)}
            </select>
            <button type="button" className="secondary-button" disabled={draft.added.length >= 40} onClick={() => { add(newType); setTab('layout') }}><Plus size={15} /> Add</button>
          </div>
        </div>
      </>}
    </div>
    <div className="editor-footer">
      {error && <p className="editor-error" role="alert">{error}</p>}
      <button type="button" className="secondary-button" onClick={() => save(true)} disabled={saving}>Save as default</button>
      <p className="editor-note">Saving layout changes restarts the workday.</p>
      <div className="editor-actions">
        <button type="button" title="Restore your default layout in this draft" className="icon-button" aria-label="Restore default layout" onClick={reset} disabled={saving}><RotateCcw size={16} /></button>
        <button type="button" className="secondary-button" onClick={close} disabled={saving}>Cancel</button>
        <button type="button" className="solid-button" onClick={() => save()} disabled={saving}><Check size={15} /> {saving ? 'Saving…' : 'Save office'}</button>
      </div>
    </div>
  </>
}
