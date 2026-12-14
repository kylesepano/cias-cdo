import { useState } from 'react'
import { List, Plus } from 'lucide-react'
import { auditPhasesKey, useAuditPhases, type AuditPhase } from '../audit-phases'
import { rpc, useAction, values } from '../data'
import { Busy, Button, Card, Dialog, Empty, ErrorText, Field } from './controls'

function savePhase(phase:AuditPhase|null,name:string,position:number,enabled:boolean) {
  return rpc('save_audit_phase',{target:phase?.id ?? null,label:name,phase_order:position,enabled,expected_updated_at:phase?.updated_at ?? null})
}

export function AuditPhaseSettings() {
  const phases=useAuditPhases()
  const [editor,setEditor]=useState<AuditPhase|'new'|null>(null)
  const toggle=useAction((phase:AuditPhase)=>savePhase(phase,phase.name,phase.sort_order,!phase.active),[auditPhasesKey])
  return <>
    <Card title="Audit phases" icon={List} description="Configure the phase names and display order used by audit engagements."
      action={<Button onClick={()=>setEditor('new')}><Plus size={16}/> Add audit phase</Button>}>
      <ErrorText issue={phases.error || toggle.error}/>
      {phases.isPending ? <Busy/> : phases.isSuccess && (phases.data.length ? <div className="record-list">
        {phases.data.map(phase=><div key={phase.id} className="record-row">
          <div><strong>{phase.name}</strong><small>Order {phase.sort_order} / {phase.active ? 'Active' : 'Archived'}</small></div>
          <Button size="small" aria-label={'Edit '+phase.name} onClick={()=>setEditor(phase)}>Edit</Button>
          <Button size="small" disabled={toggle.isPending} aria-label={(phase.active ? 'Archive ' : 'Restore ')+phase.name}
            onClick={()=>toggle.mutate(phase)}>{phase.active ? 'Archive' : 'Restore'}</Button>
        </div>)}
      </div> : <Empty title="No audit phases configured"/>)}
    </Card>
    {editor && <PhaseEditor phase={editor==='new' ? null : editor} close={()=>setEditor(null)}/>}
  </>
}

function PhaseEditor({phase,close}:{phase:AuditPhase|null;close:()=>void}) {
  const save=useAction((data:Record<string,string>)=>savePhase(phase,data.name,Number(data.position),phase?.active ?? true),[auditPhasesKey],close)
  return <Dialog title={phase ? 'Edit audit phase' : 'Add audit phase'} close={()=>{if (!save.isPending) close()}}>
    <form className="stack" onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget))}}>
      <Field label="Phase name"><input name="name" required maxLength={80} defaultValue={phase?.name}/></Field>
      <Field label="Display order"><input name="position" type="number" required min={0} max={9999} defaultValue={phase?.sort_order ?? 100}/></Field>
      <ErrorText issue={save.error}/>
      <div className="dialog-actions"><Button type="submit" variant="primary" disabled={save.isPending}>Save audit phase</Button></div>
    </form>
  </Dialog>
}
