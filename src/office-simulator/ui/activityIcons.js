import { Archive, Armchair, BriefcaseBusiness, CalendarOff, Clock3, Coffee, Droplet, Footprints, Laptop, MessageCircle, Printer, Sun, Users, Utensils } from 'lucide-react'

export const activityIcons = {
  away: Archive, coffee: Coffee, walk: Footprints, work: Laptop, chat: MessageCircle, print: Printer,
  field: BriefcaseBusiness, leave: CalendarOff, lunch: Utensils, water: Droplet, holiday: Sun, overtime: Clock3,
  meeting: Users, chair: Armchair,
}

// The scene only shows indicators for these activities. Directory badges cover all activities.
export const sceneActivityIcons = new Set(['walk','work','coffee','print','chat','field','leave','lunch','water'])
