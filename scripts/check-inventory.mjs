import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { build, preview } from 'vite'
import { localConfig } from './local-config.mjs'

// This gate intentionally supports local Supabase only; fixture tests and reset probes must never target hosted data.
const {status,service,client}=localConfig()
const ok=async q=>{const{data,error}=await q;if(error)throw new Error(error.message);return data}
await ok(service.from('inventory_equipment').select('condition,last_maintained_on,next_maintenance_on').limit(1))
await ok(service.from('inventory_movements').select('recipient_id,recipient_name').limit(1))
await ok(service.from('inventory_equipment_history').select('event_type').limit(1))
const root=await ok(service.from('profiles').select('id').eq('active',true).eq('must_change_password',false).eq('system_role','superadmin').single())
const {user}=await ok(service.auth.admin.getUserById(root.id))
const {properties}=await ok(service.auth.admin.generateLink({type:'magiclink',email:user.email}))
const control=client()
await ok(control.auth.verifyOtp({type:'magiclink',token_hash:properties.hashed_token}))
process.env.VITE_SUPABASE_URL=status.API_URL
process.env.VITE_SUPABASE_ANON_KEY=status.ANON_KEY
process.env.VITE_SUPABASE_PUBLISHABLE_KEY=status.ANON_KEY
const outDir=await mkdtemp(join(tmpdir(),'cias-inventory-'))
let server
try{
  await build({mode:'production',build:{outDir}})
  server=await preview({build:{outDir},preview:{host:'127.0.0.1',port:0,strictPort:true}})
  const address=server.httpServer.address()
  const app=`http://127.0.0.1:${address.port}`
  console.log(`Inventory acceptance uses a production build at ${app}; reset probes roll back.`)
  const suites=['inventory-acceptance','inventory-movements','equipment-maintenance','equipment-reports','supply-summary','supply-issuance']
  for(const name of suites){
    console.log(`\nRunning ${name}`)
    const child=spawn(process.execPath,[`tests/${name}.mjs`],{env:{...process.env,CIAS_APP_URL:app},stdio:'inherit'})
    const [code,signal]=await once(child,'exit')
    if(code!==0)throw new Error(`${name} failed (${signal ?? code}).`)
    if(!await ok(control.rpc('valid_session')))throw new Error('An acceptance suite revoked another superadmin session.')
  }
  console.log('\nPASS: six inventory suites against the production build; control superadmin session preserved. Hosted deployment remains unverified.')
}finally{
  await control.auth.signOut({scope:'local'})
  await server?.close()
  // Verify the exact generated directory before recursive removal on Windows.
  if(dirname(resolve(outDir))!==resolve(tmpdir()) || !basename(outDir).startsWith('cias-inventory-'))throw new Error('Unexpected temporary build directory; cleanup stopped.')
  await rm(outDir,{recursive:true,force:true})
}
