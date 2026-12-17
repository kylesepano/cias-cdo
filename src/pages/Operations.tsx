import { useQuery } from '@tanstack/react-query'
import { Bell, CalendarDays, Check, Download, FileText, Palette, Pencil, Plus, Search, Settings2, Shield, UsersRound } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { calendarDateFilter } from '../calendar-range'
import { account,can,capabilities,day,db,downloadCsv,now,pretty,rpc,unwrap,useAction,useDirectory,values,type Alert,type Profile } from '../data'
import { Avatar,Busy,Button,Card,Dialog,Empty,ErrorText,Field,PageTitle,Status } from '../ui/controls'
import { useConfirmation } from '../ui/Confirmation'
import { WorkspaceDataReset } from '../ui/WorkspaceDataReset'
import { PaginatedRows } from '../ui/Pagination'
import { NotificationList } from '../ui/NotificationList'
import { NotificationPreferences } from '../ui/NotificationPreferences'
import { useUnreadNotificationCount } from '../notification-data'
import { canManageAnnouncementCategories } from '../announcement-categories'
import { WorkflowSettingsPanel } from '../ui/WorkflowSettingsPanel'
import { AuditPhaseSettings } from '../ui/AuditPhaseSettings'
import { AnnouncementCategorySettings } from '../ui/AnnouncementCategorySettings'
import { useCategories } from '../calendar-data'
import { periodLabel,reportStatusNames,type ApprovedTask,type ReportPeriod,type ReportRow,type SavedAccomplishment } from '../accomplishments'
import AccomplishmentEditor from './AccomplishmentEditor'
import { AccomplishmentReviewQueue } from '../ui/AccomplishmentReviewQueue'
import { PersonalSessions } from '../ui/PersonalSessions'
import { PersonalAccountActivity } from '../ui/PersonalAccountActivity'
import { AdministrationHealth } from '../ui/AdministrationHealth'
import { AdministrationActivityLog } from '../ui/AdministrationActivityLog'
import { OfficeInformationSettings } from '../ui/OfficeInformationSettings'
import { useTheme, type InterfaceDensity, type ThemePreference } from '../theme'

export { Employees } from './Employees'

export function Notifications() {
  const [module,setModule]=useState(''), [unreadOnly,setUnreadOnly]=useState(false), [visible,setVisible]=useState(30)
  const filters:Record<string,string>={calendar:'href.like./?event=*,href.like./calendar*,href.like./events*',
    tasks:'href.like./tasks*,href.like./projects*', messages:'href.like./messages*', announcements:'href.like./announcements*',
    leave:'href.like./leave*',reports:'href.like./reports*'}
  const alerts=useQuery({queryKey:['notifications','history',module,unreadOnly,visible],queryFn:()=>{
    const query=db.from('notifications').select('*').order('created_at',{ascending:false}).order('id').limit(visible+1)
    if (module) query.or(filters[module])
    if (unreadOnly) query.is('read_at',null)
    return unwrap<Alert[]>(query)
  }})
  const count=useUnreadNotificationCount()
  const mark=useAction(()=>rpc('mark_notifications'),['notifications'])
  return <div className="notifications-page"><PageTitle title="Notifications" icon={Bell} description="Invitations, approvals, assignments, and office updates.">
    <Button asChild><Link to="/settings"><Settings2 size={16}/> Notification preferences</Link></Button>
    <Button onClick={()=>mark.mutate()} disabled={mark.isPending || !count.data}><Check size={16}/> Mark all as read</Button>
  </PageTitle><Card className="notification-card"><ErrorText issue={alerts.error || count.error || mark.error}/>
    <div className="work-filters">
      <select aria-label="Notification module" value={module} onChange={event=>{setModule(event.target.value);setVisible(30)}}>
        <option value="">All modules</option>
        {Object.keys(filters).map(option=><option key={option} value={option}>{option[0].toUpperCase()+option.slice(1)}</option>)}
      </select>
      <label className="check"><input type="checkbox" checked={unreadOnly} onChange={event=>{setUnreadOnly(event.target.checked);setVisible(30)}}/> Unread only</label>
    </div>
    <NotificationList items={alerts.data?.slice(0,visible)} loading={alerts.isPending}/>
    {(alerts.data?.length ?? 0)>visible && <Button onClick={()=>setVisible(visible+30)}>Load more notifications</Button>}
  </Card></div>
}

