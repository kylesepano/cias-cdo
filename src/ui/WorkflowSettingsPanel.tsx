import { Settings2 } from 'lucide-react'
import { rpc, useAction, values } from '../data'
import { projectStages, taskStages, useWorkflowSettings, workflowName, type WorkflowSettings } from '../workflows'
import { Busy, Button, Card, ErrorText, Field } from './controls'

export function WorkflowSettingsPanel() {
  const settings=useWorkflowSettings()
  return <Card title="Project and task workflows" icon={Settings2}
    description="Set the stage names employees see and the starting stage for new tasks.">
    {settings.isPending && <Busy/>}
    <ErrorText issue={settings.error}/>
    {settings.data && <WorkflowForm settings={settings.data}/>}
  </Card>
}

function WorkflowForm({settings}:{settings:WorkflowSettings}) {
  const save=useAction((data:Record<string,string>)=>rpc('save_workflow_settings',{
    task_names:Object.fromEntries(taskStages.map(stage=>[stage,data['task-'+stage].trim()])),
    project_names:Object.fromEntries(projectStages.map(stage=>[stage,data['project-'+stage].trim()])),
    initial_status:data.initial,expected_updated_at:settings.updated_at,
  }),['workflow-settings'])
  return <form className="stack" key={settings.updated_at} onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget))}}>
    <div className="form-grid">
      <Field label="Starting stage for new tasks" wide><select name="initial" defaultValue={settings.initial_task_status}>
        {['todo','assigned'].map(stage=><option key={stage} value={stage}>{workflowName('task',stage,settings)}</option>)}
      </select></Field>
      <fieldset className="stack"><legend>Task stage names</legend>
        {taskStages.map(stage=><Field key={stage} label={workflowName('task',stage)}>
          <input name={'task-'+stage} required maxLength={40} defaultValue={workflowName('task',stage,settings)}/>
        </Field>)}
      </fieldset>
      <fieldset className="stack"><legend>Project stage names</legend>
        {projectStages.map(stage=><Field key={stage} label={workflowName('project',stage)}>
          <input name={'project-'+stage} required maxLength={40} defaultValue={workflowName('project',stage,settings)}/>
        </Field>)}
      </fieldset>
    </div>
    <ErrorText issue={save.error}/>
    <div className="actions"><Button variant="primary" type="submit" disabled={save.isPending}>Save workflow settings</Button>
      {save.isSuccess && <span role="status">Workflow settings saved.</span>}</div>
  </form>
}
