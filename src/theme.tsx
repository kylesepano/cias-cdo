import { createContext,useContext,useEffect,useLayoutEffect,useState,type ReactNode } from 'react'

type Theme = 'light' | 'dark'
export type ThemePreference = Theme | 'system'
export type InterfaceDensity = 'comfortable' | 'compact'
const storageKey='cias.display-theme'
const densityKey='cias.interface-density'
const sidebarKey='cias.sidebar-collapsed'
const systemQuery='(prefers-color-scheme: dark)'
const ThemeContext=createContext<{
  theme:Theme; preference:ThemePreference; setPreference:(value:ThemePreference)=>void; toggle:()=>void
  density:InterfaceDensity; setDensity:(value:InterfaceDensity)=>void
  sidebarCollapsed:boolean; toggleSidebar:()=>void
}|null>(null)

function readPreference():ThemePreference {
  try {
    const value=localStorage.getItem(storageKey)
    return value==='light' || value==='dark' ? value : 'system'
  } catch { return 'system' }
}

function readDensity():InterfaceDensity {
  try { return localStorage.getItem(densityKey)==='compact' ? 'compact' : 'comfortable' }
  catch { return 'comfortable' }
}

function readSidebarCollapsed() {
  try { return localStorage.getItem(sidebarKey)==='true' }
  catch { return false }
}

export function ThemeProvider({children}:{children:ReactNode}) {
  const [preference,setStoredPreference]=useState(readPreference)
  const [density,setStoredDensity]=useState(readDensity)
  const [sidebarCollapsed,setSidebarCollapsed]=useState(readSidebarCollapsed)
  const [systemDark,setSystemDark]=useState(()=>window.matchMedia(systemQuery).matches)
  const theme=preference==='system' ? (systemDark ? 'dark' : 'light') : preference

  useLayoutEffect(()=>{
    document.documentElement.dataset.theme=theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark' ? '#0d1916' : '#10252d')
  },[theme])

  useEffect(()=>{
    const media=window.matchMedia(systemQuery)
    const syncSystem=()=>setSystemDark(media.matches)
    const syncPreference=(event:StorageEvent)=>{
      if (event.key===storageKey || event.key===null) setStoredPreference(readPreference())
      if (event.key===densityKey || event.key===null) setStoredDensity(readDensity())
      if (event.key===sidebarKey || event.key===null) setSidebarCollapsed(readSidebarCollapsed())
    }
    media.addEventListener('change',syncSystem)
    window.addEventListener('storage',syncPreference)
    return ()=>{
      media.removeEventListener('change',syncSystem)
      window.removeEventListener('storage',syncPreference)
    }
  },[])

  const setPreference=(next:ThemePreference)=>{
    setStoredPreference(next)
    try {
      if (next==='system') localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey,next)
    } catch {}
  }
  const setDensity=(next:InterfaceDensity)=>{
    setStoredDensity(next)
    try { localStorage.setItem(densityKey,next) } catch {}
  }
  const toggle=()=>setPreference(theme==='dark' ? 'light' : 'dark')
  const toggleSidebar=()=>{
    const next=!sidebarCollapsed
    setSidebarCollapsed(next)
    try { localStorage.setItem(sidebarKey,String(next)) } catch {}
  }
  return <ThemeContext.Provider value={{theme,preference,setPreference,toggle,density,setDensity,sidebarCollapsed,toggleSidebar}}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value=useContext(ThemeContext)
  if (!value) throw new Error('ThemeProvider is missing')
  return value
}
