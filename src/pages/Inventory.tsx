import { useQuery } from '@tanstack/react-query'
import { Box, Grid2X2, Layers3, Minus, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { can, db, rpc, useAction, useDirectory, values, type Profile } from '../data'
import { Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle } from '../ui/controls'

type Category = {id:string;name:string;track_equipment:boolean}
type Supply = {id:string;category_id:string;name:string;unit:string;quantity:number;updated_at:string}
type Equipment = {id:string;item_id:string;serial_number:string;assigned_to:string|null;updated_at:string}
const keys=['inventory-categories','inventory-items','inventory-equipment']
const quantityFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:2})

function supplyCount(count:number) {
  return `${count} ${count===1 ? 'supply' : 'supplies'}`
}

export default function Inventory({user}:{user:Profile}) {
  const categories=useQuery({queryKey:[keys[0]],queryFn:()=>pages<Category>((a,b)=>db.from('inventory_categories').select('id,name,track_equipment').order('name').order('id').range(a,b))})
  const items=useQuery({queryKey:[keys[1]],queryFn:()=>pages<Supply>((a,b)=>db.from('inventory_items').select('*').order('name').order('id').range(a,b))})
  const equipment=useQuery({queryKey:[keys[2]],queryFn:()=>pages<Equipment>((a,b)=>db.from('inventory_equipment')
    .select('id,item_id,serial_number,assigned_to,updated_at').order('id').range(a,b))})
  const [equipmentItem,setEquipmentItem]=useState<Supply|null>(null)
  const [categoryForm,setCategoryForm]=useState<Category|'new'|null>(null)
  const [editing,setEditing]=useState<Supply|'new'|null>(null)
  const [deleting,setDeleting]=useState<Supply|null>(null)
  const [categoryId,setCategoryId]=useState('')
  const [search,setSearch]=useState('')
  const editable=can(user,'directory:edit')
  const saveCategory=useAction(({name,category,trackEquipment}:{name:string;category:Category|'new';trackEquipment:boolean})=>category==='new' ?
    rpc('save_inventory_category',{label:name,track_equipment:trackEquipment}) :
    rpc('update_inventory_category',{target:category.id,label:name,expected_name:category.name}),keys,()=>setCategoryForm(null))
  const removeCategory=useAction((category:Category)=>rpc('remove_inventory_category',{
    target:category.id,expected_name:category.name,
  }),keys,()=>{setCategoryId('');setCategoryForm(null)})
  const saveItem=useAction((data:Record<string,string>)=>rpc('save_inventory_item',{
    target:editing==='new' ? null : editing?.id,category:data.category,
    label:data.name,item_unit:data.unit,amount:Number(data.quantity),expected_updated_at:editing==='new' ? null : editing?.updated_at,
  }),keys,()=>setEditing(null))
  const adjustStock=useAction(({target,change}:{target:string;change:1|-1})=>
    rpc('adjust_inventory_quantity',{target,change}),[keys[1]])
  const deleteSupply=useAction((item:Supply)=>rpc('remove_inventory_item',{
    target:item.id,expected_updated_at:item.updated_at,
  }),[keys[1],keys[2]],()=>setDeleting(null))
  const setTracking=useAction(({category,enabled}:{category:string;enabled:boolean})=>
    rpc('set_inventory_equipment_tracking',{category,enabled}),[keys[0]])
  const stock=items.data ?? []
  const categoryNames=new Map(categories.data?.map(category=>[category.id,category.name]))
  const trackedCategories=new Set(categories.data?.filter(category=>category.track_equipment).map(category=>category.id))
  const equipmentItems=new Set(equipment.data?.map(unit=>unit.item_id))
  const counts=new Map<string,number>()
  for (const supply of stock) counts.set(supply.category_id,(counts.get(supply.category_id) ?? 0)+1)
  const selectedCategory=categoryNames.get(categoryId)
  const categoryToEdit=categoryForm==='new' ? null : categoryForm
  const categoryHasSupplies=categoryToEdit && stock.some(item=>item.category_id===categoryToEdit.id)
  const categoryBusy=saveCategory.isPending || removeCategory.isPending
  function openCategoryForm(category:Category|'new') {
    saveCategory.reset()
    removeCategory.reset()
    setTracking.reset()
    setCategoryForm(category)
  }
  const query=search.trim().toLowerCase()
  const visible=stock.filter(item=>(!selectedCategory || item.category_id===categoryId) &&
    [item.name,item.unit,categoryNames.get(item.category_id)].some(value=>value?.toLowerCase().includes(query)))
  return <><PageTitle title="Inventory" icon={Box} description="Track office supplies and stock levels.">
    {editable && <><Button onClick={()=>openCategoryForm('new')}><Plus size={16}/> Add category</Button>
      <Button variant="primary" disabled={!categories.data?.length} onClick={()=>setEditing('new')}><Plus size={16}/> Add supply</Button></>}
  </PageTitle>
  <ErrorText issue={categories.error || items.error || equipment.error}/>
  {categories.isPending || items.isPending ? <Busy/> : categories.isSuccess && items.isSuccess && (categories.data.length ? <div className="stack">
    <section aria-labelledby="inventory-categories-title">
      <h2 className="inventory-section-title" id="inventory-categories-title">Categories</h2>
      <div className="inventory-categories" role="group" aria-label="Filter supplies by category">
        <button type="button" className="card inventory-category" aria-pressed={!selectedCategory} onClick={()=>setCategoryId('')}>
          <span className="inventory-category-icon"><Grid2X2 size={18} aria-hidden="true"/></span>
          <strong>All supplies</strong><small>{supplyCount(stock.length)}</small>
        </button>
        {categories.data.map(category=><button type="button" className="card inventory-category" key={category.id}
          aria-pressed={category.id===categoryId} onClick={()=>setCategoryId(category.id)}>
          <span className="inventory-category-icon"><Layers3 size={18} aria-hidden="true"/></span>
          <strong>{category.name}</strong><small>{supplyCount(counts.get(category.id) ?? 0)}</small>
          {category.track_equipment && <small>Equipment tracking</small>}
        </button>)}
      </div>
    </section>
    <Card title={selectedCategory ?? 'All supplies'} description={supplyCount(visible.length)}
      action={editable && selectedCategory && <Button size="small" onClick={()=>openCategoryForm({id:categoryId,name:selectedCategory,track_equipment:trackedCategories.has(categoryId)})}>
        <Pencil size={14}/> Edit category
      </Button>}>
      <div className="inventory-search">
        <label className="search"><Search size={16} aria-hidden="true"/><input type="search" aria-label="Search supplies"
          placeholder="Search supplies" value={search} onChange={event=>setSearch(event.target.value)}/></label>
        {query && <Button size="small" onClick={()=>setSearch('')}>Clear search</Button>}
      </div>
      <ErrorText issue={adjustStock.error}/>
      {visible.length ? <ul className="inventory-stock" aria-label="Supplies">{visible.map(item=><li key={item.id}>
        <span className="inventory-category-icon"><Box size={17} aria-hidden="true"/></span>
        <div className="inventory-item-name"><strong>{item.name}</strong>{!selectedCategory && <small>{categoryNames.get(item.category_id)}</small>}</div>
        <div className="inventory-quantity"><strong>{quantityFormat.format(item.quantity)}</strong><small>{item.unit}</small>
          {item.quantity===0 && <small className="inventory-empty-stock">Out of stock</small>}</div>
        <div className="inventory-stock-actions">
          {(trackedCategories.has(item.category_id) || equipmentItems.has(item.id)) && <Button size="small"
            aria-label={'Equipment for '+item.name} onClick={()=>setEquipmentItem(item)}>Equipment</Button>}
          {editable && <>
          <Button size="icon" aria-label={'Remove one unit of '+item.name} disabled={adjustStock.isPending || item.quantity<1}
            onClick={()=>adjustStock.mutate({target:item.id,change:-1})}><Minus size={16} aria-hidden="true"/></Button>
          <Button size="icon" aria-label={'Add one unit of '+item.name} disabled={adjustStock.isPending || item.quantity>9999999998.99}
            onClick={()=>adjustStock.mutate({target:item.id,change:1})}><Plus size={16} aria-hidden="true"/></Button>
          <Button size="small" aria-label={'Edit '+item.name} onClick={()=>setEditing(item)}><Pencil size={14}/> Edit</Button>
          <Button variant="danger" size="icon" aria-label={'Delete '+item.name} title="Delete supply" onClick={()=>{
            deleteSupply.reset()
            setDeleting(item)
          }}><Trash2 size={16} aria-hidden="true"/></Button>
          </>}
        </div>
      </li>)}</ul> : <Empty title={query ? 'No supplies match your search' : selectedCategory ? 'No supplies in this category' : 'No supplies yet'}/>}
    </Card>
  </div> : <Card><Empty title="No inventory categories yet"/></Card>)}
  {categoryForm && <Dialog title={categoryToEdit ? 'Edit category' : 'Add category'} close={()=>{if (!categoryBusy) setCategoryForm(null)}}>
    <form className="stack" onSubmit={event=>{
      event.preventDefault()
      const data=values(event.currentTarget)
      saveCategory.mutate({name:data.name,category:categoryForm,trackEquipment:data.track_equipment==='on'})
    }}>
    <Field label="Category name"><input name="name" required maxLength={100} defaultValue={categoryToEdit?.name}/></Field>
    {categoryForm==='new' && <label className="check"><input type="checkbox" name="track_equipment"/> Enable equipment tracking</label>}
    {categoryToEdit && <div className="actions">
      <Button size="small" aria-pressed={trackedCategories.has(categoryToEdit.id)} disabled={categoryBusy || setTracking.isPending}
        onClick={()=>setTracking.mutate({category:categoryToEdit.id,enabled:!trackedCategories.has(categoryToEdit.id)})}>
        Equipment tracking {trackedCategories.has(categoryToEdit.id) ? 'on' : 'off'}
      </Button>
    </div>}
    {categoryHasSupplies && <p className="muted">Move the supplies to another category before removing this category.</p>}
    <ErrorText issue={saveCategory.error || removeCategory.error || setTracking.error}/>
    <div className="dialog-actions">
      {categoryToEdit && <Button variant="danger" disabled={categoryBusy || Boolean(categoryHasSupplies)} onClick={()=>{
        if (window.confirm(`Remove the category “${categoryToEdit.name}”?`)) removeCategory.mutate(categoryToEdit)
      }}>Remove category</Button>}
      <Button variant="primary" type="submit" disabled={categoryBusy}>Save category</Button>
    </div>
  </form></Dialog>}
  {deleting && <Dialog title="Delete supply?" close={()=>{if (!deleteSupply.isPending) setDeleting(null)}}>
    <div className="stack">
      <p>Delete <strong>{deleting.name}</strong> from Inventory? This also deletes any registered serial numbers and employee assignments for this supply.</p>
      <ErrorText issue={deleteSupply.error}/>
      <div className="dialog-actions">
        <Button disabled={deleteSupply.isPending} onClick={()=>setDeleting(null)}>Cancel</Button>
        <Button variant="danger" disabled={deleteSupply.isPending} onClick={()=>deleteSupply.mutate(deleting)}>Delete supply</Button>
      </div>
    </div>
  </Dialog>}
  {equipmentItem && <EquipmentDialog item={equipmentItem} editable={editable} canAdd={trackedCategories.has(equipmentItem.category_id)}
    units={equipment.data?.filter(unit=>unit.item_id===equipmentItem.id) ?? []} loading={equipment.isPending}
    issue={equipment.error} close={()=>setEquipmentItem(null)}/>}
  {editing && <Dialog title={editing==='new' ? 'Add supply' : 'Edit supply'} close={()=>setEditing(null)}><form className="form-grid" onSubmit={event=>{event.preventDefault();saveItem.mutate(values(event.currentTarget))}}>
    <Field label="Supply name" wide><input name="name" required maxLength={160} defaultValue={editing==='new' ? '' : editing.name}/></Field>
    <Field label="Category" wide><select name="category" aria-label="Category" required defaultValue={editing==='new' ? (selectedCategory ? categoryId : categories.data?.[0]?.id) : editing.category_id}>{categories.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    <Field label="Quantity"><input name="quantity" type="number" min="0" max="9999999999.99" step="0.01" required defaultValue={editing==='new' ? 0 : editing.quantity}/></Field>
    <Field label="Unit"><input name="unit" required maxLength={40} placeholder="e.g. reams" defaultValue={editing==='new' ? '' : editing.unit}/></Field>
    <ErrorText issue={saveItem.error}/><div className="dialog-actions wide"><Button variant="primary" type="submit" disabled={saveItem.isPending}>Save supply</Button></div>
  </form></Dialog>}
  </>
}

function EquipmentDialog({item,editable,canAdd,units,loading,issue,close}:{
  item:Supply;editable:boolean;canAdd:boolean;units:Equipment[];loading:boolean;issue:unknown;close:()=>void
}) {
  const people=useDirectory()
  const [editing,setEditing]=useState<Equipment|'new'|null>(null)
  const unit=editing==='new' ? null : editing
  const save=useAction((data:Record<string,string>)=>rpc('save_inventory_equipment',{
    target:unit?.id ?? null,item:item.id,serial:data.serial,assignee:data.assignee || null,
    expected_updated_at:unit?.updated_at ?? null,
  }),[keys[2]],()=>setEditing(null))
  const names=new Map(people.data?.map(person=>[person.id,person.full_name]))
  function openForm(record:Equipment|'new') {
    save.reset()
    setEditing(record)
  }
  return <Dialog title={`${item.name} equipment`} close={()=>{if (!save.isPending) close()}}>
    {editing ? <form className="stack" onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget))}}>
      <Field label="Serial number"><input name="serial" required maxLength={120} defaultValue={unit?.serial_number}/></Field>
      <Field label="Assigned to"><select name="assignee" aria-label="Assigned to" defaultValue={unit?.assigned_to ?? ''}>
        <option value="">Unassigned</option>
        {unit?.assigned_to && !names.has(unit.assigned_to) && <option value={unit.assigned_to}>Inactive employee</option>}
        {people.data?.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}
      </select></Field>
      <ErrorText issue={save.error || people.error}/>
      <div className="dialog-actions">
        <Button disabled={save.isPending} onClick={()=>setEditing(null)}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={save.isPending || !people.isSuccess}>Save equipment</Button>
      </div>
    </form> : <div className="stack">
      <ErrorText issue={issue || people.error}/>
      {loading || people.isPending ? <Busy/> : !issue && (units.length ? <ul className="simple-list">{units.map(record=><li key={record.id}>
        <div><strong>{record.serial_number}</strong><small>{record.assigned_to ? names.get(record.assigned_to) ?? 'Employee unavailable' : 'Unassigned'}</small></div>
        {editable && <Button size="small" aria-label={'Edit equipment '+record.serial_number} onClick={()=>openForm(record)}>Edit</Button>}
      </li>)}</ul> : <Empty title="No equipment registered"/>)}
      {editable && canAdd && <div className="actions"><Button variant="primary" onClick={()=>openForm('new')}><Plus size={16}/> Register equipment</Button></div>}
    </div>}
  </Dialog>
}

