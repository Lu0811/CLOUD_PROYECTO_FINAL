'use client'

import React, { createContext, useContext, useState, useCallback } from 'react'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'

export type ToastType = 'success' | 'error' | 'info' | 'warning'

interface ToastMessage {
  id: string
  type: ToastType
  message: string
}

interface ToastContextValue {
  showToast: (type: ToastType, message: string) => void
  success: (message: string) => void
  error: (message: string) => void
  info: (message: string) => void
  warning: (message: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const showToast = useCallback((type: ToastType, message: string) => {
    const id = Math.random().toString(36).substring(2, 9)
    setToasts((prev) => [...prev, { id, type, message }])

    setTimeout(() => {
      removeToast(id)
    }, 4500)
  }, [removeToast])

  const success = useCallback((msg: string) => showToast('success', msg), [showToast])
  const error = useCallback((msg: string) => showToast('error', msg), [showToast])
  const info = useCallback((msg: string) => showToast('info', msg), [showToast])
  const warning = useCallback((msg: string) => showToast('warning', msg), [showToast])

  return (
    <ToastContext.Provider value={{ showToast, success, error, info, warning }}>
      {children}
      <div className="toast-container" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast-item toast-${t.type}`}>
            <div className="toast-icon">
              {t.type === 'success' && <CheckCircle2 />}
              {t.type === 'error' && <AlertCircle />}
              {t.type === 'warning' && <AlertCircle />}
              {t.type === 'info' && <Info />}
            </div>
            <div className="toast-text">{t.message}</div>
            <button className="toast-close" onClick={() => removeToast(t.id)}>
              <X />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    return {
      showToast: (type: ToastType, msg: string) => console.log(`[Toast ${type}]: ${msg}`),
      success: (msg: string) => console.log(`[Toast success]: ${msg}`),
      error: (msg: string) => console.warn(`[Toast error]: ${msg}`),
      info: (msg: string) => console.log(`[Toast info]: ${msg}`),
      warning: (msg: string) => console.warn(`[Toast warning]: ${msg}`)
    }
  }
  return ctx
}
