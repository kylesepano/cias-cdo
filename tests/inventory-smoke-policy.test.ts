import { describe, expect, it } from 'vitest'
import { allowedInventorySmokeRequest, smokeOrigin } from '../scripts/inventory-smoke-policy.mjs'
const app='https://approved.example',supabase='https://approved.supabase.co'
const allow=(method:string,path:string,body?:unknown,loginUsed=false)=>allowedInventorySmokeRequest({url:supabase+path,method,body,app,supabase,loginUsed})
describe('Hosted inventory smoke safeguards',()=>{
  it('requires explicit bare HTTPS or loopback origins without credentials or paths',()=>{
    expect(smokeOrigin(app,'app')).toEqual({origin:app,local:false})
    expect(smokeOrigin('http://127.0.0.1:5182','app').local).toBe(true)
    for(const value of ['',app+'/inventory','http://untrusted.example','https://user:password@approved.example'])expect(()=>smokeOrigin(value,'app')).toThrow()
  })
  it('allows reads only to the configured app and backend',()=>{
    expect(allow('GET','/rest/v1/inventory_items')).toBe(true)
    expect(allow('HEAD','/rest/v1/inventory_items')).toBe(true)
    expect(allow('OPTIONS','/functions/v1/accounts')).toBe(true)
    expect(allowedInventorySmokeRequest({url:'https://untrusted.example',method:'GET',app,supabase})).toBe(false)
    expect(allowedInventorySmokeRequest({url:app+'/api',method:'POST',app,supabase})).toBe(false)
  })
  it('permits a single username login and only named read RPCs',()=>{
    expect(allow('POST','/functions/v1/accounts',{action:'login'})).toBe(true)
    expect(allow('POST','/functions/v1/accounts',{action:'login'},true)).toBe(false)
    for(const action of ['create','password','list','revoke'])expect(allow('POST','/functions/v1/accounts',{action})).toBe(false)
    for(const name of ['directory','public_office_information','public_calendar_events'])expect(allow('POST','/rest/v1/rpc/'+name)).toBe(true)
  })
  it('blocks every business write, reset, and browser logout route',()=>{
    for(const method of ['POST','PUT','PATCH','DELETE'])expect(allow(method,'/rest/v1/inventory_items')).toBe(false)
    for(const name of ['reset_workspace_data','record_inventory_movement','save_inventory_item','return_inventory_equipment','record_equipment_maintenance','mark_notifications'])expect(allow('POST','/rest/v1/rpc/'+name)).toBe(false)
    expect(allow('POST','/auth/v1/logout?scope=global')).toBe(false)
    expect(allow('POST','/auth/v1/token?grant_type=password')).toBe(false)
  })
})
