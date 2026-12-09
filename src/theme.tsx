import { createContext,useContext,useEffect,useLayoutEffect,useState,type ReactNode } from 'react'

type Theme = 'light' | 'dark'
const storageKey='cias.display-theme'
const systemQuery='(prefers-color-scheme: dark)'
const ThemeContext=createContext<{theme:Theme;toggle:()=>void}|null>(null)

function readPreference():Theme|null {
  try {
    const value=localStorage.getItem(storageKey)
    return value==='light' || value==='dark' ? value : null
  } catch { return null }
}

export function ThemeProvider({children}:{children:ReactNode}) {
  const [preference,setPreference]=useState(readPreference)
  const [systemDark,setSystemDark]=useState(()=>window.matchMedia(systemQuery).matches)
  const theme=preference ?? (systemDark ? 'dark' : 'light')

  useLayoutEffect(()=>{
    document.documentElement.dataset.theme=theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark' ? '#0d1916' : '#10252d')
  },[theme])

  useEffect(()=>{
    const media=window.matchMedia(systemQuery)
    const syncSystem=()=>setSystemDark(media.matches)
    const syncPreference=(event:StorageEvent)=>{
      if (event.key===storageKey || event.key===null) setPreference(readPreference())
    }
    media.addEventListener('change',syncSystem)
    window.addEventListener('storage',syncPreference)
    return ()=>{
      media.removeEventListener('change',syncSystem)
      window.removeEventListener('storage',syncPreference)
    }
  },[])

  const toggle=()=>{
    const next=theme==='dark' ? 'light' : 'dark'
    setPreference(next)
    try { localStorage.setItem(storageKey,next) } catch {}
  }
  return <ThemeContext.Provider value={{theme,toggle}}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value=useContext(ThemeContext)
  if (!value) throw new Error('ThemeProvider is missing')
  return value
}
