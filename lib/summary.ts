// Smart summary of the whole schedule: what is done, what is in progress,
// what is late and what is coming up. Runs on the server only.
//
// 1. `analyze` turns the raw DB rows into a compact, already-classified snapshot.
// 2. `writeSummaryWithAI` asks Claude to write the summary from that snapshot
//    (only when ANTHROPIC_API_KEY is set).
// 3. `writeSummaryWithRules` writes a plain summary without AI; it is the
//    fallback when there is no key or the API call fails.
//
// Both writers produce the same tiny format the UI renders:
//   "## Heading" lines, "- bullet" lines and plain paragraphs.
import Anthropic from '@anthropic-ai/sdk'
import { businessDaysBetween, endDateOf, parseLocal, todayYMD } from './dates'

// ── Input rows (what the route loads from Prisma) ─────────────────────────────
export type SummaryTaskRow = {
  name: string; startDate: string; duration: number; notes: string
  completed: boolean; completedAt: string | null; archived: boolean
  dayNotes: { date: string; title: string; text: string; author: string; _count: { files: number } }[]
  noteEntries: { text: string; color: string; author: string; createdAt: Date }[]
}
export type SummaryMeetingRow = { name: string; reason: string; date: string; time: string }

// ── Snapshot ──────────────────────────────────────────────────────────────────
type Status = 'completada' | 'vencida' | 'en curso' | 'por iniciar'

export type TaskSnapshot = {
  nombre: string
  estado: Status
  inicio: string
  vencimiento: string
  duracionDiasHabiles: number
  diasHabilesTranscurridos: number
  diasHabilesRestantes: number
  diasHabilesDeRetraso: number
  completadaEl: string | null
  descripcion: string
  diasConEvidencia: number
  ultimaEvidencia: string | null
  diasHabilesSinEvidencia: string[] // past business days in range with no evidence (not completed tasks only)
  evidencias: { fecha: string; titulo: string; texto: string; autor: string; archivos: number }[]
  notas: { fecha: string; tipo: string; autor: string; texto: string }[]
}

export type Snapshot = {
  hoy: string
  totales: { activas: number; completadas: number; enCurso: number; vencidas: number; porIniciar: number; archivadas: number }
  tareas: TaskSnapshot[]
  proximasJuntas: SummaryMeetingRow[]
}

const NOTE_LABEL: Record<string, string> = {
  purple: 'General', green: 'Avance', blue: 'Info', yellow: 'Alerta', red: 'Urgente',
}

export function analyze(tasks: SummaryTaskRow[], meetings: SummaryMeetingRow[], today = todayYMD()): Snapshot {
  const active = tasks.filter(t => !t.archived)

  const tareas: TaskSnapshot[] = active.map(t => {
    const end = endDateOf(t.startDate, t.duration)
    const range = businessDaysBetween(t.startDate, end)
    const elapsed = range.filter(d => d <= today)
    const estado: Status = t.completed ? 'completada'
      : today > end ? 'vencida'
      : today < t.startDate ? 'por iniciar'
      : 'en curso'

    const evidenceDates = new Set(t.dayNotes.map(n => n.date))
    const sortedEvidence = [...t.dayNotes].sort((a, b) => a.date.localeCompare(b.date))
    // Business days after the end date that the task is late by (today counts once it has started).
    const lateDays = estado === 'vencida' ? businessDaysBetween(end, today).length - 1 : 0

    return {
      nombre: t.name,
      estado,
      inicio: t.startDate,
      vencimiento: end,
      duracionDiasHabiles: t.duration,
      diasHabilesTranscurridos: Math.min(elapsed.length, t.duration),
      diasHabilesRestantes: t.completed ? 0 : range.filter(d => d > today).length,
      diasHabilesDeRetraso: lateDays,
      completadaEl: t.completedAt,
      descripcion: t.notes.trim(),
      diasConEvidencia: evidenceDates.size,
      ultimaEvidencia: sortedEvidence.at(-1)?.date ?? null,
      diasHabilesSinEvidencia: t.completed ? [] : elapsed.filter(d => !evidenceDates.has(d)),
      evidencias: sortedEvidence.map(n => ({
        fecha: n.date, titulo: n.title.trim(), texto: n.text.trim(), autor: n.author, archivos: n._count.files,
      })),
      notas: t.noteEntries.map(n => ({
        fecha: n.createdAt.toISOString().slice(0, 10),
        tipo: NOTE_LABEL[n.color] ?? 'General',
        autor: n.author,
        texto: n.text.trim(),
      })),
    }
  })

  const count = (s: Status) => tareas.filter(t => t.estado === s).length
  return {
    hoy: today,
    totales: {
      activas: tareas.length,
      completadas: count('completada'),
      enCurso: count('en curso'),
      vencidas: count('vencida'),
      porIniciar: count('por iniciar'),
      archivadas: tasks.length - active.length,
    },
    tareas,
    proximasJuntas: meetings.filter(m => m.date >= today),
  }
}

