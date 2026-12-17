import { createContext, useContext, useState, type ReactNode } from 'react'
import { Button, Dialog } from './controls'

type Confirmation = {
  title: string
  detail: ReactNode
  action: string
  onConfirm: () => void
  danger?: boolean
}

const ConfirmationContext = createContext<(confirmation: Confirmation) => void>(() => {
  throw new Error('Confirmation provider is missing')
})

export function useConfirmation() {
  return useContext(ConfirmationContext)
}

export function ConfirmationProvider({children}:{children:ReactNode}) {
  const [pending,setPending]=useState<Confirmation|null>(null)
  return <ConfirmationContext.Provider value={setPending}>
    {children}
    {pending && <Dialog title={pending.title} close={()=>setPending(null)} initialFocus="[data-confirm-cancel]">
      <div className="stack">
        <p>{pending.detail}</p>
        <div className="dialog-actions">
          <Button data-confirm-cancel onClick={()=>setPending(null)}>Cancel</Button>
          <Button variant={pending.danger ? 'danger' : 'primary'} onClick={()=>{
            setPending(null)
            pending.onConfirm()
          }}>{pending.action}</Button>
        </div>
      </div>
    </Dialog>}
  </ConfirmationContext.Provider>
}
