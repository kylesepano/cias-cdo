import { zodResolver } from '@hookform/resolvers/zod'
import type { Session } from '@supabase/supabase-js'
import { useQuery,useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Bell, Box, CalendarDays, ChevronDown, ClipboardList, Eye, EyeOff, FileChartColumn, FolderOpen, LayoutDashboard, List, LockKeyhole, LogOut, Megaphone, Menu, MessageSquare, Moon, PanelLeftClose, PanelLeftOpen, Settings as SettingsIcon, Shield, Sun, Umbrella, UserRound, UsersRound, X } from 'lucide-react'
import { lazy,Suspense,useEffect,useRef,useState,type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link,NavLink,Navigate,Route,Routes,useLocation } from 'react-router-dom'
import { z } from 'zod'
import { account,can,configured,db,now,rpc,unwrap,useAction,useRows,type Alert,type Profile } from './data'
import { Avatar,Brand,Busy,Button,ErrorText,Field,PageTitle } from './ui/controls'
import { NotificationList } from './ui/NotificationList'
import { ConfirmationProvider } from './ui/Confirmation'
import { useUnreadNotificationCount } from './notification-data'
import { useTheme } from './theme'
import { usePublicOfficeInformation, type OfficeInformation } from './office-information'

const Dashboard=lazy(()=>import('./pages/Dashboard'))
const OfficeSimulator=lazy(()=>import('./office-simulator/CiasOffice'))
const Calendar=lazy(()=>import('./pages/Calendar'))
const Events=lazy(()=>import('./pages/Events'))
const Inventory=lazy(()=>import('./pages/Inventory'))
const Knowledge=lazy(()=>import('./pages/Knowledge'))
const SignedOutCalendar=lazy(()=>import('./pages/SignedOutCalendar'))
const Messages=lazy(()=>import('./pages/Messages'))
const Tasks=lazy(()=>import('./pages/Work').then(module=>({default:module.Tasks})))
const Projects=lazy(()=>import('./pages/Projects').then(module=>({default:module.Projects})))
const ProjectDetails=lazy(()=>import('./pages/Projects').then(module=>({default:module.ProjectDetails})))
const Engagements=lazy(()=>import('./pages/Work').then(module=>({default:module.Engagements})))
const Workspace=lazy(()=>import('./pages/Work').then(module=>({default:module.Workspace})))
const Announcements=lazy(()=>import('./pages/Announcements'))
const Leave=lazy(()=>import('./pages/Leave'))
const Employees=lazy(()=>import('./pages/Operations').then(module=>({default:module.Employees})))
const MyProfile=lazy(()=>import('./pages/Employees').then(module=>({default:module.MyProfile})))
const Notifications=lazy(()=>import('./pages/Operations').then(module=>({default:module.Notifications})))
const Reports=lazy(()=>import('./pages/Operations').then(module=>({default:module.Reports})))
const Settings=lazy(()=>import('./pages/Operations').then(module=>({default:module.Settings})))
const Administration=lazy(()=>import('./pages/Operations').then(module=>({default:module.Administration})))
const PasswordForm=lazy(()=>import('./pages/Operations').then(module=>({default:module.PasswordForm})))

const identity=z.object({username:z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{0,31}$/, 'Enter a valid username.'),
  password:z.string().min(1,'Enter your password.').max(128)})
const nav = [
  {title:'WORKSPACE',items:[
    {href:'/dashboard',label:'Dashboard',icon:LayoutDashboard},{href:'/',label:'Calendar',icon:CalendarDays},
    {href:'/office-simulator',label:'Office Simulator',icon:Box},
    {href:'/projects',label:'Projects',icon:FolderOpen},{href:'/tasks',label:'My Tasks',icon:ClipboardList},
    {href:'/engagements',label:'Audit Engagements',icon:FolderOpen},
  ]},
  {title:'OFFICE',items:[
    {href:'/events',label:'Events',icon:List},
    {href:'/inventory',label:'Inventory',icon:Box},
    {href:'/knowledge',label:'Knowledge Repository',icon:FolderOpen},
    {href:'/messages',label:'Messages',icon:MessageSquare},{href:'/announcements',label:'Announcements',icon:Megaphone},
    {href:'/leave',label:'Leave',icon:Umbrella},{href:'/employees',label:'Employees',icon:UsersRound},
    {href:'/reports',label:'Reports',icon:FileChartColumn},
  ]},
  {title:'MANAGEMENT',items:[
    {href:'/administration',label:'Administration',icon:Shield,require:'calendar:manage'},
  ]},
]
const pageNames:Record<string,string>={ '/calendar':'Calendar','/notifications':'Notifications','/settings':'Settings','/profile':'My profile',
  ...Object.fromEntries(nav.flatMap(group=>group.items.map(item=>[item.href,item.label]))) }

