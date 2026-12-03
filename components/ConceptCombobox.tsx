'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Loader2, Plus, Search } from 'lucide-react'

// Campo para elegir un concepto del catálogo o escribir uno nuevo:
// - Al escribir, filtra la lista.
// - Si lo escrito no existe, ofrece "Crear concepto" (queda para próximas veces).
// - Si ya existe (aunque cambien mayúsculas, tildes o espacios), lo selecciona y avisa: no se duplica.

export interface CatalogItem { id: number | string; nombre: string; precio_actual?: number | string | null }

/** Clave para comparar nombres: igual que en el servidor. */
export const conceptKey = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

interface Props {
  placeholder?: string
  catalog: CatalogItem[]
  selectedId: string
  onSelect: (item: CatalogItem) => void
  /** Crea el concepto en el catálogo; devuelve el concepto creado. */
  onCreate: (nombre: string) => Promise<CatalogItem>
}

export function ConceptCombobox({ catalog, selectedId, onSelect, onCreate, placeholder = 'Elige o escribe un trabajo…' }: Props) {
  const selected = catalog.find(c => String(c.id) === String(selectedId))
  const [text, setText] = useState(selected?.nombre || '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'info' | 'ok' | 'error'; text: string } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Si cambia el concepto elegido desde fuera, se muestra su nombre.
  useEffect(() => { if (selected && !open) setText(selected.nombre) }, [selected, open])

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
        if (selected) setText(selected.nombre) // lo escrito sin confirmar se descarta
      }
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [selected])

  const query = conceptKey(text)
  const typing = open && text !== (selected?.nombre ?? '')
  const filtered = useMemo(
    () => (typing && query ? catalog.filter(c => conceptKey(c.nombre).includes(query)) : catalog),
    [catalog, query, typing]
  )
  const exact = query ? catalog.find(c => conceptKey(c.nombre) === query) : undefined
  const canCreate = typing && query.length >= 2 && !exact
  const optionCount = filtered.length + (canCreate ? 1 : 0)

  useEffect(() => { setActive(0) }, [query])
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const choose = (item: CatalogItem, message?: string) => {
    onSelect(item)
    setText(item.nombre)
    setOpen(false)
    setNotice(message ? { tone: 'info', text: message } : null)
  }

  const create = async () => {
    const nombre = text.replace(/\s+/g, ' ').trim()
    if (exact) { choose(exact, `"${exact.nombre}" ya existe: se seleccionó de la lista.`); return }
    setCreating(true)
    try {
      const item = await onCreate(nombre)
      choose(item)
      setNotice({ tone: 'ok', text: `Concepto "${item.nombre}" creado. Ya aparecerá en la lista.` })
    } catch (err: any) {
      // El servidor detectó que ya existe (por ejemplo, lo creó otra persona hace un momento).
      const dup = err?.details?.id != null ? catalog.find(c => String(c.id) === String(err.details.id)) : undefined
      if (dup) choose(dup, `"${dup.nombre}" ya existe: se seleccionó de la lista.`)
      else setNotice({ tone: 'error', text: err?.message || 'No se pudo crear el concepto.' })
    } finally {
      setCreating(false)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(a + 1, optionCount - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
    else if (e.key === 'Escape') { setOpen(false); if (selected) setText(selected.nombre) }
    else if (e.key === 'Enter') {
      if (!open) return
      e.preventDefault() // no enviar el formulario mientras se elige
      if (exact && typing) choose(exact, `"${exact.nombre}" ya existe: se seleccionó de la lista.`)
      else if (active < filtered.length) choose(filtered[active])
      else if (canCreate) create()
    }
  }

  const noticeColor = notice?.tone === 'error' ? '#b91c1c' : notice?.tone === 'ok' ? '#15803d' : '#0369a1'

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <div style={{ position: 'relative' }}>
        <Search style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', width: 14, height: 14, color: '#94a3b8' }} />
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          value={text}
          placeholder={placeholder}
          onFocus={e => { setOpen(true); e.currentTarget.select() }}
          onChange={e => { setText(e.target.value); setOpen(true); setNotice(null) }}
          onKeyDown={onKeyDown}
          style={{
            width: '100%', padding: '8px 32px 8px 30px', borderRadius: 6, border: `1.5px solid ${open ? '#0284c7' : '#cbd5e1'}`,
            fontSize: 13, fontWeight: 700, color: 'var(--navy)', background: '#f8fafc', outline: 'none', boxSizing: 'border-box'
          }}
        />
        <ChevronDown
          onMouseDown={e => { e.preventDefault(); setOpen(o => !o) }}
          style={{ position: 'absolute', right: 10, top: '50%', transform: `translateY(-50%) rotate(${open ? 180 : 0}deg)`, width: 15, height: 15, color: '#64748b', cursor: 'pointer' }}
        />
      </div>

      {open && (
        <div ref={listRef} role="listbox" style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 60, maxHeight: 260, overflowY: 'auto',
          background: '#fff', border: '1.5px solid #cbd5e1', borderRadius: 8, boxShadow: '0 12px 28px rgba(0,0,0,0.14)', padding: 4
        }}>
          {filtered.map((c, i) => {
            const isSel = String(c.id) === String(selectedId)
            return (
              <div
                key={c.id}
                data-index={i}
                role="option"
                aria-selected={isSel}
                onMouseDown={e => { e.preventDefault(); choose(c) }}
                onMouseEnter={() => setActive(i)}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '7px 10px', borderRadius: 6,
                  cursor: 'pointer', fontSize: 13, fontWeight: isSel ? 800 : 600, color: 'var(--navy)',
                  background: i === active ? '#eaf2f8' : 'transparent'
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {isSel ? <Check style={{ width: 13, height: 13, color: '#0284c7' }} /> : <span style={{ width: 13 }} />}
                  {c.nombre}
                </span>
                {c.precio_actual != null && (
                  <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>S/ {Number(c.precio_actual).toFixed(2)}</span>
                )}
              </div>
            )
          })}

          {typing && exact && (
            <div style={{ padding: '7px 10px', fontSize: 11.5, color: '#0369a1', borderTop: filtered.length ? '1px solid #f1f5f9' : 'none' }}>
              "{exact.nombre}" ya existe en la lista: no se puede crear de nuevo.
            </div>
          )}

          {canCreate && (
            <div
              data-index={filtered.length}
              role="option"
              aria-selected={false}
              onMouseDown={e => { e.preventDefault(); if (!creating) create() }}
              onMouseEnter={() => setActive(filtered.length)}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, cursor: creating ? 'wait' : 'pointer',
                fontSize: 13, fontWeight: 800, color: '#15803d',
                background: active === filtered.length ? '#f0fdf4' : 'transparent',
                borderTop: filtered.length ? '1px solid #f1f5f9' : 'none'
              }}
            >
              {creating ? <Loader2 className="spinner-icon" style={{ width: 14, height: 14 }} /> : <Plus style={{ width: 14, height: 14 }} />}
              Crear concepto "{text.replace(/\s+/g, ' ').trim()}"
            </div>
          )}

          {!filtered.length && !canCreate && !exact && (
            <div style={{ padding: '8px 10px', fontSize: 12, color: '#94a3b8' }}>Escribe al menos 2 letras para crear un concepto nuevo.</div>
          )}
        </div>
      )}

      {notice && !open && (
        <small style={{ display: 'block', marginTop: 4, fontSize: 11.5, fontWeight: 600, color: noticeColor }}>{notice.text}</small>
      )}
    </div>
  )
}
