// Builds and downloads a PDF report of one task: summary, description, every
// date of the task with its evidence description, and the task's notes.
// Runs in the browser only (jsPDF is imported lazily from the click handler).
import { businessDaysBetween, endDateOf, parseLocal, todayYMD } from './dates'

export type ReportDayNote = {
  id: string; date: string; title: string; text: string; author: string
  _count: { files: number }
}
export type ReportNote = { id: string; text: string; color: string; author: string; createdAt: string }
export type ReportTask = {
  id: string; name: string; startDate: string; duration: number; notes: string
  completed: boolean; completedAt: string | null; archived: boolean
  noteEntries: ReportNote[]; dayNotes: ReportDayNote[]
}

// ── Look ──────────────────────────────────────────────────────────────────────
const C = {
  ink:      '#1c1c1c',
  dim:      '#6e6e6e',
  faint:    '#a3a3a3',
  line:     '#e6e2d6',
  soft:     '#faf8f2',
  band:     '#161616',
  gold:     '#d4af37',
  goldDeep: '#a88c25',
  goldTint: '#fbf3d9',
  white:    '#ffffff',
}
const STATUS = {
  done:    { label: 'COMPLETADA',  fg: '#15803d', bg: '#e6f6ec' },
  late:    { label: 'VENCIDA',     fg: '#b91c1c', bg: '#fdeaea' },
  waiting: { label: 'POR INICIAR', fg: '#1d4ed8', bg: '#e8effd' },
  active:  { label: 'EN CURSO',    fg: '#8a6d12', bg: '#fbf3d9' },
}
const NOTE_COLORS: Record<string, { accent: string; label: string }> = {
  purple: { accent: '#7c3aed', label: 'General' },
  green:  { accent: '#16a34a', label: 'Avance' },
  blue:   { accent: '#2563eb', label: 'Info' },
  yellow: { accent: '#ca8a04', label: 'Alerta' },
  red:    { accent: '#dc2626', label: 'Urgente' },
}

const MONTHS = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']
const MONTH_AB = ['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC']
const DAYS = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado']
const DAY_AB = ['DOM','LUN','MAR','MIÉ','JUE','VIE','SÁB']

