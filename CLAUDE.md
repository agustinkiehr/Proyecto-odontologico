# OdontOS · Plataforma de gestión odontológica (sobrinos)

Contexto para cualquier persona (o IA) que trabaje en este repo. Si se decide algo nuevo con una clínica, anotalo acá.

## Quiénes somos
- **sobrinos** (agencia): Agustín y Gabi.
- Vertical: clínicas y policonsultorios odontológicos de Mar del Plata, con flujo hacia centros de imágenes (Dental Scan).

## Cómo está armado
Sitio estático en Vercel (proyecto `proyecto-odon`). Cada push a `main` se publica solo a los clientes; la rama `staging` es el entorno de prueba del equipo: comparte la base con producción y trabaja solo en la Clínica de prueba (ver docs/BASE.md, sección 2).

| Ruta | Archivo | Qué es |
| --- | --- | --- |
| `/` | `app/index.html` | Ingreso y app (vía `vercel.json`; `/app/` también funciona) |
| `/landing` | `landing/index.html` | Landing comercial |
| | `app/js/app.js` | Núcleo: estado, vistas y acciones |
| | `app/js/modulos.js` | Turnos, cobros, presupuesto por ítems conectado al odontograma, PIN, recetas, IHOS, sala de espera |
| | `app/js/nube.js` | Ingreso, usuarios por clínica, invitaciones y guardado en Supabase |
| `/?demo=1` | | Abre directo la clínica demo (queda solo en ese navegador) |

Sin build ni dependencias: Tailwind y supabase-js por CDN.

## Usuarios y datos (Supabase `Proyecto-odontologico`)
- `odt_clinics`, `odt_members` (rol: `director`, `profesional`, `secretaria`), `odt_invites` (código de 8 letras, un solo uso).
- `odt_items`: cada paciente, turno, cobro, etc. es una fila con `version`. Se escribe solo con la función `odt_save_items`, que no pisa una versión más nueva: el navegador combina los cambios campo por campo.
- Las placas Rx se guardan como ítems aparte (`kind = 'rx'`) para que guardar un paciente no suba todas sus imágenes.
- Tablas viejas (`clinic_workspaces`, `clinics`, `profiles`, `patients`, `treatments`, `appointments`) quedan sin uso; no borrarlas. Desde la pantalla "Tu usuario todavía no está en ninguna clínica" se puede recuperar un consultorio guardado en `clinic_workspaces`.

## Cómo dar de alta una clínica
1. La persona de Dirección entra a la raíz del sitio → "Crear consultorio".
2. En **Equipo y Horarios → Usuarios y accesos** invita por email y rol. Se genera un código.
3. Cada invitado entra a la raíz del sitio → "Tengo invitación", con ese email, una contraseña y el código.

## Base para seguir
Qué ofrece hoy, cómo trabajar y mejoras priorizadas: [docs/BASE.md](docs/BASE.md). Leerlo antes de prometer o sumar algo.

## Reglas para editar
- **No reemplazar archivos enteros** con una versión generada aparte: así se perdieron recetas, IHOS y Dental Scan en noviembre. Pedir cambios puntuales.
- Trabajar en una rama que sale de `staging`, probar en staging y recién después pasar a `main`.
- Mantener la estética: Inter, azul `#2563EB`, tarjetas blancas `rounded-2xl` con borde `slate-200`.
- Fechas visibles en formato argentino (dd/mm).
