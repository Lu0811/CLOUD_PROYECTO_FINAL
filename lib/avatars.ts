export interface AvatarOption {
  id: string
  label: string
  category: 'Femenino' | 'Masculino' | 'Corporativo'
  svgContent: string
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  {
    id: 'mujer_mestizo_joven_0049.webp',
    label: 'mujer_mestizo_joven_0049.webp',
    category: 'Femenino',
    svgContent: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="bg1" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23fed7aa"/><stop offset="100%" stop-color="%23f472b6"/></linearGradient></defs><circle cx="50" cy="50" r="50" fill="url(%23bg1)"/><circle cx="50" cy="42" r="20" fill="%23d97706"/><circle cx="50" cy="45" r="17" fill="%23fed7aa"/><path d="M32 38 Q50 20 68 38 Q50 32 32 38 Z" fill="%2378350f"/><circle cx="43" cy="44" r="2.5" fill="%231e293b"/><circle cx="57" cy="44" r="2.5" fill="%231e293b"/><path d="M45 52 Q50 56 55 52" stroke="%23e11d48" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M22 88 C25 68 40 64 50 64 C60 64 75 68 78 88 Z" fill="%236366f1"/></svg>`
  },
  {
    id: 'mujer_gerente_0018.webp',
    label: 'mujer_gerente_0018.webp',
    category: 'Femenino',
    svgContent: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="bg2" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23e0e7ff"/><stop offset="100%" stop-color="%23c7d2fe"/></linearGradient></defs><circle cx="50" cy="50" r="50" fill="url(%23bg2)"/><circle cx="50" cy="43" r="18" fill="%23fcd34d"/><circle cx="50" cy="45" r="16" fill="%23ffedd5"/><path d="M34 36 Q50 22 66 36 Q50 30 34 36 Z" fill="%23451a03"/><circle cx="44" cy="44" r="2" fill="%230f172a"/><circle cx="56" cy="44" r="2" fill="%230f172a"/><path d="M46 52 Q50 55 54 52" stroke="%23dc2626" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M24 90 C26 70 42 66 50 66 C58 66 74 70 76 90 Z" fill="%230284c7"/></svg>`
  },
  {
    id: 'hombre_administrador_0007.webp',
    label: 'hombre_administrador_0007.webp',
    category: 'Masculino',
    svgContent: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="bg3" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23bae6fd"/><stop offset="100%" stop-color="%237dd3fc"/></linearGradient></defs><circle cx="50" cy="50" r="50" fill="url(%23bg3)"/><path d="M32 36 Q50 16 68 36 Z" fill="%231e293b"/><circle cx="50" cy="45" r="17" fill="%23fed7aa"/><circle cx="43" cy="43" r="2.5" fill="%230f172a"/><circle cx="57" cy="43" r="2.5" fill="%230f172a"/><path d="M45 52 Q50 56 55 52" stroke="%239a3412" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M20 90 C24 68 40 63 50 63 C60 63 76 68 80 90 Z" fill="%230f172a"/></svg>`
  },
  {
    id: 'hombre_ejecutivo_0032.webp',
    label: 'hombre_ejecutivo_0032.webp',
    category: 'Masculino',
    svgContent: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="bg4" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23fef08a"/><stop offset="100%" stop-color="%23fde047"/></linearGradient></defs><circle cx="50" cy="50" r="50" fill="url(%23bg4)"/><path d="M34 34 Q50 18 66 34 Z" fill="%233b82f6"/><circle cx="50" cy="44" r="17" fill="%23fbcfe8"/><circle cx="44" cy="43" r="2.5" fill="%231e1b4b"/><circle cx="56" cy="43" r="2.5" fill="%231e1b4b"/><path d="M46 51 Q50 55 54 51" stroke="%23db2777" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M22 90 C26 69 40 65 50 65 C60 65 74 69 78 90 Z" fill="%231e3a8a"/></svg>`
  },
  {
    id: 'admin_seguridad_0005.webp',
    label: 'admin_seguridad_0005.webp',
    category: 'Corporativo',
    svgContent: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="bg5" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23102f50"/><stop offset="100%" stop-color="%231e40af"/></linearGradient></defs><circle cx="50" cy="50" r="50" fill="url(%23bg5)"/><circle cx="50" cy="50" r="30" fill="%233b82f6" opacity="0.3"/><path d="M50 25 L68 34 V52 C68 64 50 75 50 75 C50 75 32 64 32 52 V34 Z" fill="%2360c8e9"/><path d="M45 50 L48 53 L56 45" stroke="%23102f50" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`
  },
  {
    id: 'rrhh_gerencia_0023.webp',
    label: 'rrhh_gerencia_0023.webp',
    category: 'Corporativo',
    svgContent: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="bg6" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%237c3aed"/><stop offset="100%" stop-color="%23a855f7"/></linearGradient></defs><circle cx="50" cy="50" r="50" fill="url(%23bg6)"/><circle cx="50" cy="40" r="16" fill="%23ffffff"/><path d="M26 82 C28 64 40 60 50 60 C60 60 72 64 74 82 Z" fill="%23ffffff"/><circle cx="50" cy="40" r="12" fill="%23ede9fe"/></svg>`
  }
]

export function getAvatarUrl(avatarId?: string): string {
  if (!avatarId) return AVATAR_OPTIONS[0].svgContent
  const found = AVATAR_OPTIONS.find(a => a.id === avatarId)
  if (found) return found.svgContent
  if (avatarId.startsWith('data:') || avatarId.startsWith('http') || avatarId.startsWith('/')) {
    return avatarId
  }
  return AVATAR_OPTIONS[0].svgContent
}
