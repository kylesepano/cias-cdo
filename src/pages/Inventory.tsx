import { useQuery } from '@tanstack/react-query'
import { Archive, BarChart3, Box, CheckCircle2, CircleAlert, FileSpreadsheet, History, Layers3, Minus, Monitor, Pencil, Plus, Search, Trash2, Wrench } from 'lucide-react'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { can, db, now, rpc, useAction, useDirectory, values, type Profile } from '../data'
import { Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle } from '../ui/controls'
import { useConfirmation } from '../ui/Confirmation'
import { PaginatedRows } from '../ui/Pagination'
import { StockHistory, StockTransaction, type StockKind } from './InventoryMovements'
import { EquipmentCondition, EquipmentMaintenance, type Equipment } from './EquipmentMaintenance'
import { EquipmentReports } from './EquipmentReports'
import { SupplySummary } from './SupplySummary'

type Category = {id:string;name:string;track_equipment:boolean}
type Supply = {id:string;category_id:string;name:string;unit:string;quantity:number;updated_at:string;description:string;remarks:string;reorder_threshold:number|null}
const keys=['inventory-categories','inventory-items','inventory-equipment','inventory-movements','equipment-history']
const quantityFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:2})
const categoryTypes=[['all','Both'],['equipment','Office equipment'],['supplies','Office supplies']] as const

function supplyCount(count:number) {
  return `${count} ${count===1 ? 'item' : 'items'}`
}