function ThemeToggle() {
  const {theme,toggle}=useTheme()
  const dark=theme==='dark'
  return <Button size="icon" variant="ghost" className="theme-toggle" aria-label="Dark mode" aria-pressed={dark}
    title={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggle}>
    {dark ? <Sun size={19} aria-hidden="true"/> : <Moon size={19} aria-hidden="true"/>}
  </Button>
}

export default function App() {
  const [session,setSession]=useState<Session|null|undefined>(undefined)
  const cache=useQueryClient()
  const previous=useRef<string|null>(null)
  useEffect(()=>{
    const {data:{subscription}}=db.auth.onAuthStateChange((_event,value)=>{
      const id=value?.user.id || null
      if (previous.current!==id) {
        cache.clear()
        previous.current=id
      }
      setSession(value)
    })
    return ()=>subscription.unsubscribe()
  },[cache])
  const profile=useQuery({queryKey:['profile',session?.user.id],enabled:!!session,refetchInterval:20000,refetchIntervalInBackground:true,
    queryFn:()=>unwrap<Profile|null>(db.from('profiles').select('*').eq('id',session!.user.id).maybeSingle())})
  useEffect(()=>{
    if (session && profile.isSuccess && profile.data===null) void db.auth.signOut({scope:'local'})
  },[session,profile.isSuccess,profile.data])
  if (session===undefined || session && profile.isPending) return <main className="screen-loading"><Brand/><Busy/></main>
  if (!session) return <CalendarHome/>
  if (!profile.data) return <main className="screen-loading"><Brand/><ErrorText issue={profile.error}/><Button onClick={()=>void db.auth.signOut({scope:'local'})}>Return to sign-in</Button></main>
  const user=profile.data
  if (user.must_change_password) return <AuthLayout><div className="auth-icon"><LockKeyhole size={22}/></div><h1>Set your password</h1>
    <p>Change your temporary password to access the CIAS workspace.</p><Suspense fallback={<Busy/>}><PasswordForm/></Suspense>
    <Button variant="ghost" className="auth-back" onClick={()=>void db.auth.signOut({scope:'local'})}>Back to sign-in</Button>
  </AuthLayout>
  return <ConfirmationProvider key={user.id}><Shell user={user}><Suspense fallback={<Busy/>}><Routes>
    <Route index element={<Calendar user={user}/>}/><Route path="/calendar" element={<Navigate to="/" replace/>}/>
    <Route path="/events" element={<Events user={user}/>}/>
    <Route path="/inventory" element={<Inventory user={user}/>}/>
    <Route path="/knowledge" element={<Knowledge user={user}/>}/>
    <Route path="/office-simulator" element={<OfficeSimulator user={user}/>}/>
    <Route path="/dashboard" element={<Dashboard user={user}/>}/>
    <Route path="/tasks" element={<Tasks user={user}/>}/><Route path="/engagements" element={<Engagements user={user}/>}/>
    <Route path="/projects" element={<Projects user={user}/>}/><Route path="/projects/:id" element={<ProjectDetails user={user}/>}/>
    <Route path="/engagements/:id" element={<Workspace user={user}/>}/><Route path="/messages" element={<Messages user={user}/>}/>
    <Route path="/announcements" element={<Announcements user={user}/>}/><Route path="/leave" element={<Leave user={user}/>}/>
    <Route path="/employees" element={<Employees user={user}/>}/><Route path="/notifications" element={<Notifications/>}/>
    <Route path="/profile" element={<MyProfile user={user}/>}/>
    <Route path="/reports" element={<Reports user={user}/>}/>
    <Route path="/administration" element={can(user,'calendar:manage') ? <Administration user={user}/> : <Navigate to="/" replace/>}/>
    <Route path="/settings" element={<Settings user={user}/>}/><Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes></Suspense></Shell></ConfirmationProvider>
}
function AuthLayout({children}:{children:ReactNode}) {
  const office=usePublicOfficeInformation()
  return <main className="auth-layout">
    <section className="auth-story">
      <Brand/>
      <div className="auth-art" aria-hidden="true"><i/><i/><i/><i/><b/><b/><b/></div>
      <div className="auth-intro"><span><i/> {office.office_locality}</span>
        <h2>{office.office_display_name}</h2><p>Office coordination for the CIAS team.</p></div>
      <footer><Shield size={15}/> Private staff workspace</footer>
    </section>
    <section className="auth-main"><div className="auth-theme"><ThemeToggle/></div><div className="mobile-brand"><Brand/></div><div className="auth-content">{children}</div>
      <footer>{office.office_display_name} · {office.office_locality}</footer></section>
  </main>
}
function CalendarHome() {
  const office=usePublicOfficeInformation()
  return <div className="calendar-home">
    <header className="calendar-home-header">
      <div className="calendar-home-frame">
        <Link to="/" aria-label="CIAS home"><Brand/></Link>
        <div className="calendar-home-actions">
          <div className="calendar-home-office">{office.office_display_name}<small>{office.office_locality}</small></div>
          <ThemeToggle/>
          <a className="calendar-home-sign-in" href="#staff-sign-in"><LockKeyhole size={15}/> Staff sign-in</a>
        </div>
      </div>
    </header>
    <main className="calendar-home-frame calendar-home-content">
      <div className="calendar-home-heading"><PageTitle title="Calendar" icon={CalendarDays}/></div>
      <div className="calendar-home-schedule">
        <Suspense fallback={<Busy/>}><SignedOutCalendar/></Suspense>
      </div>
      <aside className="card calendar-home-login" id="staff-sign-in" tabIndex={-1} aria-labelledby="staff-sign-in-title"><Login office={office}/></aside>
    </main>
  </div>
}

