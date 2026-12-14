import { rpc, useAction, values } from '../data'
import { taskTemplateKey } from '../task-templates'
import { Button, Dialog, ErrorText, Field } from './controls'

export function SaveTaskTemplate({taskId,close,saved}:{taskId:string;close:()=>void;saved:()=>void}) {
  const save=useAction((name:string)=>rpc('save_task_template',{source_task:taskId,template_name:name}),[taskTemplateKey],saved)
  return <Dialog title="Save task as template" close={()=>{if (!save.isPending) close()}}>
    <form className="stack" onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget).name)}}>
      <p className="muted">Save the title, description, priority, and time between the start and due dates as a private template.</p>
      <Field label="Template name"><input name="name" required maxLength={100}/></Field>
      <ErrorText issue={save.error}/>
      <div className="dialog-actions"><Button variant="primary" type="submit" disabled={save.isPending}>Save template</Button></div>
    </form>
  </Dialog>
}