const longDate = (ymd: string) => {
  const d = parseLocal(ymd)
  return `${d.getDate()} de ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

// The built-in PDF fonts only cover Latin-1: map common symbols, drop the rest (emoji etc.).
function clean(s: string): string {
  return s
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-').replace(/…/g, '...').replace(/→/g, '->')
    .replace(/•/g, '·')
    .replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '')
}

// ── Page geometry (mm) ────────────────────────────────────────────────────────
const PW = 210, PH = 297, M = 16, CW = PW - M * 2
const FOOT = 16 // space reserved for the footer
const pt = (size: number) => size * 0.3528 // font size (pt) → mm

export async function downloadTaskReport(task: ReportTask): Promise<void> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })

  const endYMD = endDateOf(task.startDate, task.duration)
  const today = todayYMD()
  const name = clean(task.name)

  const status = task.completed ? STATUS.done
    : today > endYMD ? STATUS.late
    : today < task.startDate ? STATUS.waiting
    : STATUS.active

  const days = businessDaysBetween(task.startDate, endYMD)
  const elapsed = days.filter(d => d <= today).length
  const progress = task.completed ? 100 : Math.round(Math.min(1, elapsed / Math.max(1, task.duration)) * 100)

  // ── helpers ────────────────────────────────────────────────────────────────
  const font = (size: number, style: 'normal' | 'bold' = 'normal', color = C.ink) => {
    doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(color)
  }
  const fill = (color: string) => doc.setFillColor(color)
  let y = 0

  // Slim header for continuation pages.
  const pageTop = () => {
    fill(C.band); doc.rect(0, 0, PW, 12, 'F')
    fill(C.gold); doc.rect(0, 12, PW, 0.8, 'F')
    font(7.5, 'bold', C.gold); doc.setCharSpace(0.8)
    doc.text('CRONOGRAMA', M, 7.6)
    doc.setCharSpace(0)
    font(8, 'normal', '#bdbdbd')
    const short = name.length > 70 ? name.slice(0, 70).trimEnd() + '...' : name
    doc.text(short, PW - M, 7.6, { align: 'right' })
    y = 22
  }
  const ensure = (h: number) => {
    if (y + h > PH - FOOT) { doc.addPage(); pageTop() }
  }
  const sectionTitle = (title: string, extra?: string) => {
    ensure(16)
    fill(C.gold); doc.rect(M, y, 1.2, 5, 'F')
    font(10.5, 'bold', C.ink); doc.setCharSpace(0.6)
    doc.text(title.toUpperCase(), M + 4, y + 4)
    doc.setCharSpace(0)
    if (extra) {
      const w = doc.getTextWidth(title.toUpperCase()) + title.length * 0.6
      font(8.5, 'normal', C.dim); doc.text(extra, M + 4 + w + 3, y + 4)
    }
    y += 10
  }

  // ── Cover header ───────────────────────────────────────────────────────────
  fill(C.band); doc.rect(0, 0, PW, 40, 'F')
  fill(C.gold); doc.rect(0, 40, PW, 1.2, 'F')
  fill(C.gold); doc.rect(M, 11, 1.4, 18, 'F')
  font(17, 'bold', C.gold); doc.setCharSpace(2.2)
  doc.text('CRONOGRAMA', M + 5, 19)
  doc.setCharSpace(1)
  font(7.5, 'normal', '#8f8f8f')
  doc.text('EQUIPO DE TI · MB SIGNATURE PROPERTIES', M + 5, 26.5)
  doc.setCharSpace(0)
  // jsPDF's right alignment ignores character spacing, so place it by hand.
  font(7.5, 'bold', C.gold)
  const rLabel = 'REPORTE DE TAREA'
  const rW = doc.getTextWidth(rLabel) + (rLabel.length - 1) * 1
  doc.setCharSpace(1)
  doc.text(rLabel, PW - M - rW, 19)
  doc.setCharSpace(0)
  font(8, 'normal', '#8f8f8f')
  doc.text(`Generado el ${longDate(today)}`, PW - M, 26.5, { align: 'right' })
  y = 54

  // ── Title + status ─────────────────────────────────────────────────────────
  font(19, 'bold', C.ink)
  const titleLines: string[] = doc.splitTextToSize(name, CW)
  doc.text(titleLines, M, y, { lineHeightFactor: 1.2 })
  y += (titleLines.length - 1) * pt(19) * 1.2 + 6

  const pill = (label: string, fg: string, bg: string, x: number) => {
    font(7.5, 'bold', fg); doc.setCharSpace(0.6)
    const w = doc.getTextWidth(label) + label.length * 0.6 + 7
    fill(bg); doc.roundedRect(x, y, w, 6, 3, 3, 'F')
    doc.text(label, x + 3.5, y + 4.1)
    doc.setCharSpace(0)
    return x + w + 2.5
  }
  let px = pill(status.label, status.fg, status.bg, M)
  if (task.archived) px = pill('ARCHIVADA', '#52525b', '#ececee', px)
  if (task.completed && task.completedAt) {
    font(8.5, 'normal', C.dim); doc.text(`Completada el ${longDate(task.completedAt)}`, px + 1, y + 4.2)
  }
  y += 13

  // ── Summary cards ──────────────────────────────────────────────────────────
  const cards: { label: string; value: string; sub: string; accent?: boolean }[] = [
    { label: 'VENCIMIENTO', value: longDate(endYMD), sub: DAYS[parseLocal(endYMD).getDay()], accent: true },
    { label: 'INICIO', value: longDate(task.startDate), sub: DAYS[parseLocal(task.startDate).getDay()] },
    { label: 'DURACIÓN', value: `${task.duration} ${task.duration === 1 ? 'día hábil' : 'días hábiles'}`, sub: `${task.dayNotes.length} con registro` },
  ]
  const gap = 4, cardW = (CW - gap * 2) / 3, cardH = 22
  cards.forEach((c, i) => {
    const x = M + i * (cardW + gap)
    fill(c.accent ? C.goldTint : C.soft)
    doc.setDrawColor(c.accent ? C.gold : C.line); doc.setLineWidth(0.3)
    doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'FD')
    font(7, 'bold', c.accent ? C.goldDeep : C.dim); doc.setCharSpace(0.8)
    doc.text(c.label, x + 5, y + 6.5)
    doc.setCharSpace(0)
    font(11, 'bold', C.ink); doc.text(c.value, x + 5, y + 13)
    font(8, 'normal', C.dim); doc.text(c.sub, x + 5, y + 18)
  })
  y += cardH + 8

  // ── Progress bar ───────────────────────────────────────────────────────────
  font(7, 'bold', C.dim); doc.setCharSpace(0.8)
  doc.text('AVANCE', M, y)
  doc.setCharSpace(0)
  font(9, 'bold', task.completed ? STATUS.done.fg : C.goldDeep)
  doc.text(`${progress}%`, PW - M, y, { align: 'right' })
  font(8, 'normal', C.dim)
  doc.text(task.completed ? 'Tarea completada' : `${Math.min(elapsed, task.duration)} de ${task.duration} días hábiles transcurridos`, M + 16, y)
  y += 3
  fill('#eeeae0'); doc.roundedRect(M, y, CW, 3.2, 1.6, 1.6, 'F')
  if (progress > 0) {
    fill(task.completed ? '#16a34a' : C.gold)
    doc.roundedRect(M, y, Math.max(3.2, CW * progress / 100), 3.2, 1.6, 1.6, 'F')
  }
  y += 13

  // ── Description ────────────────────────────────────────────────────────────
  const description = clean(task.notes).trim()
  if (description) {
    sectionTitle('Descripción')
    font(9.5, 'normal', '#3a3a3a')
    const lines: string[] = doc.splitTextToSize(description, CW - 10)
    const lh = pt(9.5) * 1.45
    // Long descriptions are split across pages chunk by chunk.
    let i = 0
    while (i < lines.length) {
      ensure(lh + 10)
      const fit = Math.max(1, Math.floor((PH - FOOT - y - 8) / lh))
      const chunk = lines.slice(i, i + fit)
      const h = chunk.length * lh + 7
      fill(C.soft); doc.setDrawColor(C.line); doc.setLineWidth(0.3)
      doc.roundedRect(M, y, CW, h, 2, 2, 'FD')
      font(9.5, 'normal', '#3a3a3a')
      doc.text(chunk, M + 5, y + 5 + pt(9.5) * 0.8, { lineHeightFactor: 1.45 })
      y += h + 4
      i += chunk.length
    }
    y += 4
  }

  // ── Dates ──────────────────────────────────────────────────────────────────
  const byDate = new Map(task.dayNotes.map(n => [n.date, n]))
  // Evidence recorded on a date that is no longer in the range still appears.
  const allDates = [...new Set([...days, ...task.dayNotes.map(n => n.date)])].sort()
  sectionTitle('Fechas de la tarea', `${allDates.length} ${allDates.length === 1 ? 'fecha' : 'fechas'}`)

  const DATE_W = 24, TX = M + DATE_W + 6, TW = CW - DATE_W - 10
  allDates.forEach((ymd, idx) => {
    const note = byDate.get(ymd)
    const d = parseLocal(ymd)
    const isToday = ymd === today
    const isEnd = ymd === endYMD

    const title = note ? clean(note.title).trim() : ''
    const text = note ? clean(note.text).trim() : ''
    font(10, 'bold'); const titleL: string[] = title ? doc.splitTextToSize(title, TW) : []
    font(9, 'normal'); const textL: string[] = text ? doc.splitTextToSize(text, TW) : []
    const files = note?._count.files ?? 0

    const lhT = pt(10) * 1.3, lhB = pt(9) * 1.45
    let contentH = note
      ? (titleL.length ? titleL.length * lhT + 1.5 : 0) + (textL.length ? textL.length * lhB : 0) + (files ? 6 : 0)
      : lhB
    if (note && !titleL.length && !textL.length) contentH = lhB + (files ? 6 : 0)
    const rowH = Math.max(15, contentH + 9)

    ensure(rowH)
    // row background
    fill(isToday ? C.goldTint : idx % 2 === 0 ? C.white : C.soft)
    doc.rect(M, y, CW, rowH, 'F')
    doc.setDrawColor(C.line); doc.setLineWidth(0.2); doc.line(M, y + rowH, M + CW, y + rowH)
    if (note) { fill(C.gold); doc.rect(M, y, 1, rowH, 'F') }

    // date block
    font(15, 'bold', note ? C.ink : C.faint)
    doc.text(String(d.getDate()).padStart(2, '0'), M + 4 + DATE_W / 2 - 2, y + 8, { align: 'center' })
    font(6.5, 'bold', note ? C.goldDeep : C.faint); doc.setCharSpace(0.5)
    doc.text(`${MONTH_AB[d.getMonth()]} · ${DAY_AB[d.getDay()]}`, M + 4 + DATE_W / 2 - 2, y + 12, { align: 'center' })
    doc.setCharSpace(0)
    doc.setDrawColor(C.line); doc.line(M + DATE_W + 2, y + 3, M + DATE_W + 2, y + rowH - 3)

    // tags on the right (hoy / vencimiento)
    let tagX = PW - M - 3
    const tag = (label: string, fg: string, bg: string) => {
      font(6.5, 'bold', fg); doc.setCharSpace(0.5)
      const w = doc.getTextWidth(label) + label.length * 0.5 + 5
      tagX -= w
      fill(bg); doc.roundedRect(tagX, y + 3.5, w, 4.6, 2.3, 2.3, 'F')
      doc.text(label, tagX + 2.5, y + 6.7)
      doc.setCharSpace(0)
      tagX -= 2
    }
    if (isEnd) tag('VENCIMIENTO', '#ffffff', C.goldDeep)
    if (isToday) tag('HOY', '#8a6d12', '#f3e2a6')

    // content
    let cy = y + 7.2
    if (note) {
      if (titleL.length) {
        font(10, 'bold', C.ink); doc.text(titleL, TX, cy, { lineHeightFactor: 1.3 })
        cy += titleL.length * lhT + 1.5
      }
      if (textL.length) {
        font(9, 'normal', '#454545'); doc.text(textL, TX, cy, { lineHeightFactor: 1.45 })
        cy += textL.length * lhB
      }
      if (!titleL.length && !textL.length) {
        font(9, 'normal', C.dim); doc.text('Evidencia registrada sin descripción.', TX, cy)
        cy += lhB
      }
      if (files) {
        font(7.5, 'normal', C.dim)
        doc.text(`${files} ${files === 1 ? 'archivo adjunto' : 'archivos adjuntos'}`, TX, cy + 1.5)
      }
    } else {
      font(9, 'normal', C.faint)
      doc.text(ymd > today && !task.completed ? 'Pendiente' : 'Sin registro', TX, cy)
    }
    y += rowH
  })
  y += 10

  // ── Notes ──────────────────────────────────────────────────────────────────
  if (task.noteEntries.length) {
    sectionTitle('Notas', `${task.noteEntries.length}`)
    for (const n of task.noteEntries) {
      const nc = NOTE_COLORS[n.color] ?? NOTE_COLORS.purple
      font(9, 'normal'); const lines: string[] = doc.splitTextToSize(clean(n.text), CW - 10)
      const lh = pt(9) * 1.45
      const h = 10 + lines.length * lh
      ensure(h + 3)
      fill(C.soft); doc.rect(M, y, CW, h, 'F')
      fill(nc.accent); doc.rect(M, y, 1, h, 'F')
      const c = new Date(n.createdAt)
      const when = `${c.getDate()} ${MONTH_AB[c.getMonth()].toLowerCase()} ${c.getFullYear()}, ${String(c.getHours()).padStart(2,'0')}:${String(c.getMinutes()).padStart(2,'0')}`
      font(8, 'bold', nc.accent); doc.text(clean(n.author), M + 5, y + 5.5)
      const aw = doc.getTextWidth(clean(n.author))
      font(8, 'normal', C.dim); doc.text(`·  ${when}`, M + 5 + aw + 2, y + 5.5)
      font(7, 'bold', nc.accent); doc.text(nc.label.toUpperCase(), PW - M - 4, y + 5.5, { align: 'right' })
      font(9, 'normal', '#3a3a3a'); doc.text(lines, M + 5, y + 10.5, { lineHeightFactor: 1.45 })
      y += h + 3
    }
  }

  // ── Footer on every page ───────────────────────────────────────────────────
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setDrawColor(C.line); doc.setLineWidth(0.3)
    doc.line(M, PH - 11, PW - M, PH - 11)
    font(7.5, 'normal', C.faint)
    doc.text('MB Signature Properties · Equipo de TI', M, PH - 6.5)
    doc.text(`Página ${p} de ${pages}`, PW - M, PH - 6.5, { align: 'right' })
  }

  const fileName = name.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'tarea'
  doc.save(`Reporte - ${fileName}.pdf`)
}
