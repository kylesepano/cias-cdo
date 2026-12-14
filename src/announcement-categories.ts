import { useQuery } from '@tanstack/react-query'
import { pages } from './calendar-data'
import { db, type Profile } from './data'

export type AnnouncementCategory={id:string;name:string;active:boolean;updated_at:string}
export const announcementCategoryKeys=['announcement_categories','activity_logs']
export const canManageAnnouncementCategories=(user:Profile)=>user.system_role==='admin' || user.system_role==='superadmin'

export function useAnnouncementCategories() {
  return useQuery({
    queryKey:['announcement_categories'],
    queryFn:()=>pages<AnnouncementCategory>((first,last)=>db.from('announcement_categories').select('id,name,active,updated_at')
      .order('name').order('id').range(first,last)),
    refetchInterval:30_000,
  })
}
