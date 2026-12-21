export type SupplyRecord={id:string;category_id:string;name:string;unit:string;quantity:number;reorder_threshold:number|null}
export type SupplyCategory={id:string;name:string;track_equipment:boolean}
export type StockMovement={id:string;item_id:string;item_name:string;category_id:string;category_name:string;unit:string;kind:'opening'|'in'|'out'|'adjustment';quantity_change:number;created_at:string}
export type ConsumptionRow={key:string;itemId:string;name:string;categoryId:string;categoryName:string;unit:string;opening:number;received:number;issued:number;adjustments:number;records:number;current:boolean}
export type PlanningRow={itemId:string;name:string;categoryId:string;categoryName:string;unit:string;quantity:number;threshold:number|null;issued:number;gap:number;needsReorder:boolean}
const cents=(value:number)=>Math.round(Number(value)*100)
const key=(item:string,category:string,unit:string)=>JSON.stringify([item,category,unit])

export function currentSupplies(items:SupplyRecord[],categories:SupplyCategory[],equipmentItems:ReadonlySet<string>) {
  const supplyCategories=new Set(categories.filter(category=>!category.track_equipment).map(category=>category.id))
  return items.filter(item=>supplyCategories.has(item.category_id) && !equipmentItems.has(item.id))
}

export function consumptionSummary(items:SupplyRecord[],categories:SupplyCategory[],equipmentItems:ReadonlySet<string>,movements:StockMovement[]):ConsumptionRow[] {
  const categoryNames=new Map(categories.map(category=>[category.id,category.name]))
  const rows=new Map<string,ConsumptionRow & {latest:string}>()
  for(const item of currentSupplies(items,categories,equipmentItems)) {
    const id=key(item.id,item.category_id,item.unit)
    rows.set(id,{key:id,itemId:item.id,name:item.name,categoryId:item.category_id,categoryName:categoryNames.get(item.category_id)!,unit:item.unit,opening:0,received:0,issued:0,adjustments:0,records:0,current:true,latest:''})
  }
  for(const movement of movements) {
    const id=key(movement.item_id,movement.category_id,movement.unit)
    const row=rows.get(id) ?? {key:id,itemId:movement.item_id,name:movement.item_name,categoryId:movement.category_id,categoryName:movement.category_name,unit:movement.unit,opening:0,received:0,issued:0,adjustments:0,records:0,current:false,latest:''}
    if(movement.created_at>=row.latest){row.name=movement.item_name;row.categoryName=movement.category_name;row.latest=movement.created_at}
    row.records++
    // Accumulate integer hundredths; avoid decimal drift across many transactions.
    const amount=cents(movement.quantity_change)
    if(movement.kind==='opening')row.opening+=amount
    else if(movement.kind==='in')row.received+=amount
    else if(movement.kind==='out')row.issued-=amount
    else if(movement.kind==='adjustment')row.adjustments+=amount
    rows.set(id,row)
  }
  return [...rows.values()].map(({latest:_,...row})=>({...row,opening:row.opening/100,received:row.received/100,issued:row.issued/100,adjustments:row.adjustments/100})).sort((a,b)=>a.name.localeCompare(b.name)||a.categoryName.localeCompare(b.categoryName)||a.unit.localeCompare(b.unit)||a.key.localeCompare(b.key))
}

export function reorderSummary(items:SupplyRecord[],categories:SupplyCategory[],equipmentItems:ReadonlySet<string>,movements:StockMovement[]):PlanningRow[] {
  const categoryNames=new Map(categories.map(category=>[category.id,category.name]))
  const usage=new Map<string,number>()
  for(const movement of movements)if(movement.kind==='out') {
    const id=JSON.stringify([movement.item_id,movement.unit])
    usage.set(id,(usage.get(id) ?? 0)-cents(movement.quantity_change))
  }
  return currentSupplies(items,categories,equipmentItems).map(item=>{
    const issued=usage.get(JSON.stringify([item.id,item.unit])) ?? 0
    const quantity=cents(item.quantity)
    return {itemId:item.id,name:item.name,categoryId:item.category_id,categoryName:categoryNames.get(item.category_id)!,unit:item.unit,quantity:quantity/100,
      threshold:item.reorder_threshold==null ? null : cents(item.reorder_threshold)/100,issued:issued/100,gap:Math.max(0,issued-quantity)/100,
      needsReorder:item.reorder_threshold!=null && quantity<=cents(item.reorder_threshold)}
  }).sort((a,b)=>Number(b.needsReorder)-Number(a.needsReorder)||a.name.localeCompare(b.name)||a.itemId.localeCompare(b.itemId))
}
