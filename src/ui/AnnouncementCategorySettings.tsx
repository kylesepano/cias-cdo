import { Megaphone, Plus } from 'lucide-react'
import { useState } from 'react'
import { announcementCategoryKeys, useAnnouncementCategories, type AnnouncementCategory } from '../announcement-categories'
import { rpc, useAction, values } from '../data'
import { Busy, Button, Card, Dialog, Empty, ErrorText, Field } from './controls'

type CategoryChange={target:string|null;label:string;enabled:boolean;expected_updated_at:string|null}
const saveCategory=(change:CategoryChange)=>rpc('save_announcement_category',change)

export function AnnouncementCategorySettings() {
  const categories=useAnnouncementCategories()
  const [editing,setEditing]=useState<AnnouncementCategory|'new'|null>(null)
  const [notice,setNotice]=useState('')
  const change=useAction(async (category:AnnouncementCategory)=>{
    await saveCategory({target:category.id,label:category.name,enabled:!category.active,expected_updated_at:category.updated_at})
    setNotice(category.name+(category.active ? ' archived.' : ' restored.'))
  },announcementCategoryKeys)
  return <>
    <Card title="Announcement categories" icon={Megaphone} description="Archived categories stay available in notice history."
      action={<Button size="small" onClick={()=>{setNotice('');setEditing('new')}}><Plus size={16}/> Add category</Button>}>
      {notice && <p role="status">{notice}</p>}
      <ErrorText issue={categories.error || change.error}/>
      {categories.isPending ? <Busy/> : categories.data?.length ? <div className="record-list">
        {categories.data.map(category=><div className="record-row" key={category.id}>
          <div><strong>{category.name}</strong><small>{category.active ? 'Active' : 'Archived'}</small></div>
          <div className="actions">
            <Button size="small" aria-label={'Rename '+category.name} onClick={()=>{setNotice('');change.reset();setEditing(category)}}>Rename</Button>
            <Button size="small" variant="ghost" disabled={change.isPending}
              aria-label={(category.active ? 'Archive ' : 'Restore ')+category.name}
              onClick={()=>{setNotice('');change.mutate(category)}}>{category.active ? 'Archive' : 'Restore'}</Button>
          </div>
        </div>)}
      </div> : !categories.error && <Empty title="No announcement categories"/>}
    </Card>
    {editing && <CategoryEditor category={editing==='new' ? null : editing} close={()=>setEditing(null)} saved={setNotice}/>}
  </>
}

function CategoryEditor({category,close,saved}:{category:AnnouncementCategory|null;close:()=>void;saved:(message:string)=>void}) {
  const save=useAction(async (name:string)=>{
    await saveCategory({target:category?.id ?? null,label:name,enabled:category?.active ?? true,
      expected_updated_at:category?.updated_at ?? null})
    saved(category ? 'Category saved.' : 'Category added.')
  },announcementCategoryKeys,close)
  return <Dialog title={category ? 'Rename announcement category' : 'Add announcement category'} close={close}>
    <form className="stack" onSubmit={event=>{
      event.preventDefault()
      if (!save.isPending) save.mutate(values(event.currentTarget).name.trim())
    }}>
      <Field label="Category name"><input name="name" defaultValue={category?.name} required maxLength={80}/></Field>
      <ErrorText issue={save.error}/>
      <div className="dialog-actions"><Button type="submit" variant="primary" disabled={save.isPending}>Save category</Button></div>
    </form>
  </Dialog>
}