export default function Inventory({user}:{user:Profile}) {
  const confirm=useConfirmation()
  const categories=useQuery({queryKey:[keys[0]],queryFn:()=>pages<Category>((a,b)=>db.from('inventory_categories').select('id,name,track_equipment').order('name').order('id').range(a,b))})
  const items=useQuery({queryKey:[keys[1]],queryFn:()=>pages<Supply>((a,b)=>db.from('inventory_items').select('*').order('name').order('id').range(a,b))})
  const equipment=useQuery({queryKey:[keys[2]],queryFn:()=>pages<Equipment>((a,b)=>db.from('inventory_equipment')
    .select('id,item_id,serial_number,assigned_to,updated_at,returned_at,condition,last_maintained_on,next_maintenance_on').order('id').range(a,b))})
  const people=useDirectory()
  const employeeNames=new Map(people.data?.map(person=>[person.id,person.full_name]))
  const employeeName=(id:string|null)=>id ? employeeNames.get(id) ?? 'Employee unavailable' : 'Unassigned'
  const [showArchive,setShowArchive]=useState(false)
  const [showHistory,setShowHistory]=useState(false)
  const [showReports,setShowReports]=useState(false)
  const [showSupplySummary,setShowSupplySummary]=useState(false)
  const [archiveDetails,setArchiveDetails]=useState<Equipment|null>(null)
  const [transaction,setTransaction]=useState<{item:Supply;kind:StockKind}|null>(null)
  const [showReorder,setShowReorder]=useState(false)
  const [formCategory,setFormCategory]=useState('')
  const [equipmentItem,setEquipmentItem]=useState<Supply|null>(null)
  const [categoryForm,setCategoryForm]=useState<Category|'new'|null>(null)
  const [editing,setEditing]=useState<Supply|'new'|null>(null)
  const [deleting,setDeleting]=useState<Supply|null>(null)
  const [categoryId,setCategoryId]=useState('')
  const [categoryType,setCategoryType]=useState<typeof categoryTypes[number][0]>('all')
  const [search,setSearch]=useState('')
  const [stockStatus,setStockStatus]=useState('all')
  const editable=can(user,'directory:edit')
  const saveCategory=useAction(({name,category,trackEquipment}:{name:string;category:Category|'new';trackEquipment:boolean})=>category==='new' ?
    rpc('save_inventory_category',{label:name,track_equipment:trackEquipment}) :
    rpc('update_inventory_category',{target:category.id,label:name,expected_name:category.name}),keys,()=>setCategoryForm(null))
  const removeCategory=useAction((category:Category)=>rpc('remove_inventory_category',{
    target:category.id,expected_name:category.name,
  }),keys,()=>{setCategoryId('');setCategoryForm(null)})
  const saveItem=useAction((data:Record<string,string>)=>rpc('save_inventory_item_with_reorder',{
    target:editing==='new' ? null : editing?.id,category:data.category,
    label:data.name,item_unit:data.unit,amount:Number(data.quantity),expected_updated_at:editing==='new' ? null : editing?.updated_at,
    item_description:data.description,item_remarks:data.remarks,serial:data.serial || null,assignee:data.assignee || null,
    threshold:data.reorder_threshold ? Number(data.reorder_threshold) : null,
  }),keys,()=>setEditing(null))
  const deleteSupply=useAction((item:Supply)=>rpc('remove_inventory_item',{
    target:item.id,expected_updated_at:item.updated_at,
  }),[keys[1],keys[2]],()=>setDeleting(null))
  const setTracking=useAction(({category,enabled}:{category:string;enabled:boolean})=>
    rpc('set_inventory_equipment_tracking',{category,enabled}),[keys[0]])
  const allItems=items.data ?? []
  const categoryNames=new Map(categories.data?.map(category=>[category.id,category.name]))
  const trackedCategories=new Set(categories.data?.filter(category=>category.track_equipment).map(category=>category.id))
  const equipmentItems=new Set(equipment.data?.map(unit=>unit.item_id))
  const activeUnits=new Map<string,Equipment[]>()
  for (const unit of equipment.data ?? []) {
    if (unit.returned_at) continue
    const group=activeUnits.get(unit.item_id) ?? []
    group.push(unit)
    activeUnits.set(unit.item_id,group)
  }
  const stock=allItems.filter(item=>!equipmentItems.has(item.id) || activeUnits.has(item.id))
  const needsReorder=(item:Supply)=>!trackedCategories.has(item.category_id) && !equipmentItems.has(item.id) &&
    item.reorder_threshold!=null && Number(item.quantity)<=Number(item.reorder_threshold)
  const reorderItems=stock.filter(needsReorder)
  const filteredCategories=(categories.data ?? []).filter(category=>
    categoryType==='all' || category.track_equipment===(categoryType==='equipment'))
  const filteredCategoryIds=new Set(filteredCategories.map(category=>category.id))
  const filteredStock=stock.filter(item=>filteredCategoryIds.has(item.category_id))
  const archived=equipment.data?.filter(unit=>unit.returned_at) ?? []
  const counts=new Map<string,number>()
  for (const supply of stock) counts.set(supply.category_id,(counts.get(supply.category_id) ?? 0)+1)
  const selectedCategory=filteredCategoryIds.has(categoryId) ? categoryNames.get(categoryId) : undefined
  const allItemsLabel=categoryType==='equipment' ? 'All equipment' : categoryType==='supplies' ? 'All supplies' : 'All items'
  const categoryToEdit=categoryForm==='new' ? null : categoryForm
  const categoryHasSupplies=categoryToEdit && allItems.some(item=>item.category_id===categoryToEdit.id)
  const categoryBusy=saveCategory.isPending || removeCategory.isPending
  function openCategoryForm(category:Category|'new') {
    saveCategory.reset()
    removeCategory.reset()
    setTracking.reset()
    setCategoryForm(category)
  }
  const assignedUnits=[...activeUnits.values()].flat().filter(unit=>unit.assigned_to).length
  const availableUnits=[...activeUnits.values()].flat().filter(unit=>!unit.assigned_to && unit.condition==='working').length
  const repairUnits=[...activeUnits.values()].flat().filter(unit=>unit.condition==='for_repair')
  const dueUnits=[...activeUnits.values()].flat().filter(unit=>unit.next_maintenance_on && unit.next_maintenance_on<=now().plus({days:30}).toISODate()!).sort((a,b)=>a.next_maintenance_on!.localeCompare(b.next_maintenance_on!))
  function matchesStatus(item:Supply) {
    const units=activeUnits.get(item.id) ?? []
    if(stockStatus==='all')return true
    if(stockStatus==='repair')return units.some(unit=>unit.condition==='for_repair')
    if(stockStatus==='assigned')return units.some(unit=>unit.assigned_to)
    if(stockStatus==='available' && equipmentItems.has(item.id))return units.some(unit=>!unit.assigned_to && unit.condition==='working')
    return itemStatus(item)===stockStatus
  }
  function itemStatus(item:Supply) {
    if (needsReorder(item)) return 'low'
    if (activeUnits.get(item.id)?.some(unit=>unit.condition==='for_repair')) return 'repair'
    if (equipmentItems.has(item.id)) return activeUnits.get(item.id)?.some(unit=>unit.assigned_to) ? 'assigned' : 'available'
    return Number(item.quantity)>0 ? 'available' : 'empty'
  }
  const statusLabels:Record<string,string>={low:'Low stock',assigned:'Assigned',available:'Available',empty:'Out of stock',repair:'For repair'}
  const query=search.trim().toLowerCase()
  const visible=filteredStock.filter(item=>(!selectedCategory || item.category_id===categoryId) && matchesStatus(item) &&
    [item.name,item.unit,item.description,item.remarks,categoryNames.get(item.category_id)].some(value=>value?.toLowerCase().includes(query)))
  function openItemForm(item:Supply|'new') {
    saveItem.reset()
    setFormCategory(item==='new' ? (selectedCategory ? categoryId : filteredCategories[0]?.id ?? categories.data?.[0]?.id ?? '') : item.category_id)
    setEditing(item)
  }
  const equipmentForm=trackedCategories.has(formCategory) || (editing && editing!=='new' && equipmentItems.has(editing.id))
  const inventoryView=showSupplySummary ? 'summary' : showReports ? 'reports' : showHistory ? 'history' : showReorder ? 'reorder' : showArchive ? 'archive' : 'overview'
  function selectInventoryView(view:string) {
    setShowSupplySummary(view==='summary');setShowReports(view==='reports');setShowHistory(view==='history')
    setShowReorder(view==='reorder');setShowArchive(view==='archive')
  }
  return <div className="inventory-workspace"><PageTitle title="Office Inventory" icon={Box} description="Manage office equipment, assignments, and everyday supplies.">
    {editable && !showArchive && <><Button onClick={()=>openCategoryForm('new')}><Plus size={16}/> Add category</Button>
      <Button variant="primary" disabled={!categories.data?.length} onClick={()=>openItemForm('new')}><Plus size={16}/> {(selectedCategory ? trackedCategories.has(categoryId) : categoryType==='equipment' && Boolean(filteredCategories.length)) ? 'Add equipment' : 'Add item'}</Button></>}
  </PageTitle>
  <nav className="inventory-navigation" aria-label="Inventory sections">
    <div className="inventory-navigation-group"><span className="inventory-navigation-label">Browse inventory</span><div>
      <Button variant="ghost" aria-pressed={inventoryView==='overview'} onClick={()=>selectInventoryView('overview')}><Box size={16} aria-hidden="true"/> Overview</Button>
      <Button variant="ghost" aria-label={'Reorder needed ('+reorderItems.length+')'} aria-pressed={inventoryView==='reorder'} onClick={()=>selectInventoryView('reorder')}><CircleAlert size={16} aria-hidden="true"/> Reorder needed <span className="inventory-navigation-count" aria-hidden="true">{reorderItems.length}</span></Button>
      <Button variant="ghost" aria-pressed={inventoryView==='archive'} onClick={()=>selectInventoryView('archive')}><Archive size={16} aria-hidden="true"/> Equipment archive</Button>
    </div></div>
    <div className="inventory-navigation-group"><span className="inventory-navigation-label">Reports &amp; history</span><div>
      <Button variant="ghost" aria-pressed={inventoryView==='summary'} onClick={()=>selectInventoryView('summary')}><BarChart3 size={16} aria-hidden="true"/> Supply summaries</Button>
      <Button variant="ghost" aria-pressed={inventoryView==='reports'} onClick={()=>selectInventoryView('reports')}><FileSpreadsheet size={16} aria-hidden="true"/> Equipment reports</Button>
      <Button variant="ghost" aria-pressed={inventoryView==='history'} onClick={()=>selectInventoryView('history')}><History size={16} aria-hidden="true"/> Stock history</Button>
    </div></div>
  </nav>
  <ErrorText issue={categories.error || items.error || equipment.error || (showReports && people.error)}/>
  {!items.isPending && !equipment.isPending && !categories.isPending && <section className="inventory-overview" aria-label="Inventory overview">
    {[
      {label:'Active items',value:stock.length,note:'Equipment and supply records',icon:Box,tone:'blue',click:()=>{setStockStatus('all');setCategoryType('all');setCategoryId('');setShowArchive(false);setShowHistory(false);setShowReports(false);setShowSupplySummary(false);setShowReorder(false)}},
      {label:'Available equipment',value:availableUnits,note:'Unassigned equipment units',icon:CheckCircle2,tone:'green',click:()=>{setStockStatus('available');setCategoryType('equipment');setCategoryId('');setShowArchive(false);setShowHistory(false);setShowReports(false);setShowSupplySummary(false);setShowReorder(false)}},
      {label:'Assigned equipment',value:assignedUnits,note:'Units assigned to employees',icon:Monitor,tone:'blue',click:()=>{setStockStatus('assigned');setCategoryType('equipment');setCategoryId('');setShowArchive(false);setShowHistory(false);setShowReports(false);setShowSupplySummary(false);setShowReorder(false)}},
      {label:'For repair',value:repairUnits.length,note:'Equipment needing attention',icon:Wrench,tone:'amber',click:()=>{setStockStatus('repair');setCategoryType('equipment');setCategoryId('');setShowArchive(false);setShowHistory(false);setShowReports(false);setShowSupplySummary(false);setShowReorder(false)}},
      {label:'Low stock',value:reorderItems.length,note:'Supplies needing reorder',icon:CircleAlert,tone:'amber',click:()=>{setShowReorder(true);setShowArchive(false);setShowHistory(false);setShowReports(false);setShowSupplySummary(false)}},
      {label:'Returned',value:archived.length,note:'Equipment in the archive',icon:Archive,tone:'slate',click:()=>{setShowArchive(true);setShowReorder(false);setShowHistory(false);setShowReports(false);setShowSupplySummary(false)}},
    ].map(({label,value,note,icon:Icon,tone,click})=><button type="button" className={'inventory-metric '+tone} key={label} onClick={click}>
      <span className="inventory-metric-icon"><Icon size={23}/></span><span><small>{label}</small><strong>{quantityFormat.format(value)}</strong><span>{note}</span></span>
    </button>)}
  </section>}
  {categories.isPending || items.isPending || equipment.isPending ? <Busy/> : showSupplySummary ? <SupplySummary items={items.data ?? []} categories={categories.data ?? []} equipmentItems={equipmentItems} ready={categories.isSuccess && items.isSuccess && equipment.isSuccess && !categories.isFetching && !items.isFetching && !equipment.isFetching}/>: showReports ? <EquipmentReports units={equipment.data ?? []} items={items.data ?? []} categories={categories.data ?? []} people={people.data ?? []} ready={categories.isSuccess && items.isSuccess && equipment.isSuccess && people.isSuccess && !categories.isFetching && !items.isFetching && !equipment.isFetching && !people.isFetching}/>: showHistory ? <StockHistory categories={categories.data ?? []}/> : showReorder ? <Card title="Reorder needed"
    description="Office supplies at or below their reorder threshold, ready for purchase planning.">
    {reorderItems.length ? <PaginatedRows rows={reorderItems} label="Reorder needed">{rows=><ul className="inventory-stock" aria-label="Supplies needing reorder">{rows.map(item=><li key={item.id}>
      <span className="inventory-category-icon"><Box size={17} aria-hidden="true"/></span>
      <div className="inventory-item-name"><strong>{item.name}</strong><small>{categoryNames.get(item.category_id)}</small>
        <small>Reorder at {quantityFormat.format(item.reorder_threshold!)} {item.unit}</small>
        {item.description && <small>{item.description}</small>}{item.remarks && <small>{item.remarks}</small>}
      </div>
      <div className="inventory-quantity"><strong>{quantityFormat.format(item.quantity)}</strong><small>{item.unit} left</small></div>
      {editable && <Button size="small" onClick={()=>setTransaction({item,kind:'in'})}>Receive stock</Button>}
    </li>)}</ul>}</PaginatedRows> : <Empty title="No supplies need reordering"/>}
  </Card> : showArchive ? <Card title="Returned equipment">
    {archived.length ? <PaginatedRows rows={archived} label="Returned equipment">{rows=><ul className="simple-list">{rows.map(unit=>{
      const item=allItems.find(record=>record.id===unit.item_id)
      return <li key={unit.id}><div><strong>{item?.name}</strong><small>{unit.serial_number || 'No serial number'}</small>
        <small>Last assignment: {employeeName(unit.assigned_to)}</small>
        {item?.description && <small>Description: {item.description}</small>}{item?.remarks && <small>Remarks: {item.remarks}</small>}
      </div><div className="stack"><small>Returned {new Date(unit.returned_at!).toLocaleDateString(undefined,{timeZone:'Asia/Manila'})}</small><Button size="small" onClick={()=>setArchiveDetails(unit)}>View history</Button></div></li>
    })}</ul>}</PaginatedRows> : <Empty title="No returned equipment"/>}
  </Card> : categories.isSuccess && items.isSuccess && equipment.isSuccess && (categories.data.length ? <div className="stack">
    <Card title={selectedCategory ?? allItemsLabel} description={supplyCount(visible.length)} className="inventory-items-panel"
      action={editable && selectedCategory && <Button size="small" onClick={()=>openCategoryForm({id:categoryId,name:selectedCategory,track_equipment:trackedCategories.has(categoryId)})}>
        <Pencil size={14}/> Edit category
      </Button>}>
      <div className="inventory-filterbar">
        <Field label="Search inventory"><span className="search"><Search size={16} aria-hidden="true"/><input type="search" aria-label="Search supplies"
          placeholder="Search items, descriptions?" value={search} onChange={event=>setSearch(event.target.value)}/></span></Field>
        <Field label="Type"><select aria-label="Inventory type" value={categoryType} onChange={event=>{setCategoryType(event.target.value as typeof categoryType);setCategoryId('')}}>
          {categoryTypes.map(([type,label])=><option key={type} value={type}>{label==='Both' ? 'All types' : label}</option>)}
        </select></Field>
        <Field label="Category"><select aria-label="Inventory category" value={selectedCategory ? categoryId : ''} onChange={event=>setCategoryId(event.target.value)}>
          <option value="">All categories</option>{filteredCategories.map(category=><option key={category.id} value={category.id}>{category.name}</option>)}
        </select></Field>
        <Field label="Status"><select aria-label="Inventory status" value={stockStatus} onChange={event=>setStockStatus(event.target.value)}>
          <option value="all">All statuses</option>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select></Field>
        {(query || categoryType!=='all' || selectedCategory || stockStatus!=='all') && <Button size="small" onClick={()=>{setSearch('');setCategoryType('all');setCategoryId('');setStockStatus('all')}}>Clear filters</Button>}
      </div>

      {visible.length ? <PaginatedRows key={categoryType+'|'+categoryId+'|'+stockStatus+'|'+query} rows={visible} label="Inventory">{rows=><div className="inventory-table-scroll" tabIndex={0} role="region" aria-label="Inventory items">
        <table className="inventory-table"><thead><tr><th>Item</th><th>Category</th><th>Assigned to / Serial number</th><th>Description &amp; remarks</th><th>Quantity</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>{rows.map(item=>{
          const units=activeUnits.get(item.id) ?? []
          const isEquipment=trackedCategories.has(item.category_id) || equipmentItems.has(item.id)
          const status=itemStatus(item)
          return <tr key={item.id}>
            <td><div className="inventory-table-item"><span className="inventory-category-icon"><Box size={18}/></span><strong>{item.name}</strong></div></td>
            <td><span className="inventory-type-tag">{categoryNames.get(item.category_id)}</span><small>{isEquipment ? 'Office equipment' : 'Office supplies'}</small></td>
            <td>{isEquipment ? <><span>{[...new Set(units.map(unit=>employeeName(unit.assigned_to)))].join(', ') || 'Unassigned'}</span><small>{units.map(unit=>unit.serial_number).filter(Boolean).join(', ') || 'No serial number'}</small></> : <span className="muted">Not applicable</span>}</td>
            <td className="inventory-table-notes"><span>{item.description || '?'}</span>{item.remarks && <small>Remarks: {item.remarks}</small>}</td>
            <td><div className="inventory-table-quantity"><strong>{quantityFormat.format(equipmentItems.has(item.id) ? units.length : item.quantity)}</strong><small>{item.unit}</small></div>
              {editable && !isEquipment && <div className="inventory-stepper" role="group" aria-label={'Adjust stock for '+item.name}>
                <Button size="icon" title="Issue stock" aria-label={'Issue stock: '+item.name} disabled={item.quantity<.01} onClick={()=>setTransaction({item,kind:'out'})}><Minus size={14}/></Button>
                <Button size="icon" title="Receive stock" aria-label={'Receive stock: '+item.name} disabled={item.quantity>=9999999999.99} onClick={()=>setTransaction({item,kind:'in'})}><Plus size={14}/></Button>
              </div>}
            </td>
            <td><span className={'inventory-status '+(status==='repair' ? 'low' : status)}>{statusLabels[status]}</span>{units.some(unit=>unit.condition==='for_repair') && <small>{units.filter(unit=>unit.condition==='for_repair').length} for repair</small>}</td>
            <td><div className="inventory-table-actions">
              {isEquipment && <Button size="small" onClick={()=>setEquipmentItem(item)}>{editable ? (units.some(unit=>unit.assigned_to) ? 'Reassign' : 'Assign') : 'View equipment'}</Button>}
              {editable && <>{!isEquipment && <Button size="small" onClick={()=>setTransaction({item,kind:'adjustment'})} aria-label={'Adjust stock: '+item.name}>Adjust</Button>}<Button size="icon" title="Edit item" aria-label={'Edit '+item.name} onClick={()=>openItemForm(item)}><Pencil size={15}/></Button>
                {!equipmentItems.has(item.id) && <Button variant="danger" size="icon" title="Delete item" aria-label={'Delete '+item.name} onClick={()=>{deleteSupply.reset();setDeleting(item)}}><Trash2 size={15}/></Button>}
              </>}
            </div></td>
          </tr>
        })}</tbody></table>
      </div>}</PaginatedRows> : <Empty title="No items match your filters"/>}
    </Card>
  </div> : <Card><Empty title="No inventory categories yet"/></Card>)}
  {!showArchive && !showReorder && !showHistory && !showReports && !showSupplySummary && Boolean(categories.data?.length) && <div className="inventory-insights">
    <Card title="Items by category" description="Active item records across your inventory." icon={Layers3}>
      <div className="inventory-distribution">{categories.data?.map(category=>{
        const count=counts.get(category.id) ?? 0
        return <button type="button" key={category.id} onClick={()=>{setCategoryType('all');setCategoryId(category.id);setStockStatus('all');setSearch('')}}>
          <span>{category.name}</span><strong>{count}</strong><span className="inventory-distribution-track"><span style={{width:`${stock.length ? count/stock.length*100 : 0}%`}}/></span>
        </button>
      })}</div>
    </Card>
    <Card title="Purchase planning" description="Supplies at or below their reorder threshold." icon={CircleAlert}
      action={<Button size="small" onClick={()=>setShowReorder(true)}>View all ({reorderItems.length})</Button>}>
      {reorderItems.length ? <ul className="inventory-purchase-list">{reorderItems.slice(0,4).map(item=><li key={item.id}><div><strong>{item.name}</strong><small>Reorder threshold: {quantityFormat.format(item.reorder_threshold!)} {item.unit}</small></div><span className="inventory-status low">{quantityFormat.format(item.quantity)} {item.unit} left</span></li>)}</ul> : <p className="muted">Stock levels are above their configured reorder thresholds.</p>}
    </Card>
  </div>}
  {!showArchive && !showReorder && !showHistory && !showReports && !showSupplySummary && <Card title="Equipment maintenance" icon={Wrench}
    description="Scheduled maintenance due within 30 days, including overdue equipment. Returned equipment is excluded.">
    {dueUnits.length ? <PaginatedRows rows={dueUnits} label="Maintenance due">{rows=><ul className="simple-list equipment-due-list">{rows.map(unit=><li key={unit.id}>
      <div><strong>{allItems.find(item=>item.id===unit.item_id)?.name ?? 'Equipment'}</strong><small>{unit.serial_number || 'No serial number'} / {employeeName(unit.assigned_to)}</small><EquipmentCondition unit={unit}/></div>
      <Button size="small" onClick={()=>{const item=allItems.find(item=>item.id===unit.item_id);if(item)setEquipmentItem(item)}}>View equipment</Button>
    </li>)}</ul>}</PaginatedRows> : <Empty title="No maintenance due within 30 days"/>}
  </Card>}
  {archiveDetails && <Dialog title="Returned equipment history" close={()=>setArchiveDetails(null)}><EquipmentMaintenance unit={archiveDetails} editable={false}/></Dialog>}
  {transaction && <StockTransaction item={transaction.item} initialKind={transaction.kind} close={()=>setTransaction(null)}/>}
  {categoryForm && <Dialog title={categoryToEdit ? 'Edit category' : 'Add category'} close={()=>{if (!categoryBusy) setCategoryForm(null)}}>
    <form className="stack" onSubmit={event=>{
      event.preventDefault()
      const data=values(event.currentTarget)
      saveCategory.mutate({name:data.name,category:categoryForm,trackEquipment:data.category_type==='equipment'})
    }}>
    <Field label="Category name"><input name="name" required maxLength={100} defaultValue={categoryToEdit?.name}/></Field>
    <Field label="Category type"><select name="category_type" aria-label="Category type"
      value={categoryToEdit ? (trackedCategories.has(categoryToEdit.id) ? 'equipment' : 'supplies') : undefined}
      disabled={categoryBusy || setTracking.isPending}
      onChange={event=>{if (categoryToEdit) setTracking.mutate({category:categoryToEdit.id,enabled:event.target.value==='equipment'})}}>
      <option value="supplies">Office supplies</option><option value="equipment">Office equipment</option>
    </select></Field>
    {categoryHasSupplies && <p className="muted">Move the supplies to another category before removing this category.</p>}
    <ErrorText issue={saveCategory.error || removeCategory.error || setTracking.error}/>
    <div className="dialog-actions">
      {categoryToEdit && <Button variant="danger" disabled={categoryBusy || Boolean(categoryHasSupplies)} onClick={()=>confirm({
        title:'Remove category?',detail:<>Remove the empty category <strong>{categoryToEdit.name}</strong> from Inventory.</>,
        action:'Remove category',danger:true,onConfirm:()=>removeCategory.mutate(categoryToEdit),
      })}>Remove category</Button>}
      <Button variant="primary" type="submit" disabled={categoryBusy}>Save category</Button>
    </div>
  </form></Dialog>}
  {deleting && <Dialog title="Delete supply?" close={()=>{if (!deleteSupply.isPending) setDeleting(null)}}>
    <div className="stack">
      <p>Delete <strong>{deleting.name}</strong> from Inventory?</p>
      <ErrorText issue={deleteSupply.error}/>
      <div className="dialog-actions">
        <Button disabled={deleteSupply.isPending} onClick={()=>setDeleting(null)}>Cancel</Button>
        <Button variant="danger" disabled={deleteSupply.isPending} onClick={()=>deleteSupply.mutate(deleting)}>Delete supply</Button>
      </div>
    </div>
  </Dialog>}
  {equipmentItem && <EquipmentDialog item={equipmentItem} editable={editable} canAdd={trackedCategories.has(equipmentItem.category_id)}
    units={activeUnits.get(equipmentItem.id) ?? []} loading={equipment.isPending}
    issue={equipment.error} close={()=>setEquipmentItem(null)}/>}
  {editing && <Dialog title={editing==='new' ? (equipmentForm ? 'Add equipment' : 'Add supply') : 'Edit item'} close={()=>setEditing(null)}><form className="form-grid" onSubmit={event=>{event.preventDefault();saveItem.mutate(values(event.currentTarget))}}>
    <Field label="Item name" wide><input name="name" required maxLength={160} defaultValue={editing==='new' ? '' : editing.name}/></Field>
    <Field label="Category" wide><select name="category" aria-label="Category" required value={formCategory} onChange={event=>setFormCategory(event.target.value)}>{categories.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    {equipmentForm ? <><input type="hidden" name="quantity" value={editing==='new' ? 1 : editing.quantity}/>
      <input type="hidden" name="unit" value={editing==='new' ? 'unit' : editing.unit}/></> : <>
      <Field label={editing==='new' ? "Initial quantity" : "Current quantity (use stock transactions to change)"}><input readOnly={editing!=='new'} name="quantity" type="number" min="0" max="9999999999.99" step="0.01" required defaultValue={editing==='new' ? 0 : editing.quantity}/></Field>
      <Field label="Unit"><input name="unit" required maxLength={40} placeholder="e.g. reams" defaultValue={editing==='new' ? '' : editing.unit}/></Field>
      <Field label="Reorder threshold (optional)" wide><input name="reorder_threshold" type="number" min="0" max="9999999999.99" step="0.01"
        defaultValue={editing==='new' ? '' : editing.reorder_threshold ?? ''}/></Field>
      <p className="muted wide">This supply appears in Reorder needed when its quantity reaches or falls below the threshold. Leave blank to turn off reorder tracking.</p>
    </>}
    {equipmentForm && editing==='new' && <>
      <Field label="Serial number (optional)"><input name="serial" maxLength={120}/></Field>
      <Field label="Assigned to"><select name="assignee" aria-label="Assigned to"><option value="">Unassigned</option>
        {people.data?.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}
      </select></Field>
    </>}
    <Field label="Description" wide><textarea name="description" rows={3} maxLength={2000} defaultValue={editing==='new' ? '' : editing.description}/></Field>
    <Field label="Remarks" wide><input name="remarks" maxLength={300} defaultValue={editing==='new' ? '' : editing.remarks}/></Field>
    <ErrorText issue={saveItem.error || (equipmentForm && editing==='new' && people.error)}/><div className="dialog-actions wide">
      <Button variant="primary" type="submit" disabled={saveItem.isPending || Boolean(equipmentForm && editing==='new' && !people.isSuccess)}>Save item</Button></div>
  </form></Dialog>}
  </div>
}

function EquipmentDialog({item,editable,canAdd,units,loading,issue,close}:{
  item:Supply;editable:boolean;canAdd:boolean;units:Equipment[];loading:boolean;issue:unknown;close:()=>void
}) {
  const confirm=useConfirmation()
  const people=useDirectory()
  const [editing,setEditing]=useState<Equipment|'new'|null>(null)
  const [maintenanceId,setMaintenanceId]=useState<string|null>(null)
  const maintenanceUnit=units.find(record=>record.id===maintenanceId)
  const unit=editing==='new' ? null : editing
  const save=useAction((data:Record<string,string>)=>rpc('save_inventory_equipment',{
    target:unit?.id ?? null,item:item.id,serial:data.serial,assignee:data.assignee || null,
    expected_updated_at:unit?.updated_at ?? null,
  }),[keys[2],keys[4]],()=>setEditing(null))
  const returnUnit=useAction((record:Equipment)=>rpc('return_inventory_equipment',{
    target:record.id,expected_updated_at:record.updated_at,
  }),[keys[2],keys[4]],()=>{if (units.length===1) close()})
  const names=new Map(people.data?.map(person=>[person.id,person.full_name]))
  function openForm(record:Equipment|'new') {
    save.reset()
    setEditing(record)
  }
  return <Dialog title={`${item.name} equipment`} close={()=>{if (!save.isPending && !returnUnit.isPending) close()}}>
    {maintenanceUnit ? <div className="stack"><Button size="small" onClick={()=>setMaintenanceId(null)}>Back to equipment</Button><EquipmentMaintenance key={maintenanceUnit.id} unit={maintenanceUnit} editable={editable}/></div> : editing ? <form className="stack" onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget))}}>
      <Field label="Serial number (optional)"><input name="serial" maxLength={120} defaultValue={unit?.serial_number ?? ''}/></Field>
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
      <ErrorText issue={issue || people.error || returnUnit.error}/>
      {loading || people.isPending ? <Busy/> : !issue && (units.length ? <ul className="simple-list">{units.map(record=><li key={record.id}>
        <div><strong>{record.serial_number || 'No serial number'}</strong><small>{record.assigned_to ? names.get(record.assigned_to) ?? 'Employee unavailable' : 'Unassigned'}</small><EquipmentCondition unit={record}/></div>
        <div className="actions">
          <Button size="small" onClick={()=>setMaintenanceId(record.id)}>Maintenance &amp; history</Button>
          {editable && <>
          <Button size="small" disabled={returnUnit.isPending} onClick={()=>openForm(record)}>{record.assigned_to ? 'Reassign' : 'Assign'}</Button>
          <Button size="small" disabled={returnUnit.isPending} onClick={()=>confirm({
            title:'Return equipment?',detail:<>Mark <strong>{item.name}{record.serial_number && ` (${record.serial_number})`}</strong> as returned and move it to the Equipment archive.</>,
            action:'Return equipment',onConfirm:()=>returnUnit.mutate(record),
          })}>Return</Button>
        </>} </div>
      </li>)}</ul> : <Empty title="No equipment registered"/>)}
      {editable && canAdd && <div className="actions"><Button variant="primary" onClick={()=>openForm('new')}><Plus size={16}/> Register equipment</Button></div>}
    </div>}
  </Dialog>
}

