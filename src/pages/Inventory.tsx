import { useQuery } from '@tanstack/react-query'
import { Box, Grid2X2, Layers3, Pencil, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { can, db, rpc, useAction, values, type Profile } from '../data'
import { Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle } from '../ui/controls'

type Category = {id:string;name:string}
type Supply = {id:string;category_id:string;name:string;unit:string;quantity:number;updated_at:string}
const keys=['inventory-categories','inventory-items']
const quantityFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:2})

function supplyCount(count:number) {
  return `${count} ${count===1 ? 'supply' : 'supplies'}`
}

export default function Inventory({user}:{user:Profile}) {
  const categories=useQuery({queryKey:[keys[0]],queryFn:()=>pages<Category>((a,b)=>db.from('inventory_categories').select('id,name').order('name').order('id').range(a,b))})
  const items=useQuery({queryKey:[keys[1]],queryFn:()=>pages<Supply>((a,b)=>db.from('inventory_items').select('*').order('name').order('id').range(a,b))})
  const [categoryForm,setCategoryForm]=useState<Category|'new'|null>(null)
  const [editing,setEditing]=useState<Supply|'new'|null>(null)
  const [categoryId,setCategoryId]=useState('')
  const [search,setSearch]=useState('')
  const editable=can(user,'directory:edit')
  const saveCategory=useAction(({name,category}:{name:string;category:Category|'new'})=>category==='new' ?
    rpc('save_inventory_category',{label:name}) :
    rpc('update_inventory_category',{target:category.id,label:name,expected_name:category.name}),keys,()=>setCategoryForm(null))
  const removeCategory=useAction((category:Category)=>rpc('remove_inventory_category',{
    target:category.id,expected_name:category.name,
  }),keys,()=>{setCategoryId('');setCategoryForm(null)})
  const saveItem=useAction((data:Record<string,string>)=>rpc('save_inventory_item',{
    target:editing==='new' ? null : editing?.id,category:data.category,
    label:data.name,item_unit:data.unit,amount:Number(data.quantity),expected_updated_at:editing==='new' ? null : editing?.updated_at,
  }),keys,()=>setEditing(null))
  const stock=items.data ?? []
  const categoryNames=new Map(categories.data?.map(category=>[category.id,category.name]))
  const counts=new Map<string,number>()
  for (const supply of stock) counts.set(supply.category_id,(counts.get(supply.category_id) ?? 0)+1)
  const selectedCategory=categoryNames.get(categoryId)
  const categoryToEdit=categoryForm==='new' ? null : categoryForm
  const categoryHasSupplies=categoryToEdit && stock.some(item=>item.category_id===categoryToEdit.id)
  const categoryBusy=saveCategory.isPending || removeCategory.isPending
  function openCategoryForm(category:Category|'new') {
    saveCategory.reset()
    removeCategory.reset()
    setCategoryForm(category)
  }
  const query=search.trim().toLowerCase()
  const visible=stock.filter(item=>(!selectedCategory || item.category_id===categoryId) &&
    [item.name,item.unit,categoryNames.get(item.category_id)].some(value=>value?.toLowerCase().includes(query)))
  return <><PageTitle title="Inventory" icon={Box} description="Track office supplies and stock levels.">
    {editable && <><Button onClick={()=>openCategoryForm('new')}><Plus size={16}/> Add category</Button>
      <Button variant="primary" disabled={!categories.data?.length} onClick={()=>setEditing('new')}><Plus size={16}/> Add supply</Button></>}
  </PageTitle>
  <ErrorText issue={categories.error || items.error}/>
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
        </button>)}
      </div>
    </section>
    <Card title={selectedCategory ?? 'All supplies'} description={supplyCount(visible.length)}
      action={editable && selectedCategory && <Button size="small" onClick={()=>openCategoryForm({id:categoryId,name:selectedCategory})}>
        <Pencil size={14}/> Edit category
      </Button>}>
      <div className="inventory-search">
        <label className="search"><Search size={16} aria-hidden="true"/><input type="search" aria-label="Search supplies"
          placeholder="Search supplies" value={search} onChange={event=>setSearch(event.target.value)}/></label>
        {query && <Button size="small" onClick={()=>setSearch('')}>Clear search</Button>}
      </div>
      {visible.length ? <ul className="inventory-stock" aria-label="Supplies">{visible.map(item=><li key={item.id}>
        <span className="inventory-category-icon"><Box size={17} aria-hidden="true"/></span>
        <div className="inventory-item-name"><strong>{item.name}</strong>{!selectedCategory && <small>{categoryNames.get(item.category_id)}</small>}</div>
        <div className="inventory-quantity"><strong>{quantityFormat.format(item.quantity)}</strong><small>{item.unit}</small>
          {item.quantity===0 && <small className="inventory-empty-stock">Out of stock</small>}</div>
        {editable && <Button size="small" aria-label={'Edit '+item.name} onClick={()=>setEditing(item)}><Pencil size={14}/> Edit</Button>}
      </li>)}</ul> : <Empty title={query ? 'No supplies match your search' : selectedCategory ? 'No supplies in this category' : 'No supplies yet'}/>}
    </Card>
  </div> : <Card><Empty title="No inventory categories yet"/></Card>)}
  {categoryForm && <Dialog title={categoryToEdit ? 'Edit category' : 'Add category'} close={()=>{if (!categoryBusy) setCategoryForm(null)}}>
    <form className="stack" onSubmit={event=>{event.preventDefault();saveCategory.mutate({name:values(event.currentTarget).name,category:categoryForm})}}>
    <Field label="Category name"><input name="name" required maxLength={100} defaultValue={categoryToEdit?.name}/></Field>
    {categoryHasSupplies && <p className="muted">Move the supplies to another category before removing this category.</p>}
    <ErrorText issue={saveCategory.error || removeCategory.error}/>
    <div className="dialog-actions">
      {categoryToEdit && <Button variant="danger" disabled={categoryBusy || Boolean(categoryHasSupplies)} onClick={()=>{
        if (window.confirm(`Remove the category “${categoryToEdit.name}”?`)) removeCategory.mutate(categoryToEdit)
      }}>Remove category</Button>}
      <Button variant="primary" type="submit" disabled={categoryBusy}>Save category</Button>
    </div>
  </form></Dialog>}
  {editing && <Dialog title={editing==='new' ? 'Add supply' : 'Edit supply'} close={()=>setEditing(null)}><form className="form-grid" onSubmit={event=>{event.preventDefault();saveItem.mutate(values(event.currentTarget))}}>
    <Field label="Supply name" wide><input name="name" required maxLength={160} defaultValue={editing==='new' ? '' : editing.name}/></Field>
    <Field label="Category" wide><select name="category" aria-label="Category" required defaultValue={editing==='new' ? (selectedCategory ? categoryId : categories.data?.[0]?.id) : editing.category_id}>{categories.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    <Field label="Quantity"><input name="quantity" type="number" min="0" max="9999999999.99" step="0.01" required defaultValue={editing==='new' ? 0 : editing.quantity}/></Field>
    <Field label="Unit"><input name="unit" required maxLength={40} placeholder="e.g. reams" defaultValue={editing==='new' ? '' : editing.unit}/></Field>
    <ErrorText issue={saveItem.error}/><div className="dialog-actions wide"><Button variant="primary" type="submit" disabled={saveItem.isPending}>Save supply</Button></div>
  </form></Dialog>}
  </>
}

