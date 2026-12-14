# OdontOS · Base para seguir (14/12/2026)

Punto de partida acordado con Agustín después de ordenar la app (versión v4).
Regla de producto: **no prometer lo que la app no hace** y, por ahora, **no sumar módulos de gestión nuevos**: mejorar lo que ya ofrece.

## 1. Qué ofrece hoy (y la landing/propuesta solo dicen esto)
| Área | Qué hace |
| --- | --- |
| Usuarios | Clínica con Dirección, Especialistas y Secretaría. Invitación por email + código de 8 letras. Permisos por rol. |
| Guardado | En la nube por ítem, sin pisarse entre usuarios; avisa si falla, reintenta solo y avisa antes de cerrar con cambios sin subir. |
| Agenda y sala | Turnos por sillón, botón "Llegó", sala de espera y aviso al profesional. |
| Odontograma | Por clic o dictado por voz (español). Rojo = existente, azul = a tratar. Copias del odontograma con nota. |
| Presupuesto | Toma lo marcado en azul con la lista de precios; al hacerse la prestación la pieza pasa a rojo. Envío por WhatsApp. |
| Documentos | Recetas Rp/ con matrícula, examen estomatológico + IHOS, certificado, orden de Dental Scan con registro y aviso de placa faltante. |
| Laboratorio | Órdenes de laboratorio protésico con semáforo. |
| Caja | Caja diaria, cobros y saldos por paciente, liquidación por especialista descontando laboratorio. |

**No ofrece** (no mencionarlo en ventas hasta que exista): copago/obras sociales, planilla del Círculo, firma digital del paciente, alertas de garantía, app para pacientes, lectura de fotos o IA, backups diarios automáticos.

## 2. Cómo trabajar los cambios sin pisarse
1. Cada cambio en una **rama nueva** (`mejora-...`). Nunca editar `main` directo: cada push a `main` sale publicado.
2. **Cambios puntuales**, nunca reemplazar un archivo entero con una versión generada aparte (así se perdieron recetas, IHOS y Dental Scan en noviembre). Al pedirle algo a una IA: "modificá solo la función X en `app/js/modulos.js`".
3. Revisar la **vista previa** de la rama (Vercel la arma sola) con la demo `/app/?demo=1` y con un usuario real.
4. Recién ahí pasar a `main`. Si algo sale mal, se vuelve a la versión anterior desde Vercel.
5. Cambios de base de datos: solo agregar (tablas o columnas nuevas), nunca borrar ni renombrar lo que la app publicada usa.
6. Si se agrega algo que se vende, actualizar la tabla de arriba y la landing en el mismo cambio.

## 3. Mejoras priorizadas (dentro de lo que ya ofrece)
Ideas tomadas de lo que muestra Odonthia y de lo que pide el uso diario.

1. **Leyenda completa del odontograma** — siempre visible, con cada símbolo y color que se usa (corona, endodoncia, implante, ausente, obturación existente/a realizar). Hoy la leyenda tiene solo 3 líneas.
2. **Historial fechado del odontograma** — que cada "copia" guarde el estado real de las piezas (no solo una nota) y se pueda abrir una fecha anterior para comparar con hoy, en modo solo lectura.
3. **Dictado más seguro** — mostrar lo entendido pieza por pieza antes de aplicarlo, permitir corregir una línea y deshacer el último dictado.
4. **Aviso de cambios sin guardar más visible** — ya avisa al cerrar la pestaña; sumar un indicador fijo ("Guardando… / Guardado / Sin conexión, se sube al volver") en el celular y avisar al salir de una ficha con un formulario a medio completar.
5. **Presupuesto** — versiones del presupuesto (enviado / aceptado) y recordatorio para retomar presupuestos enviados que no se aceptaron.
6. **Sala de espera** — tiempo de espera visible y orden de llegada.
7. **Respaldo** — hoy se descarga a mano desde Equipo; sumar un recordatorio semanal a Dirección para descargarlo.

## 4. Antes de cada alta de cliente
- Configurar en Supabase (Authentication → URL Configuration) la dirección de la web principal para que funcione "¿Olvidaste tu contraseña?".
- Crear la clínica con el email de Dirección del cliente e invitar al equipo desde Equipo y Horarios.
