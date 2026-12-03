'use client'

import { useEffect, useState } from 'react'
import { Building2, Loader2, Save, Undo2 } from 'lucide-react'
import { companyService, type CompanyInfo } from '@/services/companyService'
import { useToast } from '@/hooks/useToast'
import { LoadingState } from './FeedbackStates'

// Administración → Datos de la empresa: lo que sale en el encabezado de los
// tickets de pago, constancias y recibos de gratificación.

type Form = Pick<CompanyInfo, 'razonSocial' | 'nombreComercial' | 'ruc' | 'direccion' | 'telefono'>

const pick = (c: CompanyInfo): Form => ({
  razonSocial: c.razonSocial, nombreComercial: c.nombreComercial, ruc: c.ruc, direccion: c.direccion, telefono: c.telefono
})

function rucProblem(ruc: string) {
  const v = ruc.replace(/\s/g, '')
  if (!v) return null
  if (!/^\d+$/.test(v)) return 'Solo números.'
  if (v.length !== 11) return `Debe tener 11 dígitos (tiene ${v.length}).`
  if (!/^(10|15|17|20)/.test(v)) return 'Debe empezar con 10, 15, 17 o 20.'
  return null
}

export function CompanyView() {
  const toast = useToast()
  const [saved, setSaved] = useState<CompanyInfo | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    companyService.load().then(c => { setSaved(c); setForm(pick(c)) })
  }, [])

  if (!form || !saved) return <LoadingState message="Cargando datos de la empresa..." />

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => f && ({ ...f, [k]: e.target.value }))
  const dirty = JSON.stringify(form) !== JSON.stringify(pick(saved))
  const rucError = rucProblem(form.ruc)
  const nameError = form.razonSocial.trim().length < 2 ? 'Escribe la razón social.' : null
  const brand = (form.nombreComercial.trim() || form.razonSocial.trim() || 'NOMBRE DE LA EMPRESA').toUpperCase()

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (nameError || rucError) return toast.error(nameError || `RUC: ${rucError}`)
    setSaving(true)
    try {
      const c = await companyService.update({ ...form, ruc: form.ruc.replace(/\s/g, '') })
      setSaved(c)
      setForm(pick(c))
      toast.success('Datos guardados. Los próximos reportes ya salen con estos datos.')
    } catch (err: any) {
      toast.error(err.message || 'No se pudieron guardar los datos')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ui-stack">
      <div>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: 'var(--navy)' }}>Datos de la empresa</h1>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
          Salen en el encabezado de los tickets de pago, constancias y recibos de gratificación.
        </p>
      </div>

      <div className="company-layout">
        <form className="ui-card" onSubmit={save}>
          <div className="ui-card-head">
            <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Building2 style={{ width: 17, height: 17 }} /> Empresa</h2>
            {saved.actualizadoPor && saved.actualizadoAt && (
              <span className="ui-subtle">
                Última modificación: {saved.actualizadoPor} · {new Date(saved.actualizadoAt).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            )}
          </div>
          <div className="ui-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="form-group">
              <label>Razón social *</label>
              <input value={form.razonSocial} onChange={set('razonSocial')} maxLength={150} placeholder="Ej.: Mi Empresa E.I.R.L." />
              <small className="form-hint" style={{ marginTop: 2 }}>El nombre legal, como figura en SUNAT. Va en las firmas de los recibos.</small>
            </div>
            <div className="form-group">
              <label>Nombre comercial</label>
              <input value={form.nombreComercial} onChange={set('nombreComercial')} maxLength={100} placeholder="Ej.: Mi Empresa" />
              <small className="form-hint" style={{ marginTop: 2 }}>El nombre grande del ticket. Si lo dejas vacío, se usa la razón social.</small>
            </div>
            <div className="form-grid-2">
              <div className="form-group">
                <label>RUC</label>
                <input value={form.ruc} onChange={set('ruc')} inputMode="numeric" maxLength={14} placeholder="11 dígitos"
                  style={rucError ? { borderColor: 'var(--bad)' } : undefined} />
                {rucError && <small style={{ color: 'var(--bad)', fontSize: 11.5 }}>{rucError}</small>}
              </div>
              <div className="form-group">
                <label>Teléfono</label>
                <input value={form.telefono} onChange={set('telefono')} maxLength={40} placeholder="Ej.: 987 654 321" />
              </div>
            </div>
            <div className="form-group">
              <label>Dirección</label>
              <input value={form.direccion} onChange={set('direccion')} maxLength={200} placeholder="Ej.: Jr. Lima 123, Huancayo" />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
              <button type="button" className="ui-btn" disabled={!dirty || saving} onClick={() => setForm(pick(saved))}>
                <Undo2 /> Descartar cambios
              </button>
              <button type="submit" className="ui-btn primary" disabled={!dirty || saving || Boolean(nameError || rucError)}>
                {saving ? <Loader2 className="spinner-icon" /> : <Save />} Guardar
              </button>
            </div>
          </div>
        </form>

        <div className="ui-card">
          <div className="ui-card-head"><h3>Así se verá en el ticket</h3></div>
          <div className="ui-card-body" style={{ display: 'flex', justifyContent: 'center', background: 'var(--surface-2)', borderRadius: '0 0 12px 12px' }}>
            <div className="company-ticket-preview">
              <div className="ctp-brand">{brand}</div>
              {form.razonSocial.trim() && form.razonSocial.trim().toUpperCase() !== brand && <div className="ctp-sub">{form.razonSocial.trim()}</div>}
              {form.ruc.trim() && <div className="ctp-sub">R.U.C. {form.ruc.replace(/\s/g, '')}</div>}
              {form.direccion.trim() && <div className="ctp-sub">{form.direccion.trim()}</div>}
              {form.telefono.trim() && <div className="ctp-sub">Tel: {form.telefono.trim()}</div>}
              <div className="ctp-divider" />
              <div className="ctp-title">TICKET DE PAGO DE HABERES</div>
              <div className="ctp-sub">PERIODO: <strong>NOVIEMBRE 2026</strong></div>
              <div className="ctp-divider" />
              <div className="ctp-row"><span>TRABAJADOR:</span><span>…</span></div>
              <div className="ctp-row"><span>TOTAL:</span><span>S/ …</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