export function Reports({user}:{user:Profile}) {
  const [params]=useSearchParams()
  const linked=calendarDateFilter(params.get('from'),params.get('through'))
  const ownerLink=params.get('own_report')==='1' && !!linked
  return <ReportsWorkspace key={ownerLink ? linked.first+'|'+linked.last : 'reports'} user={user} ownerLink={ownerLink}/>
}

function ReportsWorkspace({user,ownerLink}:{user:Profile;ownerLink:boolean}) {
  const confirm=useConfirmation()
  const [params]=useSearchParams()
  const [period,setPeriod]=useState<ReportPeriod>(()=>{
    const linked=calendarDateFilter(params.get('from'),params.get('through'))
    return linked && !params.has('review') ? {from_date:linked.first,to_date:linked.last} :
      {from_date:now().startOf('month').toISODate()!,to_date:now().endOf('month').toISODate()!}
  })
  const [dirty,setDirty]=useState(false)
  const [openingSaved,setOpeningSaved]=useState(ownerLink)
  const [error,setError]=useState('')
  const saved=useQuery({queryKey:['accomplishment-periods',user.id],queryFn:()=>unwrap<Pick<SavedAccomplishment,'period_start'|'period_end'|'status'>[]>(
    db.from('accomplishment_report_drafts').select('period_start,period_end,status').eq('owner_id',user.id)
      .order('period_start',{ascending:false}).limit(100),
  )})
  const key=period.from_date+'|'+period.to_date
  function openPeriod(next:ReportPeriod) {
    const start=day(next.from_date),end=day(next.to_date)
    const span=end.diff(start,'days').days
    if (!start.isValid || !end.isValid || span<0 || span>365) {
      setError('Choose a valid period of up to one year.')
      return
    }
    setError('')
    if (next.from_date+'|'+next.to_date===key) return
    const switchPeriod=()=>{
      setOpeningSaved(false)
      setPeriod(next)
    }
    if (dirty) confirm({title:'Discard unsaved changes?',detail:'Open the selected reporting period and discard changes to the current draft.',
      action:'Discard and switch',danger:true,onConfirm:switchPeriod})
    else switchPeriod()
  }
  return <><PageTitle title="Reports" icon={FileText} description="Prepare and export your accomplishment reports."/>
    <div className="stack">
      {can(user,'reports:view') ? <AccomplishmentReviewQueue user={user}/> : params.has('review') &&
        <Card><Empty title="Report unavailable"/></Card>}
      <Card title="Reporting period" icon={CalendarDays}>
        <form className="report-filters" key={key} onSubmit={event=>{
          event.preventDefault()
          const dates=values(event.currentTarget)
          openPeriod({from_date:dates.from_date,to_date:dates.to_date})
        }}>
          <Field label="From"><input type="date" name="from_date" defaultValue={period.from_date} required/></Field>
          <Field label="Through"><input type="date" name="to_date" defaultValue={period.to_date} required/></Field>
          <Button type="submit">Apply dates</Button>
        </form>
        {!!saved.data?.length && <div className="compact-form"><Field label="Saved reports">
          <select value={saved.data.some(record=>record.period_start+'|'+record.period_end===key) ? key : ''} onChange={event=>{
            const [from_date,to_date]=event.target.value.split('|')
            if (from_date && to_date) openPeriod({from_date,to_date})
          }}>
            <option value="">Choose a saved period</option>
            {saved.data.map(row=><option key={row.period_start+'|'+row.period_end} value={row.period_start+'|'+row.period_end}>
              {periodLabel({from_date:row.period_start,to_date:row.period_end})} · {reportStatusNames[row.status]}
            </option>)}
          </select>
        </Field></div>}
        {error && <p role="alert" className="error">{error}</p>}
        <ErrorText issue={saved.error}/>
      </Card>
      <AccomplishmentEditor key={user.id+'|'+key} user={user} period={period} onDirty={setDirty} savedOnly={openingSaved}/>
      {can(user,'reports:view') && <OfficeReports user={user} range={period}/>}
    </div>
  </>
}

