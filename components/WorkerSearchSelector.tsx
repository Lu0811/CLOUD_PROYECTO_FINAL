'use client'

import React, { useState, useRef, useEffect, useMemo } from 'react'
import { Search, User, X, Check, ArrowRight, UserCheck } from 'lucide-react'

export interface WorkerOption {
  id: string
  dni: string
  nombres?: string
  apellidos?: string
  name: string
  cargo?: string
  role?: string
  tipo_pago?: string
  paymentType?: string
  sueldo_mensual?: number
  tarifa_hora_regular?: number
}

interface WorkerSearchSelectorProps {
  employees: WorkerOption[]
  selectedWorkerId: string
  onSelectWorker: (id: string) => void
  label?: string
  compact?: boolean
}

export function WorkerSearchSelector({
  employees = [],
  selectedWorkerId,
  onSelectWorker,
  label = 'Trabajador:',
  compact = false
}: WorkerSearchSelectorProps) {
  const [isSearching, setIsSearching] = useState(false)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const activeWorker = useMemo(() => {
    return employees.find(e => String(e.id) === String(selectedWorkerId)) || employees[0] || null
  }, [employees, selectedWorkerId])

  const filtered = useMemo(() => {
    if (!query.trim()) return employees
    const q = query.toLowerCase().trim()
    return employees.filter(e => {
      const name = (e.name || `${e.nombres || ''} ${e.apellidos || ''}`).toLowerCase()
      const dni = (e.dni || '').toLowerCase()
      const role = (e.cargo || e.role || '').toLowerCase()
      return name.includes(q) || dni.includes(q) || role.includes(q)
    })
  }, [employees, query])

  useEffect(() => {
    if (isSearching) {
      inputRef.current?.focus()
    }
  }, [isSearching])

  // Cerrar al hacer clic fuera
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsSearching(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleSelect = (id: string) => {
    onSelectWorker(id)
    setIsSearching(false)
    setQuery('')
  }

  const getModalityLabel = (w: WorkerOption) => {
    const isFijo = w.tipo_pago === 'SUELDO_FIJO' || w.paymentType === 'SUELDO_FIJO'
    return isFijo ? 'Sueldo Fijo' : 'Por Horas'
  }

  return (
    <div ref={containerRef} style={{ position: 'relative', width: compact ? 'auto' : '100%', maxWidth: compact ? 380 : 540 }}>
      {!isSearching && activeWorker ? (
        /* TARJETA DEL TRABAJADOR ACTIVO CON BOTÓN CLARO PARA BUSCAR */
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          background: '#ffffff',
          border: '1.5px solid #cbd5e1',
          borderRadius: 8,
          padding: '6px 12px',
          boxShadow: '0 1px 4px rgba(0,0,0,0.04)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, overflow: 'hidden' }}>
            <div style={{
              width: 34,
              height: 34,
              borderRadius: 6,
              background: 'var(--navy)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 13,
              flexShrink: 0
            }}>
              <User style={{ width: 18, height: 18 }} />
            </div>
            <div style={{ overflow: 'hidden' }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                {label}
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--navy)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                {activeWorker.name || `${activeWorker.nombres} ${activeWorker.apellidos}`}
              </div>
              <div style={{ fontSize: 10.5, color: '#64748b', fontWeight: 600 }}>
                DNI: <strong>{activeWorker.dni}</strong> &bull; Condición: <span style={{ color: '#0369a1', fontWeight: 700 }}>{getModalityLabel(activeWorker)}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsSearching(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#f1f5f9',
              border: '1.5px solid #cbd5e1',
              color: 'var(--navy)',
              borderRadius: 6,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease'
            }}
            title="Buscar otro trabajador"
          >
            <Search style={{ width: 13, height: 13, color: 'var(--navy)' }} />
            Buscar trabajador
          </button>
        </div>
      ) : (
        /* CAMPO DE BÚSQUEDA INTERACTIVO EN TIEMPO REAL */
        <div style={{ position: 'relative' }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: '#ffffff',
            border: '2px solid #0284c7',
            borderRadius: 8,
            padding: '7px 12px',
            boxShadow: '0 4px 12px rgba(2, 132, 199, 0.15)'
          }}>
            <Search style={{ width: 16, height: 16, color: '#0284c7', flexShrink: 0 }} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Escribe el nombre o DNI del trabajador..."
              style={{
                width: '100%',
                border: 'none',
                outline: 'none',
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--navy)',
                background: 'transparent'
              }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }}
              >
                <X style={{ width: 14, height: 14 }} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setIsSearching(false)
                setQuery('')
              }}
              style={{
                background: '#f1f5f9',
                border: '1px solid #cbd5e1',
                borderRadius: 4,
                padding: '3px 8px',
                fontSize: 11,
                fontWeight: 700,
                color: '#64748b',
                cursor: 'pointer'
              }}
            >
              Cancelar
            </button>
          </div>

          {/* LISTA FLOTANTE DE RESULTADOS */}
          <div style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            background: '#ffffff',
            border: '1.5px solid #cbd5e1',
            borderRadius: 8,
            boxShadow: '0 12px 28px rgba(0,0,0,0.15)',
            maxHeight: 260,
            overflowY: 'auto',
            zIndex: 9999
          }}>
            <div style={{ padding: '6px 12px', fontSize: 10.5, fontWeight: 800, color: '#64748b', background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
              RESULTADOS ({filtered.length}) &bull; HAZ CLIC PARA SELECCIONAR:
            </div>
            {filtered.length === 0 ? (
              <div style={{ padding: '16px', textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
                No se encontró ningún trabajador con &quot;<strong>{query}</strong>&quot;
              </div>
            ) : (
              filtered.map(emp => {
                const isSelected = String(emp.id) === String(selectedWorkerId)
                const fullName = emp.name || `${emp.nombres} ${emp.apellidos}`
                return (
                  <div
                    key={emp.id}
                    onClick={() => handleSelect(emp.id)}
                    style={{
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      borderBottom: '1px solid #f1f5f9',
                      cursor: 'pointer',
                      background: isSelected ? '#eff6ff' : '#ffffff',
                      transition: 'background 0.1s ease'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                    onMouseLeave={(e) => e.currentTarget.style.background = isSelected ? '#eff6ff' : '#ffffff'}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{
                        width: 28,
                        height: 28,
                        borderRadius: 6,
                        background: isSelected ? '#1d4ed8' : '#e2e8f0',
                        color: isSelected ? '#ffffff' : '#334155',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 11,
                        fontWeight: 800
                      }}>
                        {fullName.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 800, color: isSelected ? '#1d4ed8' : 'var(--navy)' }}>
                          {fullName}
                        </div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>
                          DNI {emp.dni} &bull; {emp.cargo || emp.role || 'Personal'} &bull; <strong style={{ color: '#0369a1' }}>{getModalityLabel(emp)}</strong>
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <span style={{ fontSize: 11, fontWeight: 800, color: '#1d4ed8', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Check style={{ width: 14, height: 14 }} /> Seleccionado
                      </span>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
