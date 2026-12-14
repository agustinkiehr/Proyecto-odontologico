# OdontOS · Base para seguir (14/12/2026)

Punto de partida acordado con Agustín después de ordenar la app (versión v4).
Regla de producto: **no prometer lo que la app no hace** y, por ahora, **no sumar módulos de gestión nuevos**: mejorar lo que ya ofrece.

## 1. Qué ofrece hoy (y la landing/propuesta solo dicen esto)
| Área | Qué hace |
| --- | --- |
| Usuarios | Clínica con Dirección, Especialistas y Secretaría. Invitación por email + código de 8 letras. Permisos por rol. |
| Guardado | En la nube por ítem, sin pisarse entre usuarios; avisa si falla, reintenta solo y avisa antes de cerrar con cambios sin subir. |
| Agenda y sala | Turnos por sillón, botón "Llegó", sala de espera y aviso al profesional en su pantalla con sonido; el profesional responde "Que pase" y Secretaría lo ve al instante. |
| Odontograma | Por clic o dictado por voz (español). Rojo = existente, azul = a tratar. Copias del odontograma con nota. |
| Presupuesto | Toma lo marcado en azul con la lista de precios; al hacerse la prestación la pieza pasa a rojo. Envío por WhatsApp. |
| Documentos | Recetas Rp/ con matrícula, examen estomatológico + IHOS, certificado, orden de Dental Scan con registro y aviso de placa faltante. |
| Laboratorio | Órdenes de laboratorio protésico con semáforo. |
| Caja | Caja diaria, cobros y saldos por paciente, liquidación por especialista descontando laboratorio. |

**No ofrece** (no mencionarlo en ventas hasta que exista): copago/obras sociales, planilla del Círculo, firma digital del paciente, alertas de garantía, app para pacientes, lectura de fotos o IA, backups diarios automáticos.

## 2. Entornos: staging y producción
| | Producción (clientes) | Staging (equipo) |
| --- | --- | --- |
| Rama de GitHub | `main` | `staging` |
| Dirección | odontos.net.ar · proyecto-odon.vercel.app | proyecto-odon-git-staging-agustin-kiehr.vercel.app (pide entrar con la cuenta de Vercel del equipo) |
| Base Supabase | `Proyecto-odontologico` | **la misma** `Proyecto-odontologico` |
| Clínica | la de cada cliente | **Clínica de prueba (equipo)** |
| Cartel | — | "STAGING · usá solo la Clínica de prueba" |

Decisión del 14/12/2026: staging comparte la base con producción para no sumar costo. La app ya separa los datos por clínica, así que el equipo trabaja solo en **Clínica de prueba (equipo)** y nunca ve ni toca las clínicas de clientes. Pasar a una base aparte (unos US$10/mes en Supabase) cuando entre el segundo cliente o se venga un cambio grande de estructura; `supabase/esquema.sql` ya tiene la estructura para armarla.

- Para sumar a alguien del equipo: en staging, entrar a la Clínica de prueba → **Equipo y Horarios → Usuarios y accesos** → invitar su email como Dirección. Esa persona entra en staging con "Tengo invitación".
- Las cuentas son las mismas en staging y producción (misma base). Si un usuario está en más de una clínica, la app le pregunta a cuál entrar: en staging elegir siempre la de prueba.
- Para volver a cargar la clínica de prueba: `supabase/clinica-de-prueba.sql` (solo agrega, no pisa nada).

## 3. Cómo trabajar los cambios sin pisarse
1. Cada cambio en una **rama nueva** que sale de `staging` (`mejora-...`). Nunca editar `main` directo: cada push a `main` sale publicado a los clientes.
2. **Cambios puntuales**, nunca reemplazar un archivo entero con una versión generada aparte (así se perdieron recetas, IHOS y Dental Scan en noviembre). Al pedirle algo a una IA: "modificá solo la función X en `app/js/modulos.js`".
3. Revisar la **vista previa** de la rama (Vercel la arma sola) con `/app/?demo=1` y con la Clínica de prueba.
4. Pasar la rama a `staging` (pull request a `staging`) y probarlo ahí entre todos.
5. **De staging a producción**: pull request de `staging` a `main`, revisar la lista de abajo y recién ahí unirlo. Si algo sale mal, se vuelve a la versión anterior desde Vercel (Deployments → Instant Rollback).
6. Si se agrega algo que se vende, actualizar la tabla de la sección 1 y la landing en el mismo cambio.

### Cambios de estructura de la base (tablas, columnas, funciones)
Como staging y producción comparten la base, **cualquier cambio de estructura impacta en los clientes en el momento en que se aplica**, aunque el código siga en staging.
- **Solo agregar**: tablas, columnas o funciones nuevas. **Nunca borrar ni renombrar** tablas, columnas o funciones que use la app publicada, ni cambiar qué devuelve una función existente.
- Columnas nuevas con valor por defecto o que acepten vacío, para que la versión publicada siga andando sin saber que existen.
- **Revisado antes de aplicarlo**: escribir el SQL, que otra persona del equipo lo lea, y recién ahí aplicarlo. Anotarlo en `supabase/esquema.sql` en el mismo cambio.
- Nunca correr SQL que toque datos (`update`, `delete`) sobre `odt_items` u otras tablas sin filtrar por la Clínica de prueba.

**Lista antes de pasar a producción**
- [ ] Probado en staging en la Clínica de prueba, con demo y con usuario real (alta, invitación, guardado).
- [ ] Si hubo cambios de base: solo agregan, fueron revisados y están anotados en `supabase/esquema.sql`.
- [ ] La landing y la propuesta no prometen nada nuevo que no esté en la sección 1.

## 4. Mejoras priorizadas (dentro de lo que ya ofrece)
Ideas tomadas de lo que muestra Odonthia y de lo que pide el uso diario.

1. **Leyenda completa del odontograma** — siempre visible, con cada símbolo y color que se usa (corona, endodoncia, implante, ausente, obturación existente/a realizar). Hoy la leyenda tiene solo 3 líneas.
2. **Historial fechado del odontograma** — que cada "copia" guarde el estado real de las piezas (no solo una nota) y se pueda abrir una fecha anterior para comparar con hoy, en modo solo lectura.
3. **Dictado más seguro** — mostrar lo entendido pieza por pieza antes de aplicarlo, permitir corregir una línea y deshacer el último dictado.
4. **Aviso de cambios sin guardar más visible** — ya avisa al cerrar la pestaña; sumar un indicador fijo ("Guardando… / Guardado / Sin conexión, se sube al volver") en el celular y avisar al salir de una ficha con un formulario a medio completar.
5. **Presupuesto** — versiones del presupuesto (enviado / aceptado) y recordatorio para retomar presupuestos enviados que no se aceptaron.
6. **Sala de espera** — tiempo de espera visible y orden de llegada.
7. **Respaldo** — hoy se descarga a mano desde Equipo; sumar un recordatorio semanal a Dirección para descargarlo.

## 5. Antes de cada alta de cliente
- Configurar en Supabase (Authentication → URL Configuration) la dirección de la web principal para que funcione "¿Olvidaste tu contraseña?".
- Crear la clínica con el email de Dirección del cliente e invitar al equipo desde Equipo y Horarios.
