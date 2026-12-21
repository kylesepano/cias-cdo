import { afterEach, describe, expect, it, vi } from 'vitest'
import Papa from 'papaparse'
import { downloadCsv } from '../src/data'

afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals()})

describe('CSV downloads',()=>{
  it('escapes formula-like text including multiline notes while preserving ordinary values and all rows',async()=>{
    vi.useFakeTimers()
    const link={href:'',download:'',click:vi.fn()}
    vi.stubGlobal('document',{createElement:vi.fn(()=>link)})
    let generated:Blob|undefined
    vi.spyOn(URL,'createObjectURL').mockImplementation(value=>{generated=value as Blob;return 'blob:csv-test'})
    const revoke=vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{})
    const inputs=['=SUM(1,2)\nMaintenance notes','+1\nSecond line','-1\nCorrection','@SUM(1)\nNote','\t=1\nNote','\r=1\nNote','Ordinary, quoted "note"\nSecond line']
    const rows=inputs.map((Notes,index)=>({Notes,Quantity:index,Empty:''}))
    downloadCsv(rows,'report.csv')
    expect(link.download).toBe('report.csv')
    expect(link.href).toBe('blob:csv-test')
    expect(link.click).toHaveBeenCalledOnce()
    const parsed=Papa.parse<{Notes:string;Quantity:string;Empty:string}>(await generated!.text(),{header:true}).data
    expect(parsed).toHaveLength(inputs.length)
    parsed.forEach((row,index)=>{
      expect(row.Notes).toBe((index<6 ? "'" : '')+inputs[index])
      expect(row.Quantity).toBe(String(index))
      expect(row.Empty).toBe('')
    })
    expect(rows[0].Notes).toBe(inputs[0])
    vi.advanceTimersByTime(1000)
    expect(revoke).toHaveBeenCalledWith('blob:csv-test')
  })
})