function OfficeReports({user,range}:{user:Profile;range:ReportPeriod}) {
  const [person,setPerson]=useState(user.id)
  const people=useDirectory()
  const report=useQuery({queryKey:['reports',range],queryFn:()=>rpc<ReportRow[]>('office_report',range)})
  const draft=useQuery({queryKey:['reports','draft',person,range],queryFn:()=>rpc<ApprovedTask[]>('accomplishment_draft',{staff_id:person,...range})})
  return <><Card title="Office report" icon={FileText} description="Assignments, approved leave, and engagement records by date."
    action={<Button onClick={()=>downloadCsv(report.data || [],'cias-report.csv')} disabled={!report.data?.length}><Download size={17}/> Export CSV</Button>}>
    <ErrorText issue={report.error}/>{report.isPending ? <Busy/> : report.data?.length ? <PaginatedRows key={range.from_date+'|'+range.to_date} rows={report.data} label="Office report">{rows=><div className="table-wrap"><table><thead><tr><th>Type</th><th>Record</th><th>Date</th><th>Status</th></tr></thead>
      <tbody>{rows.map((row,i)=><tr key={i}><td>{row.kind}</td><td>{row.reference}</td><td>{pretty(row.record_date)}</td><td><Status status={row.status}/></td></tr>)}</tbody></table></div>}</PaginatedRows> : <Empty title="No records in this period"/>}
  </Card>
  <Card title="Employee task records" icon={UsersRound} description="Approved tasks you have permission to see in the selected period."
    action={<Button size="small" disabled={!draft.data?.length} onClick={()=>downloadCsv((draft.data || []).map(row=>({
      draft_status:'Draft for review',employee:people.data?.find(entry=>entry.id===person)?.full_name,...row,
    })),'cias-accomplishment-draft.csv')}><Download size={15}/> Export CSV</Button>}>
    <div className="compact-form"><Field label="Employee"><select value={person} onChange={e=>setPerson(e.target.value)}>
      {(people.data || [user]).map(employee=><option key={employee.id} value={employee.id}>{employee.full_name}</option>)}</select></Field></div>
    <ErrorText issue={draft.error || people.error}/>
    {draft.isPending ? <Busy/> : draft.data?.length ? <PaginatedRows key={person+'|'+range.from_date+'|'+range.to_date} rows={draft.data} label="Employee task records">{rows=><div className="table-wrap"><table>
      <thead><tr><th>Approved task</th><th>Engagement</th><th>Work completed</th><th>Approval date</th><th>Review note</th></tr></thead>
      <tbody>{rows.map((row,i)=><tr key={i}><td>{row.task_title}</td><td>{row.engagement_code || '—'}</td><td>{pretty(row.completed_on)}</td><td>{pretty(row.approved_on)}</td>
        <td className="preserve">{row.approval_note || '—'}</td></tr>)}</tbody>
    </table></div>}</PaginatedRows> : <Empty title="No visible approved tasks in this period"/>}
  </Card></>
}

export function Settings({user}:{user:Profile}) {
  const [password,setPassword]=useState(false)
  const {preference,setPreference,density,setDensity}=useTheme()
  const save=useAction((data:Record<string,string>)=>rpc('save_birthday',{month_number:data.month ? Number(data.month) : null,
    day_number:data.day ? Number(data.day) : null,visible:data.visible==='on'}),['profile','directory'])
  return <><PageTitle title="Settings" icon={Settings2} description="Manage your profile and account preferences."/>
    <div className="stack"><Card title="Profile" icon={UsersRound}><div className="record-row"><Avatar name={user.full_name} large/><div><strong>{user.full_name}</strong><small>{user.designation} · @{user.username}</small></div></div></Card>
    <Card title="Birthday visibility" icon={CalendarDays} description="Share your birthday month and day on the office calendar. February 29 appears in leap years.">
      <form className="form-grid compact-form" onSubmit={e=>{e.preventDefault();save.mutate(values(e.currentTarget))}}>
        <Field label="Month (1–12)"><input name="month" type="number" min={1} max={12} defaultValue={user.birth_month}/></Field>
        <Field label="Day (1–31)"><input name="day" type="number" min={1} max={31} defaultValue={user.birth_day}/></Field>
        <label className="check wide"><input name="visible" type="checkbox" defaultChecked={user.birthday_visible}/> Show my birthday to CIAS staff</label>
        <div className="actions wide"><Button type="submit" variant="primary" disabled={save.isPending}>Save preferences</Button>{save.isSuccess && <span role="status">Preferences saved.</span>}</div>
        <ErrorText issue={save.error}/>
      </form>
    </Card>
    <Card title="Appearance" icon={Palette} description="Appearance choices are saved in this browser.">
      <div className="form-grid compact-form"><Field label="Theme">
        <select value={preference} onChange={event=>setPreference(event.target.value as ThemePreference)}>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System (device theme)</option>
        </select>
      </Field><Field label="Interface density">
        <select value={density} onChange={event=>setDensity(event.target.value as InterfaceDensity)}>
          <option value="comfortable">Comfortable</option>
          <option value="compact">Compact</option>
        </select>
      </Field></div>
    </Card>
    <NotificationPreferences userId={user.id}/>
    <Card title="Account security" icon={Shield} description="Change your password whenever you need to."><Button onClick={()=>setPassword(true)}>Change password</Button></Card>
    <PersonalSessions userId={user.id}/>
    <PersonalAccountActivity userId={user.id}/></div>
    {password && <Dialog title="Change password" close={()=>setPassword(false)}><PasswordForm/></Dialog>}
  </>
}
export function PasswordForm() {
  const update=useAction(async (data:Record<string,string>)=>{
    if (data.password!==data.confirm) throw new Error('The new passwords do not match.')
    await account({action:'password',current:data.current,password:data.password})
    await db.auth.signOut({scope:'local'})
  },[])
  return <form className="stack" onSubmit={e=>{e.preventDefault();update.mutate(values(e.currentTarget))}}>
    <p className="muted">Use at least 12 characters with letters and numbers. You’ll sign in again after the change.</p>
    <Field label="Current password"><input name="current" type="password" autoComplete="current-password" required/></Field>
    <Field label="New password"><input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={72}/></Field>
    <Field label="Confirm password"><input name="confirm" type="password" autoComplete="new-password" required minLength={12} maxLength={72}/></Field>
    <ErrorText issue={update.error}/><Button type="submit" variant="primary" disabled={update.isPending}>Change password</Button>
  </form>
}

