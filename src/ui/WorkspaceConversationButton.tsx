import { useMutation, useQueryClient } from '@tanstack/react-query'
import { MessageSquare } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { rpc } from '../data'
import { Button, ErrorText } from './controls'

export function WorkspaceConversationButton({workspaceId}:{workspaceId:string}) {
  const navigate=useNavigate()
  const cache=useQueryClient()
  const open=useMutation({
    mutationFn:()=>rpc<string>('open_workspace_conversation',{target:workspaceId}),
    onSuccess:async id=>{
      await Promise.all(['conversations','conversation_members','conversation_unread'].map(key=>
        cache.invalidateQueries({queryKey:[key]})))
      navigate('/messages?chat='+id)
    },
  })
  return <>
    <Button onClick={()=>open.mutate()} disabled={open.isPending}>
      <MessageSquare size={16}/> {open.isPending ? 'Opening conversation…' : 'Team conversation'}
    </Button>
    <ErrorText issue={open.error}/>
  </>
}
