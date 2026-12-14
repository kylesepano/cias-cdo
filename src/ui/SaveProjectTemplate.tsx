import { rpc, useAction, values } from '../data'
import { Button, Dialog, ErrorText, Field } from './controls'

export function SaveProjectTemplate({projectId,close,saved}:{projectId:string;close:()=>void;saved:()=>void}) {
  const save=useAction((name:string)=>rpc('save_project_template',{project:projectId,template_name:name}),['project-templates'],saved)
  return <Dialog title="Save project as template" close={close}>
    <form className="stack" onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget).name)}}>
      <p className="muted">Save the project description, activity details you can open, milestones, and links between included activities. This template is private to your account.</p>
      <Field label="Template name"><input name="name" required maxLength={100}/></Field>
      <ErrorText issue={save.error}/>
      <div className="dialog-actions"><Button type="submit" variant="primary" disabled={save.isPending}>Save template</Button></div>
    </form>
  </Dialog>
}
