import { useQuery } from '@tanstack/react-query'
import { configured, rpc } from './data'

export type OfficeInformation = { office_display_name: string; office_locality: string }
export const officeInformationKey = 'office-information'
const defaultOffice: OfficeInformation = {
  office_display_name:'City Internal Audit Services',
  office_locality:'Cagayan de Oro',
}

export function usePublicOfficeInformation() {
  const {data} = useQuery({
    queryKey:[officeInformationKey,'public'], enabled:configured,
    queryFn:()=>rpc<OfficeInformation|null>('public_office_information'),
  })
  return data ?? defaultOffice
}
