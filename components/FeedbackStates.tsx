'use client'

import React from 'react'
import { Loader2, AlertCircle, Inbox, RefreshCw } from 'lucide-react'

export function LoadingState({ message = 'Cargando datos...' }: { message?: string }) {
  return (
    <div className="feedback-state loading-state">
      <Loader2 className="spinner-icon" />
      <p>{message}</p>
    </div>
  )
}

export function EmptyState({
  title = 'No se encontraron registros',
  description = 'No hay información disponible para este filtro o periodo.',
  action
}: {
  title?: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div className="feedback-state empty-state">
      <div className="feedback-icon empty">
        <Inbox />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div className="feedback-action">{action}</div>}
    </div>
  )
}

export function ErrorState({
  message = 'No fue posible cargar la información desde el servidor.',
  onRetry
}: {
  message?: string
  onRetry?: () => void
}) {
  return (
    <div className="feedback-state error-state">
      <div className="feedback-icon error">
        <AlertCircle />
      </div>
      <h3>Ocurrió un inconveniente</h3>
      <p>{message}</p>
      {onRetry && (
        <button className="outline-btn" onClick={onRetry}>
          <RefreshCw /> Reintentar
        </button>
      )}
    </div>
  )
}
