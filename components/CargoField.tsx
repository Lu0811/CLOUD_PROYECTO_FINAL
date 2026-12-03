'use client'

import { useEffect, useMemo, useState } from 'react'
import { employeeService } from '@/services/employeeService'
import { ConceptCombobox, conceptKey, type CatalogItem } from './ConceptCombobox'

/** Campo "Cargo": se elige de la lista o se escribe uno nuevo (queda para la próxima vez, sin duplicar). */
export function CargoField({ value, onChange }: { value: string; onChange: (cargo: string) => void }) {
  const [catalog, setCatalog] = useState<CatalogItem[]>([])

  useEffect(() => {
    employeeService.getCargos().then(setCatalog).catch(err => console.warn('No se pudo cargar los cargos:', err))
  }, [])

  // Un cargo antiguo que no esté en la lista igual se muestra como elegido.
  const items = useMemo(() => {
    if (!value || catalog.some(c => conceptKey(c.nombre) === conceptKey(value))) return catalog
    return [...catalog, { id: `actual:${value}`, nombre: value }]
  }, [catalog, value])
  const selected = items.find(c => conceptKey(c.nombre) === conceptKey(value))

  return (
    <ConceptCombobox
      catalog={items}
      selectedId={selected ? String(selected.id) : ''}
      onSelect={item => onChange(item.nombre)}
      onCreate={async nombre => {
        const item = await employeeService.createCargo(nombre)
        setCatalog(prev => [...prev, item].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))
        return item
      }}
      placeholder="Elige o escribe el cargo…"
    />
  )
}
