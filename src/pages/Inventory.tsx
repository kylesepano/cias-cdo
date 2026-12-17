import { useQuery } from '@tanstack/react-query'
import { Box, Plus } from 'lucide-react'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { can, db, rpc, useAction, values, type Profile } from '../data'
import { Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle } from '../ui/controls'

type Category = {id:string;name:string}
type Supply = {id:string;category_id:string;name:string;unit:string;quantity:number;updated_at:string}
const keys=['inventory-categories','inventory-items']

export default function Inventory({user}:{user:Profile}) {
  const categories=useQuery({queryKey:[keys[0]],queryFn:()=>pages<Category>((a,b)=>db.from('inventory_categories').select('id,name').order('name').order('id').range(a,b))})
  const items=useQuery({queryKey:[keys[1]],queryFn:()=>pages<Supply>((a,b)=>db.from('inventory_items').select('*').order('name').order('id').range(a,b))})
  const [categoryForm,setCategoryForm]=useState(false)
  const [editing,setEditing]=useState<Supply|'new'|null>(null)
  const editable=can(user,'directory:edit')
  const saveCategory=useAction((data:Record<string,string>)=>rpc('save_inventory_category',{label:data.name}),keys,()=>setCategoryForm(false))
  const saveItem=useAction((data:Record<string,string>)=>rpc('save_inventory_item',{
    target:editing==='new' ? null : editing?.id,category:data.category,
    label:data.name,item_unit:data.unit,amount:Number(data.quantity),expected_updated_at:editing==='new' ? null : editing?.updated_at,
  }),keys,()=>setEditing(null))
  return <><PageTitle title="Inventory" icon={Box} description="Track office supplies and stock levels.">
    {editable && <><Button onClick={()=>setCategoryForm(true)}><Plus size={16}/> Add category</Button>
      <Button variant="primary" disabled={!categories.data?.length} onClick={()=>setEditing('new')}><Plus size={16}/> Add supply</Button></>}
  </PageTitle>
  <ErrorText issue={categories.error || items.error}/>
  {categories.isPending || items.isPending ? <Busy/> : <div className="stack">{categories.data?.length ? categories.data.map(category=>{
    const supplies=items.data?.filter(item=>item.category_id===category.id) ?? []
    return <Card key={category.id} title={category.name}>
      {supplies.length ? <div className="record-list">{supplies.map(item=><div className="record-row" key={item.id}>
        <div><strong>{item.name}</strong><small>{item.quantity} {item.unit}</small></div>
        {editable && <Button size="small" onClick={()=>setEditing(item)}>Edit</Button>}
      </div>)}</div> : <Empty title="No supplies in this category"/>}
    </Card>
  }) : <Card><Empty title="No inventory categories yet"/></Card>}</div>}
  {categoryForm && <Dialog title="Add category" close={()=>setCategoryForm(false)}><form className="stack" onSubmit={event=>{event.preventDefault();saveCategory.mutate(values(event.currentTarget))}}>
    <Field label="Category name"><input name="name" required maxLength={100}/></Field><ErrorText issue={saveCategory.error}/>
    <div className="dialog-actions"><Button variant="primary" type="submit" disabled={saveCategory.isPending}>Save category</Button></div>
  </form></Dialog>}
  {editing && <Dialog title={editing==='new' ? 'Add supply' : 'Edit supply'} close={()=>setEditing(null)}><form className="form-grid" onSubmit={event=>{event.preventDefault();saveItem.mutate(values(event.currentTarget))}}>
    <Field label="Supply name" wide><input name="name" required maxLength={160} defaultValue={editing==='new' ? '' : editing.name}/></Field>
    <Field label="Category" wide><select name="category" required defaultValue={editing==='new' ? categories.data?.[0]?.id : editing.category_id}>{categories.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    <Field label="Quantity"><input name="quantity" type="number" min="0" max="9999999999.99" step="0.01" required defaultValue={editing==='new' ? 0 : editing.quantity}/></Field>
    <Field label="Unit"><input name="unit" required maxLength={40} placeholder="e.g. reams" defaultValue={editing==='new' ? '' : editing.unit}/></Field>
    <ErrorText issue={saveItem.error}/><div className="dialog-actions wide"><Button variant="primary" type="submit" disabled={saveItem.isPending}>Save supply</Button></div>
  </form></Dialog>}
  </>
}