function Login({office}:{office:OfficeInformation}) {
  const [show,setShow]=useState(false)
  const {register,handleSubmit,setError,formState:{errors,isSubmitting}}=useForm<z.infer<typeof identity>>({resolver:zodResolver(identity)})
  const submit=handleSubmit(async (fields)=>{
    try {
      const result=await account<{access_token:string;refresh_token:string}>({action:'login',...fields})
      const updated=await db.auth.setSession(result)
      if (updated.error) throw new Error('Your session could not be started.')
    } catch (error) { setError('root',{message:error instanceof Error ? error.message : 'Sign-in failed.'}) }
  })
  return <><div className="auth-icon"><LockKeyhole size={20}/></div>
    <h2 id="staff-sign-in-title">Sign in to CIAS</h2>
    <p className="calendar-home-login-office">{office.office_display_name} · {office.office_locality}</p>
    <p>Use your staff account to see the full office calendar and workspace.</p>
    <form className="stack" onSubmit={submit}>
      <Field label="Username"><input autoComplete="username" placeholder="Enter username" {...register('username')} aria-invalid={!!errors.username}/></Field>
      {errors.username && <p className="error" role="alert">{errors.username.message}</p>}
      <Field label="Password"><span className="password-input"><input type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter password" {...register('password')} aria-invalid={!!errors.password}/>
        <Button size="icon" variant="ghost" aria-label={show ? 'Hide password' : 'Show password'} onClick={()=>setShow(!show)}>{show ? <EyeOff size={18}/> : <Eye size={18}/>}</Button></span></Field>
      {errors.password && <p className="error" role="alert">{errors.password.message}</p>}
      {errors.root && <p className="error" role="alert">{errors.root.message}</p>}
      {!configured && <p className="error" role="status">Connect the workspace to Supabase to enable sign-in.</p>}
      <Button type="submit" variant="primary" className="login-submit" disabled={isSubmitting || !configured}>{isSubmitting ? 'Signing in…' : 'Sign in'} <ArrowRight size={17}/></Button>
    </form>
    <p className="auth-help">Need help with access? Contact your CIAS administrator.</p>
  </>
}
function Shell({user,children}:{user:Profile;children:ReactNode}) {
  const path=useLocation().pathname
  const {density,sidebarCollapsed,toggleSidebar}=useTheme()
  const [drawer,setDrawer]=useState(false)
  const [openPanel,setOpenPanel]=useState<'account'|'notifications'|null>(null)
  const drawerRef=useRef<HTMLDialogElement>(null)
  const shortcuts=useRef<HTMLDivElement>(null)
  const notificationArea=useRef<HTMLDivElement>(null)
  const cache=useQueryClient()
  const alerts=useRows<Alert>('notifications','created_at',12)
  const markRead=useAction(()=>rpc('mark_notifications'),['notifications'])
  const unread=useUnreadNotificationCount()
  const count=unread.data ?? 0
  const notificationsOpen=openPanel==='notifications'
  const accountOpen=openPanel==='account'
  useEffect(()=>{
    const element=drawerRef.current
    if (drawer && element && !element.open) element.showModal()
    if (!drawer && element?.open) element.close()
  },[drawer])
  useEffect(()=>{
    const desktop=window.matchMedia('(width > 740px)')
    const closeOnDesktop=()=>{if (desktop.matches) setDrawer(false)}
    desktop.addEventListener('change',closeOnDesktop)
    return ()=>desktop.removeEventListener('change',closeOnDesktop)
  },[])
  useEffect(()=>{
    if (!openPanel) return
    const panel=openPanel==='account' ? shortcuts : notificationArea
    const close=(event:MouseEvent)=>{
      if (event.target instanceof Node && !panel.current?.contains(event.target)) {
        setOpenPanel(current=>current===openPanel ? null : current)
      }
    }
    const key=(event:KeyboardEvent)=>{
      if (event.key!=='Escape' || event.defaultPrevented || !panel.current?.contains(document.activeElement)) return
      event.preventDefault()
      panel.current.querySelector('button')?.focus()
      setOpenPanel(null)
    }
    document.addEventListener('click',close); document.addEventListener('keydown',key)
    return ()=>{document.removeEventListener('click',close);document.removeEventListener('keydown',key)}
  },[openPanel])
  useEffect(()=>{
    const channel=db.channel('cias-notifications-'+user.id)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:'recipient_id=eq.'+user.id},
        ()=>void cache.invalidateQueries({queryKey:['notifications']}))
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'notifications',filter:'recipient_id=eq.'+user.id},
        ()=>void cache.invalidateQueries({queryKey:['notifications']}))
      .subscribe()
    return ()=>{void db.removeChannel(channel)}
  },[cache,user.id])
  const section=path.startsWith('/engagements/') ? 'Audit Engagements' : path.startsWith('/projects/') ? 'Projects' : pageNames[path] || 'Workspace'
  const sidebarAction=sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'
  const links=(close?:()=>void)=><>
    <Link className="sidebar-brand" to="/" onClick={close} aria-label="CIAS home" title="CIAS home"><Brand/></Link>
    <nav aria-label="Workspace navigation">{nav.map(group=>{
      const items=group.items.filter(item=>!('require' in item) || typeof item.require==='string' && can(user,item.require))
      return items.length ? <div className="nav-group" key={group.title}><p>{group.title}</p>{items.map(({href,label,icon:Icon})=><NavLink key={href} to={href} end={href==='/'} onClick={close} aria-label={label} title={label}><Icon size={18} aria-hidden="true"/><span>{label}</span></NavLink>)}</div> : null
    })}</nav>
    <div className="sidebar-foot">
      <NavLink to="/settings" onClick={close} aria-label="Settings" title="Settings"><SettingsIcon size={18} aria-hidden="true"/><span>Settings</span></NavLink>
      <div className="sidebar-person"><Avatar name={user.full_name}/><div><strong>{user.full_name}</strong><small>{user.designation}</small></div></div>
    </div>
  </>
  return <div className="app-shell" data-density={density} data-sidebar={sidebarCollapsed ? 'collapsed' : 'expanded'}>
    <a className="skip-link" href="#workspace-content">Skip to workspace</a>
    <aside className="sidebar" id="desktop-sidebar">{links()}</aside>
    <dialog ref={drawerRef} className="mobile-drawer sidebar" id="mobile-sidebar" aria-label="Workspace navigation"
      onCancel={()=>setDrawer(false)} onClick={e=>{if(e.target===e.currentTarget)setDrawer(false)}}>
      <Button size="icon" variant="ghost" className="close-drawer" aria-label="Close navigation" onClick={()=>setDrawer(false)}><X size={21}/></Button>{links(()=>setDrawer(false))}
    </dialog>
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumb"><Button className="drawer-button" size="icon" variant="ghost" aria-label="Open navigation"
          aria-controls="mobile-sidebar" aria-expanded={drawer} onClick={()=>setDrawer(true)}><Menu size={23}/></Button>
          <Button className="sidebar-toggle" size="icon" variant="ghost" aria-label={sidebarAction} title={sidebarAction}
            aria-controls="desktop-sidebar" aria-expanded={!sidebarCollapsed} onClick={toggleSidebar}>
            {sidebarCollapsed ? <PanelLeftOpen size={20} aria-hidden="true"/> : <PanelLeftClose size={20} aria-hidden="true"/>}
          </Button>
          <span>Workspace</span><i>/</i><strong>{section}</strong></div>
        <div className="topbar-actions">
          <span className="topbar-clock"><span/>{now().toFormat('MMM d, yyyy')} · PHT</span>
          <ThemeToggle/>
          <div ref={notificationArea} onBlur={event=>{
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
              setOpenPanel(current=>current==='notifications' ? null : current)
            }
          }}>
            <Button size="icon" variant="ghost" className="notification-link"
              aria-label={count ? 'Notifications, '+count+' unread' : 'Notifications'}
              aria-expanded={notificationsOpen} aria-controls={notificationsOpen ? 'notification-popover' : undefined}
              onClick={()=>setOpenPanel(notificationsOpen ? null : 'notifications')}><Bell size={19}/>{count>0 && <i/>}</Button>
            {notificationsOpen && <section className="notification-popover" id="notification-popover" aria-labelledby="notification-popover-title">
              <header className="notification-popover-heading">
                <h2 id="notification-popover-title">Notifications</h2>
                <Button size="small" variant="ghost" aria-disabled={markRead.isPending || !count}
                  onClick={()=>{if (count && !markRead.isPending) markRead.mutate()}}>Mark all as read</Button>
              </header>
              <ErrorText issue={alerts.error || unread.error || markRead.error}/>
              <div className="notification-popover-feed">
                <NotificationList items={alerts.data} loading={alerts.isPending} onOpen={()=>setOpenPanel(null)}/>
              </div>
              <Link className="notification-popover-footer" to="/notifications" onClick={()=>setOpenPanel(null)}>View all notifications <ArrowRight size={15}/></Link>
            </section>}
          </div>
          <div className="account-shortcuts" ref={shortcuts} onBlur={event=>{
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
              setOpenPanel(current=>current==='account' ? null : current)
            }
          }}>
            <button type="button" className="account-toggle" aria-label="Account menu" aria-expanded={accountOpen}
              aria-controls={accountOpen ? 'account-shortcuts-panel' : undefined} onClick={()=>setOpenPanel(accountOpen ? null : 'account')}><Avatar name={user.full_name}/><ChevronDown size={15}/></button>
            {accountOpen && <section className="account-menu" id="account-shortcuts-panel" aria-label="Account shortcuts"><strong>{user.full_name}</strong><small>@{user.username}</small>
              <Link to="/profile" onClick={()=>setOpenPanel(null)}><UserRound size={16}/> My profile</Link>
              <Link to="/settings" onClick={()=>setOpenPanel(null)}><SettingsIcon size={16}/> Settings</Link>
              <button type="button" onClick={()=>void db.auth.signOut({scope:'local'})}><LogOut size={16}/> Sign out</button></section>}
          </div>
        </div>
      </header>
      <main id="workspace-content" className={'content'+(path==='/office-simulator' ? ' office-content' : path==='/' ? ' calendar-content' : '')}>{children}</main>
    </div>
  </div>
}

