import { describe, expect, it } from 'vitest'
import { consumptionSummary, reorderSummary, type StockMovement, type SupplyRecord, type SupplyCategory } from '../src/inventory-summary'
const categories:SupplyCategory[]=[{id:'s',name:'Supplies',track_equipment:false},{id:'old',name:'Old category',track_equipment:false},{id:'e',name:'Equipment',track_equipment:true}]
const item=(overrides:Partial<SupplyRecord>={}):SupplyRecord=>({id:'ink',name:'Ink',category_id:'s',unit:'bottle',quantity:2,reorder_threshold:2,...overrides})
const movement=(kind:StockMovement['kind'],quantity:number,overrides:Partial<StockMovement>={}):StockMovement=>({id:'m',item_id:'ink',item_name:'Ink recorded',category_id:'s',category_name:'Supplies recorded',unit:'bottle',kind,quantity_change:quantity,created_at:'2026-12-21T00:00:00Z',...overrides})
describe('Monthly supply reporting',()=>{
  it('separates issued consumption, receipts, opening entries and signed corrections using exact hundredths',()=>{
    const rows=consumptionSummary([item()],categories,new Set(),[movement('opening',20),movement('in',5),movement('out',-.1),movement('out',-.2),movement('adjustment',-3),movement('adjustment',1)])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({issued:.3,received:5,opening:20,adjustments:-2,records:6,current:true})
  })
  it('includes unused current supplies and deleted historical supplies without mixing distinct units or recorded categories',()=>{
    const rows=consumptionSummary([item(),item({id:'unused',name:'Paper'})],categories,new Set(),[
      movement('out',-1),movement('out',-2,{unit:'pack'}),movement('out',-3,{category_id:'old'}),movement('out',-4,{item_id:'deleted'}),
    ])
    expect(rows).toHaveLength(5)
    expect(rows.find(row=>row.itemId==='unused')).toMatchObject({issued:0,records:0,current:true})
    expect(rows.find(row=>row.itemId==='deleted')).toMatchObject({issued:4,current:false})
    expect(rows.filter(row=>row.itemId==='ink').map(row=>row.issued).sort()).toEqual([1,2,3])
  })
  it('uses the most recently recorded snapshot name without depending on input order',()=>{
    const rows=consumptionSummary([],categories,new Set(),[movement('out',-1,{item_name:'New name',created_at:'2026-12-22T00:00:00Z'}),movement('out',-2,{item_name:'Earlier name'})])
    expect(rows[0].name).toBe('New name');expect(rows[0].issued).toBe(3)
  })
  it('does not count equipment as current supplies while retaining its prior supply history',()=>{
    const items=[item({id:'tracked',category_id:'e'}),item({id:'registered'})]
    expect(reorderSummary(items,categories,new Set(['registered']),[])).toEqual([])
    expect(consumptionSummary(items,categories,new Set(['registered']),[movement('out',-1,{item_id:'registered'})])[0]).toMatchObject({current:false,issued:1})
  })
  it('compares current stock and configured thresholds, including equality/zero, independently of monthly usage',()=>{
    const rows=reorderSummary([item(),item({id:'zero',quantity:0,reorder_threshold:0}),item({id:'unset',quantity:0,reorder_threshold:null})],categories,new Set(),[movement('out',-8),movement('adjustment',-100),movement('in',100)])
    expect(rows.find(row=>row.itemId==='ink')).toMatchObject({issued:8,gap:6,needsReorder:true})
    expect(rows.find(row=>row.itemId==='zero')?.needsReorder).toBe(true)
    expect(rows.find(row=>row.itemId==='unset')).toMatchObject({threshold:null,needsReorder:false})
  })
  it('matches current units without conversion and accumulates item usage across category changes',()=>{
    const row=reorderSummary([item({quantity:.1})],categories,new Set(),[movement('out',-.1),movement('out',-.2,{category_id:'old'}),movement('out',-10,{unit:'pack'})])[0]
    expect(row).toMatchObject({issued:.3,gap:.2})
  })
})
