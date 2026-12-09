import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { ThemeProvider } from './theme'
import './styles.css'
import './dark.css'

const client = new QueryClient({defaultOptions:{queries:{staleTime:15000,retry:1}}})
createRoot(document.getElementById('root')!).render(
  <StrictMode><ThemeProvider><QueryClientProvider client={client}><BrowserRouter><App /></BrowserRouter></QueryClientProvider></ThemeProvider></StrictMode>,
)

