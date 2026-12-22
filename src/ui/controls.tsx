import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { X, Inbox, LoaderCircle, type LucideIcon } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { useWorkflowSettings, workflowName } from '../workflows'
import { failure, initials, statusNames, type Person } from '../data'

export const cn = (...input: ClassValue[]) => twMerge(clsx(input))
const button = cva('button', {variants:{variant:{primary:'primary',outline:'button-outline',ghost:'ghost',danger:'danger'},size:{default:'',small:'button-sm',icon:'icon-button'}},defaultVariants:{variant:'outline',size:'default'}})
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button> & {asChild?:boolean}
export function Button({className,variant,size,asChild,type = 'button',...props}:ButtonProps) {
  const Root = asChild ? Slot : 'button'
  return <Root {...props} type={asChild ? undefined : type} className={cn(button({variant,size}),className)} />
}
export function Brand() {
  return <div className="brand"><div className="brand-mark"><span /><span /><span /></div><div><strong>CIAS</strong><small>OFFICE WORKSPACE</small></div></div>
}
export function Avatar({name,large=false}:{name:string;large?:boolean}) {
  return <span aria-hidden="true" className={cn('avatar',large && 'avatar-large')}>{initials(name)}</span>
}
export function PageTitle({title,description,icon:Icon,children}:{title:string;description?:string;icon?:LucideIcon;children?:ReactNode}) {
  return <header className="page-title">
    <div className="page-title-main">
      {Icon && <span className="page-title-icon" aria-hidden="true"><Icon size={24}/></span>}
      <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    </div>
    {children && <div className="actions page-title-actions">{children}</div>}
  </header>
}
export function Card({title,description,icon:Icon,action,children,className}:{title?:string;description?:string;icon?:LucideIcon;action?:ReactNode;children:ReactNode;className?:string}) {
  return <section className={cn('card',className)}>{title && <header className="card-heading">
    <div className="card-caption">
      {Icon && <span className="card-heading-icon" aria-hidden="true"><Icon size={17}/></span>}
      <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
    </div>
    {action}
  </header>}{children}</section>
}
export function Empty({title='Nothing to show yet',detail,icon:Icon=Inbox}:{title?:string;detail?:string;icon?:LucideIcon}) {
  return <div className="empty"><span aria-hidden="true"><Icon size={20}/></span><strong>{title}</strong>{detail && <p>{detail}</p>}</div>
}
export function ErrorText({issue}:{issue:unknown}) {
  const text = failure(issue)
  return text ? <p className="error" role="alert">{text}</p> : null
}
export function Busy() { return <div className="loading" role="status"><LoaderCircle size={18} className="animate-spin" /> Loading…</div> }
export function Field({label,children,wide=false}:{label:string;children:ReactNode;wide?:boolean}) {
  return <label className={cn('field',wide && 'wide')}><span>{label}</span>{children}</label>
}
export function Status({status,task=false}:{status:string;task?:boolean}) {
  if (task) return <TaskStatus status={status}/>
  return <span className={cn('badge',status)}>{statusNames[status] || status}</span>
}
function TaskStatus({status}:{status:string}) {
  const workflow=useWorkflowSettings()
  return <span className={cn('badge',status)}>{workflowName('task',status,workflow.data)}</span>
}
export function Dialog({title,children,close,initialFocus}:{title:string;children:ReactNode;close:() => void;initialFocus?:string}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const element = ref.current
    const opener = document.activeElement
    element?.showModal()
    if (initialFocus) element?.querySelector<HTMLElement>(initialFocus)?.focus()
    return () => {
      element?.close()
      if (opener instanceof HTMLElement && opener.isConnected && document.activeElement===document.body) opener.focus()
    }
  },[initialFocus])
  return <dialog ref={ref} className="dialog" aria-labelledby={id} onCancel={event=>{event.preventDefault();close()}}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div className="dialog-head"><h2 id={id}>{title}</h2><Button size="icon" variant="ghost" aria-label="Close" onClick={close}><X size={19} /></Button></div>
    <div className="dialog-inner">{children}</div>
  </dialog>
}
export function StaffPicker({people,selected,setSelected,label='Personnel',requiredIds=[]}:{people:Person[];selected:string[];setSelected:(next:string[])=>void;label?:string;requiredIds?:string[]}) {
  const [search,setSearch] = useState('')
  return <fieldset className="staff-picker wide"><legend>{label}</legend>
    <input aria-label={'Search '+label.toLowerCase()} placeholder="Search names" value={search} onChange={e => setSearch(e.target.value)} />
    <div>{people.filter(person => person.full_name.toLowerCase().includes(search.toLowerCase())).map(person =>
      <label key={person.id}><input type="checkbox" checked={requiredIds.includes(person.id) || selected.includes(person.id)}
        disabled={requiredIds.includes(person.id)}
        onChange={e => setSelected(e.target.checked ? [...selected,person.id] : selected.filter(id => id !== person.id))} />{person.full_name}</label>
    )}</div></fieldset>
}