export function Administration({user}:{user:Profile}) {
  const confirm=useConfirmation()
  const categories=useCategories()
  const roster=useQuery({queryKey:['account-list'],enabled:user.system_role==='superadmin',queryFn:()=>account<{accounts:Profile[]}>({action:'list'})})
  const [editing,setEditing]=useState<Profile|'new'|null>(null),[reset,setReset]=useState<Profile|null>(null)
  const [createdUsername,setCreatedUsername]=useState('')
  const update=useAction(async (input:Record<string,unknown>)=>{
    const response=await account<{username?:string}>(input)
    if (input.action==='create' && response.username) setCreatedUsername(response.username)
  },['account-list','directory','activity_logs'],()=>{setEditing(null);setReset(null)})
  const categorySave=useAction((data:Record<string,string>)=>unwrap(db.from('event_categories').update({color:data.color,icon:data.icon}).eq('id',data.id)),['event_categories'])
  return <><PageTitle title="Administration" icon={Shield} description="Manage office settings and authorized accounts.">
    {user.system_role==='superadmin' && <Button variant="primary" onClick={()=>{update.reset();setCreatedUsername('');setEditing('new')}}><Plus size={17}/> Add account</Button>}
  </PageTitle><div className="stack">
    {user.system_role==='superadmin' && <>
      <AdministrationHealth userId={user.id}/>
      <OfficeInformationSettings userId={user.id}/>
      <Card title="Staff accounts" icon={UsersRound} description="System roles and office capabilities are assigned independently.">
        {createdUsername && <p className="badge completed" role="status">Account created for <strong>{createdUsername}</strong></p>}
        <ErrorText issue={roster.error || update.error}/>{roster.isPending ? <Busy/> : <PaginatedRows rows={roster.data?.accounts ?? []} label="Staff accounts">{rows=><div className="table-wrap"><table>
          <thead><tr><th>Name</th><th>Username</th><th>System role</th><th>Account status</th><th>Actions</th></tr></thead><tbody>
          {rows.map(person=><tr key={person.id}><td><strong>{person.full_name}</strong><small>{person.designation}</small></td><td>{person.username}</td>
            <td>{person.system_role}{person.admin_slot ? ' '+person.admin_slot : ''}</td><td>{person.active ? person.must_change_password ? 'First sign-in pending' : 'Active' : 'Deactivated'}</td>
            <td><div className="actions">{person.system_role!=='superadmin' && <><Button size="small" onClick={()=>{update.reset();setEditing(person)}}>Access</Button>
              <Button size="small" onClick={()=>confirm({
                title:person.active ? 'Deactivate account?' : 'Activate account?',
                detail:person.active ? <><strong>{person.full_name}</strong> will lose access to CIAS.</> :
                  <><strong>{person.full_name}</strong> will be able to sign in to CIAS.</>,
                action:person.active ? 'Deactivate account' : 'Activate account',danger:person.active,
                onConfirm:()=>update.mutate({action:'active',id:person.id,active:!person.active}),
              })}>{person.active ? 'Deactivate' : 'Activate'}</Button></>}
              <Button size="small" onClick={()=>{update.reset();setReset(person)}}>Reset password</Button>
              <Button size="small" onClick={()=>confirm({title:'Revoke all sessions?',
                detail:<><strong>{person.full_name}</strong> will be signed out of CIAS on every device.</>,
                action:'Revoke sessions',danger:true,onConfirm:()=>update.mutate({action:'revoke',id:person.id}),
              })}>Revoke sessions</Button></div></td>
          </tr>)}</tbody></table></div>}</PaginatedRows>}
      </Card>
      <AdministrationActivityLog userId={user.id} accounts={roster.data?.accounts}/>
      <WorkspaceDataReset/>
    </>}
    <Card title="Calendar categories" icon={CalendarDays} description="Set colors and icons for the ten office categories.">
      <ErrorText issue={categories.error || categorySave.error}/><div className="record-list">{categories.data?.map(category=><form className="record-row category-row" key={category.id}
        onSubmit={e=>{e.preventDefault();categorySave.mutate({...values(e.currentTarget),id:category.id})}}>
        <div><strong>{category.name}</strong><small>{category.description}</small></div>
        <input type="color" name="color" aria-label={category.name+' color'} defaultValue={category.color}/>
        <select name="icon" aria-label={category.name+' icon'} defaultValue={category.icon}>{['calendar','cake','users','building','plane','flag','book','sun','sparkles'].map(icon=><option key={icon}>{icon}</option>)}</select>
        <Button type="submit" size="small" disabled={categorySave.isPending}>Save</Button></form>)}</div>
    </Card>
    {canManageAnnouncementCategories(user) && <><AnnouncementCategorySettings/><WorkflowSettingsPanel/><AuditPhaseSettings/></>}
  </div>
  {editing && <AccountEditor person={editing==='new' ? null : editing} close={()=>setEditing(null)} save={data=>update.mutate(data)} busy={update.isPending} issue={update.error}/>}
  {reset && <Dialog title={'Reset password for '+reset.username} close={()=>setReset(null)}><form className="form-grid" onSubmit={e=>{e.preventDefault();update.mutate({action:'reset',id:reset.id,password:values(e.currentTarget).password})}}>
    <Field label="Temporary password" wide><input name="password" type="password" required minLength={12} maxLength={72} autoComplete="new-password"/></Field>
    <p className="muted wide">This revokes existing sessions. The staff member can sign in with the new password.</p><ErrorText issue={update.error}/>
    <div className="dialog-actions wide"><Button variant="primary" type="submit" disabled={update.isPending}>Reset password</Button></div>
  </form></Dialog>}
  </>
}
function AccountEditor({person,close,save,busy,issue}:{person:Profile|null;close:()=>void;save:(data:Record<string,unknown>)=>void;busy:boolean;issue:unknown}) {
  const [role,setRole]=useState(person?.system_role || 'employee')
  return <Dialog title={person ? 'Edit access for '+person.username : 'Add staff account'} close={close}><form className="form-grid" onSubmit={e=>{
    e.preventDefault();const data=new FormData(e.currentTarget)
    save({...Object.fromEntries(data),id:person?.id,action:person?'access':'create',system_role:role,capabilities:data.getAll('capability')})
  }}>
    {!person && <>
      <Field label="First name"><input name="first_name" autoComplete="off" required maxLength={118}/></Field>
      <Field label="Last name"><input name="last_name" autoComplete="off" required maxLength={118}/></Field>
      <p className="muted wide">CIAS generates the username from the last name and sets the configured initial password.</p>
    </>}
    <Field label="Office designation"><input name="designation" defaultValue={person?.designation || 'Staff'} required maxLength={100}/></Field>
    <Field label="System role"><select value={role} onChange={e=>setRole(e.target.value)}><option value="employee">Employee</option><option value="admin">Admin</option></select></Field>
    {role==='admin' && <Field label="Admin slot"><select name="admin_slot" defaultValue={person?.admin_slot || 1}><option value={1}>Slot 1</option><option value={2}>Slot 2</option></select></Field>}
    <fieldset className="staff-picker wide"><legend>Office capabilities</legend><div>{capabilities.map(capability=><label key={capability}>
      <input type="checkbox" name="capability" value={capability} defaultChecked={person?.capabilities.includes(capability)}/>{capability}</label>)}</div></fieldset>
    <ErrorText issue={issue}/><div className="dialog-actions wide"><Button type="submit" variant="primary" disabled={busy}>Save account</Button></div>
  </form></Dialog>
}

