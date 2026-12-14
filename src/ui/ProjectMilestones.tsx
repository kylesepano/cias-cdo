import { Flag, Plus } from 'lucide-react'
import { useState } from 'react'
import { now, pretty, rpc, useAction, values } from '../data'
import type { Milestone } from '../project-milestones'
import { Button, Card, Dialog, Empty, ErrorText, Field } from './controls'

export function MilestoneStatus({item}:{item:Milestone}) {
  const status = item.completed_at ? 'Completed' : item.due_on<now().toISODate()! ? 'Overdue' : 'Upcoming'
  return <span className={'badge '+(status==='Completed' ? 'completed' : status==='Overdue' ? 'declined' : '')}>{status}</span>
}

export function ProjectMilestones({items,editable,open,add,className} : {
  items: Milestone[]; editable: boolean; open:(id:string)=>void; add:()=>void; className?:string
}) {
  return <Card title="Milestones" icon={Flag} className={className}
    action={editable && <Button onClick={add}><Plus size={16}/> New milestone</Button>}>
    {items.length ? <ul className="simple-list">{items.map(item=><li key={item.id}>
      <div><Button variant="ghost" onClick={()=>open(item.id)}>{item.title}</Button><small>Target {pretty(item.due_on)}</small></div>
      <MilestoneStatus item={item}/>
    </li>)}</ul> : <Empty title="No milestones yet" icon={Flag}/>}
  </Card>
}

export function MilestoneDialog({projectId,item,editable,close,audit=false}:{
  projectId:string; item:Milestone|null; editable:boolean; close:()=>void; audit?:boolean
}) {
  const [confirmRemove,setConfirmRemove] = useState(false)
  const save = useAction((data: {title:string;description:string;due_on:string;completed:boolean;remove?:boolean}) =>
    rpc(audit ? 'save_audit_milestone' : 'save_project_milestone',{
      [audit ? 'engagement' : 'project']:projectId,target:item?.id ?? null,expected_updated_at:item?.updated_at ?? null,
      milestone_title:data.title,milestone_description:data.description,due_date:data.due_on,
      completed:data.completed,remove:data.remove ?? false,
    }),[audit ? 'audit_milestones' : 'project_milestones'],close)
  return <Dialog title={item?.title ?? 'New milestone'} close={()=>{if (!save.isPending) close()}}>
    {item && <div className="actions"><MilestoneStatus item={item}/>{item.completed_at && <small>Completed {pretty(item.completed_at)}</small>}</div>}
    {editable ? <form className="form-grid" onSubmit={event=>{
      event.preventDefault()
      const data=values(event.currentTarget)
      save.mutate({title:data.title,description:data.description,due_on:data.due_on,completed:data.completed==='on'})
    }}>
      <Field label="Milestone title" wide><input name="title" required maxLength={160} defaultValue={item?.title}/></Field>
      <Field label="Target date" wide><input name="due_on" type="date" required defaultValue={item?.due_on}/></Field>
      <Field label="Description" wide><textarea name="description" rows={3} maxLength={4000} defaultValue={item?.description}/></Field>
      <label className="check wide"><input name="completed" type="checkbox" defaultChecked={!!item?.completed_at}/> Completed</label>
      <ErrorText issue={save.error}/>
      {confirmRemove && item ? <div className="dialog-actions wide">
        <span>Remove this milestone from the {audit ? 'engagement' : 'project'} and calendar?</span>
        <Button onClick={()=>setConfirmRemove(false)} disabled={save.isPending}>Keep milestone</Button>
        <Button variant="danger" disabled={save.isPending} onClick={()=>save.mutate({...item,completed:!!item.completed_at,remove:true})}>Confirm removal</Button>
      </div> : <div className="dialog-actions wide">
        {item && <Button variant="danger" onClick={()=>setConfirmRemove(true)} disabled={save.isPending}>Remove milestone</Button>}
        <Button variant="primary" type="submit" disabled={save.isPending}>Save milestone</Button>
      </div>}
    </form> : item && <div className="stack"><p>Target {pretty(item.due_on)}</p>{item.description && <p className="preserve">{item.description}</p>}</div>}
  </Dialog>
}
