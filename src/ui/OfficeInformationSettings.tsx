import { useQuery } from '@tanstack/react-query'
import { Building2, Pencil } from 'lucide-react'
import { useState } from 'react'
import { db, rpc, unwrap, useAction, values } from '../data'
import { officeInformationKey, type OfficeInformation } from '../office-information'
import { Busy, Button, Card, Dialog, ErrorText, Field } from './controls'

type EditableOffice = OfficeInformation & { office_revision: number }

export function OfficeInformationSettings({userId}:{userId:string}) {
  const settings=useQuery({
    queryKey:[officeInformationKey,userId],
    queryFn:()=>unwrap<EditableOffice>(db.from('app_settings')
      .select('office_display_name,office_locality,office_revision').eq('id',true).single()),
  })
  const [editing,setEditing]=useState<EditableOffice|null>(null)
  const save=useAction((input:{fields:Record<string,string>; revision:number})=>rpc('save_office_information',{
    display_name:input.fields.display_name, locality:input.fields.locality, expected_revision:input.revision,
  }),[officeInformationKey,'activity_logs'],()=>setEditing(null))

  return <>
    <Card title="Office information" icon={Building2} description="Shown on the public calendar and sign-in page."
      action={<Button size="small" disabled={settings.isFetching} onClick={async ()=>{
        save.reset()
        const latest=await settings.refetch()
        if (latest.isSuccess) setEditing(latest.data)
      }}><Pencil size={15}/> Edit office information</Button>}>
      <ErrorText issue={settings.error}/>
      {settings.isPending && <Busy/>}
      {settings.data && <dl className="office-information-details">
        <div><dt>Office display name</dt><dd>{settings.data.office_display_name}</dd></div>
        <div><dt>Locality</dt><dd>{settings.data.office_locality}</dd></div>
      </dl>}
    </Card>
    {editing && <Dialog title="Edit office information" close={()=>setEditing(null)}>
      <form className="stack" onSubmit={event=>{
        event.preventDefault()
        if (!save.isPending) save.mutate({fields:values(event.currentTarget),revision:editing.office_revision})
      }}>
        <p className="muted">Both values are visible to signed-out visitors.</p>
        <Field label="Office display name"><input name="display_name" defaultValue={editing.office_display_name} required maxLength={100}/></Field>
        <Field label="Locality"><input name="locality" defaultValue={editing.office_locality} required maxLength={80}/></Field>
        <ErrorText issue={save.error}/>
        <div className="dialog-actions"><Button type="submit" variant="primary" disabled={save.isPending}>Save office information</Button></div>
      </form>
    </Dialog>}
  </>
}
