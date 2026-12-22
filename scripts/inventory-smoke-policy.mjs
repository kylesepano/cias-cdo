export function smokeOrigin(raw,label){
  if(!raw)throw new Error(`Set ${label} to the approved origin.`)
  const url=new URL(raw)
  const local=url.protocol==='http:' && url.hostname==='127.0.0.1'
  if(!(local || url.protocol==='https:') || url.href!==url.origin+'/')throw new Error(`${label} must be a bare HTTPS or loopback origin.`)
  return {origin:url.origin,local}
}
const readRPCs=new Set(['public_office_information','public_calendar_events','directory'])
export function allowedInventorySmokeRequest({url,method,body,app,supabase,loginUsed=false}){
  const target=new URL(url)
  if(target.origin!==app && target.origin!==supabase)return false
  if(['GET','HEAD','OPTIONS'].includes(method))return true
  if(target.origin!==supabase || method!=='POST')return false
  if(target.pathname==='/functions/v1/accounts')return !loginUsed && body?.action==='login'
  if(target.pathname.startsWith('/rest/v1/rpc/'))return readRPCs.has(target.pathname.slice('/rest/v1/rpc/'.length))
  return false
}
