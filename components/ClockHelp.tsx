'use client'

import { ChevronDown, LifeBuoy } from 'lucide-react'

// Guía de solución de problemas: "¿No aparece tu reloj?". Cada punto es una causa
// probable con lo que hay que revisar, en el orden en que conviene revisarlo.

const STEPS: Array<{ title: string; body: React.ReactNode }> = [
  {
    title: 'El reloj está apagado o en reposo',
    body: <>Revisa que la pantalla del reloj esté encendida. Si está en reposo, tócala o pon un dedo para que se active y vuelve a buscar.</>
  },
  {
    title: 'No está conectado con cable al router',
    body: <>El reloj debe estar conectado con <strong>cable de red</strong> al <strong>mismo router</strong> que esta PC. Revisa que la lucecita del puerto (en el reloj o en el router) esté encendida. No sirve si solo está conectado por USB.</>
  },
  {
    title: 'El reloj está en otra red (su IP no coincide)',
    body: null // depende de la red de esta PC: se arma abajo
  },
  {
    title: 'Otro programa está usando el reloj',
    body: <>Si en alguna PC está abierto el programa del fabricante (por ejemplo <strong>ZKTime</strong> o <strong>ZKBio</strong>) conectado al reloj, ciérralo: el reloj atiende a uno a la vez.</>
  },
  {
    title: 'El reloj usa otro puerto',
    body: <>La búsqueda usa el puerto normal de estos relojes, el <strong>4370</strong>. Revísalo en <strong>Menú → Comunicación → Ethernet → Puerto</strong> y, si es otro, ponlo en 4370.</>
  },
  {
    title: 'Sigue sin aparecer',
    body: <>Reinicia el reloj y el router (apágalos 30 segundos), espera 2 minutos y vuelve a buscar. Mientras tanto, la asistencia se puede cargar con la <strong>Plantilla de Excel</strong> en Asistencia: no se pierde nada, el reloj guarda las marcaciones en su memoria y se traen cuando vuelva.</>
  }
]

export function ClockHelp({ redes, open }: { redes: string[]; open?: boolean }) {
  const red = redes[0] ? redes[0].replace('.0/24', '') : null
  const networkStep = (
    <>
      Esta PC está en la red <strong>{red ? `${red}.x` : '—'}</strong>. En el reloj entra a <strong>Menú → Comunicación → Ethernet</strong> y mira su
      <strong> Dirección IP</strong>: debe empezar igual{red ? <> (por ejemplo <strong>{red}.201</strong>)</> : null}.
      <br />Lo más fácil es activar <strong>DHCP: Sí</strong> en esa misma pantalla, así el router le da una dirección correcta sola.
      Si no tiene DHCP, cambia la dirección a una que empiece como la de esta PC y que no use otro equipo.
    </>
  )

  return (
    <details open={open} style={{ border: '1px solid #e2e8f0', borderRadius: 12, background: '#fff' }}>
      <summary style={{ listStyle: 'none', cursor: 'pointer', padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <LifeBuoy style={{ width: 18, height: 18, color: '#2f6690' }} />
        <strong style={{ fontSize: 14, color: 'var(--navy)', flex: 1 }}>¿No aparece tu reloj? Revisa estas causas</strong>
        <ChevronDown style={{ width: 16, height: 16, color: '#64748b' }} />
      </summary>
      <ol style={{ margin: 0, padding: '0 18px 16px 18px', listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {STEPS.map((s, i) => (
          <li key={s.title} style={{ display: 'flex', gap: 10, padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #eef2f6' }}>
            <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#eaf2f8', color: 'var(--navy)', display: 'grid', placeItems: 'center', fontSize: 11.5, fontWeight: 800, flexShrink: 0 }}>{i + 1}</span>
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--navy)' }}>{s.title}</div>
              <div style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.55, marginTop: 2 }}>{i === 2 ? networkStep : s.body}</div>
            </div>
          </li>
        ))}
      </ol>
      <div style={{ padding: '0 18px 16px', fontSize: 12, color: '#64748b' }}>
        <strong>Si aparece pero pide clave:</strong> la clave de comunicación se ve en el reloj en <strong>Menú → Comunicación → Clave (Comm Key)</strong>.
        Es un número; si nadie la cambió, suele ser 0.
      </div>
    </details>
  )
}