// ── Rule-based writer ─────────────────────────────────────────────────────────
const MONTHS = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic']
const fmt = (ymd: string) => { const d = parseLocal(ymd); return `${d.getDate()} ${MONTHS[d.getMonth()]}` }
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function writeSummaryWithRules(s: Snapshot): string {
  const { totales: t } = s
  const out: string[] = []

  out.push('## Panorama general')
  if (t.activas === 0) {
    out.push('No hay tareas activas en el cronograma.')
  } else {
    const pct = Math.round((t.completadas / t.activas) * 100)
    out.push(
      `Hay ${plural(t.activas, 'tarea activa', 'tareas activas')}: ${t.completadas} completadas (${pct}%), ` +
      `${t.enCurso} en curso, ${t.vencidas} vencidas y ${t.porIniciar} por iniciar.` +
      (t.archivadas ? ` Además hay ${plural(t.archivadas, 'tarea archivada', 'tareas archivadas')}.` : ''),
    )
  }

  const late = s.tareas.filter(x => x.estado === 'vencida').sort((a, b) => b.diasHabilesDeRetraso - a.diasHabilesDeRetraso)
  if (late.length) {
    out.push('', '## Requiere atención')
    for (const x of late) {
      out.push(`- ${x.nombre}: venció el ${fmt(x.vencimiento)} (${plural(x.diasHabilesDeRetraso, 'día hábil', 'días hábiles')} de retraso).`)
    }
  }

  const running = s.tareas.filter(x => x.estado === 'en curso').sort((a, b) => a.vencimiento.localeCompare(b.vencimiento))
  if (running.length) {
    out.push('', '## En curso')
    for (const x of running) {
      const missing = x.diasHabilesSinEvidencia.length
      const ev = x.diasConEvidencia === 0 ? 'sin evidencias registradas'
        : missing > 0 ? `${plural(missing, 'día', 'días')} sin evidencia`
        : 'evidencia al día'
      const left = x.diasHabilesRestantes === 0 ? 'vence hoy' : `vence el ${fmt(x.vencimiento)} (quedan ${plural(x.diasHabilesRestantes, 'día hábil', 'días hábiles')})`
      out.push(`- ${x.nombre}: ${left}; ${ev}.`)
    }
  }

  const done = s.tareas.filter(x => x.estado === 'completada')
    .sort((a, b) => (b.completadaEl ?? '').localeCompare(a.completadaEl ?? ''))
  if (done.length) {
    out.push('', '## Completado')
    for (const x of done) {
      const when = x.completadaEl ? ` el ${fmt(x.completadaEl)}` : ''
      const onTime = x.completadaEl && x.completadaEl > x.vencimiento ? ' (después del vencimiento)' : ''
      out.push(`- ${x.nombre}: completada${when}${onTime}.`)
    }
  }

  const upcoming = s.tareas.filter(x => x.estado === 'por iniciar').sort((a, b) => a.inicio.localeCompare(b.inicio))
  if (upcoming.length) {
    out.push('', '## Por iniciar')
    for (const x of upcoming) out.push(`- ${x.nombre}: inicia el ${fmt(x.inicio)} y vence el ${fmt(x.vencimiento)}.`)
  }

  const urgent = s.tareas.flatMap(x => x.notas.filter(n => n.tipo === 'Urgente' || n.tipo === 'Alerta').map(n => ({ x, n })))
    .filter(({ x }) => x.estado !== 'completada')
  if (urgent.length) {
    out.push('', '## Alertas en notas')
    for (const { x, n } of urgent) out.push(`- ${x.nombre} (${n.tipo.toLowerCase()}, ${n.autor}): ${n.texto}`)
  }

  if (s.proximasJuntas.length) {
    out.push('', '## Próximas juntas')
    for (const m of s.proximasJuntas) out.push(`- ${fmt(m.date)} a las ${m.time}: ${m.name} — ${m.reason}`)
  }

  return out.join('\n')
}

// ── AI writer ─────────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `Eres el asistente del cronograma del equipo de TI de MB Signature Properties.
Recibes un JSON con el estado de todas las tareas activas: fechas, estado ya calculado, evidencias diarias (lo que el equipo registró cada día), notas y próximas juntas. Las fechas están en formato AAAA-MM-DD y los días son hábiles (lunes a viernes).

Escribe en español un resumen ejecutivo para el líder del equipo que explique qué se ha hecho y qué está pendiente. Basa cada afirmación en los datos; no inventes avances ni causas. Usa las evidencias y notas para decir qué se hizo concretamente, no solo cuántos registros hay.

Formato obligatorio (el texto se muestra tal cual, sin markdown adicional):
- Secciones con líneas que empiezan con "## ". Usa estas, en este orden, y omite las que no apliquen: "## Panorama general", "## Requiere atención", "## Avances recientes", "## Pendiente", "## Próximas juntas".
- Viñetas con líneas que empiezan con "- ". Nada de negritas, tablas ni encabezados de otro nivel.
- "Panorama general" es un párrafo de 2 a 3 oraciones con los números clave.
- "Requiere atención": tareas vencidas, tareas en curso sin evidencia reciente y notas de tipo Alerta o Urgente. Di por qué importa cada una.
- "Avances recientes": lo completado y lo que muestran las evidencias más recientes.
- "Pendiente": lo que falta por hacer en tareas en curso y por iniciar, con su fecha de vencimiento.
- Escribe las fechas como "12 nov". Sé conciso: una línea por viñeta.`

export async function writeSummaryWithAI(s: Snapshot): Promise<string> {
  const client = new Anthropic()
  const response = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    output_config: { effort: 'medium' },
    // If the request is declined by a safety classifier, the API retries it on a fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: `Datos del cronograma:\n${JSON.stringify(s)}` }],
  })

  if (response.stop_reason === 'refusal') throw new Error('El modelo no generó el resumen (refusal).')
  const text = response.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('').trim()
  if (!text) throw new Error('El modelo devolvió una respuesta vacía.')
  return text
}
