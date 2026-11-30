import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { prisma } from '@/lib/prisma'
import { analyze, writeSummaryWithAI, writeSummaryWithRules } from '@/lib/summary'

// POST because every call may spend Claude API tokens; nothing here is cached.
export async function POST() {
  const [tasks, meetings] = await Promise.all([
    prisma.task.findMany({
      orderBy: { startDate: 'asc' },
      include: {
        noteEntries: { orderBy: { createdAt: 'asc' }, select: { text: true, color: true, author: true, createdAt: true } },
        dayNotes: { select: { date: true, title: true, text: true, author: true, _count: { select: { files: true } } } },
      },
    }),
    prisma.meeting.findMany({
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
      select: { name: true, reason: true, date: true, time: true },
    }),
  ])

  const snapshot = analyze(tasks, meetings)
  const totals = snapshot.totales

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ text: writeSummaryWithRules(snapshot), source: 'rules', totals })
  }

  try {
    return NextResponse.json({ text: await writeSummaryWithAI(snapshot), source: 'ai', totals })
  } catch (err) {
    const reason =
      err instanceof Anthropic.AuthenticationError ? 'La clave ANTHROPIC_API_KEY no es válida.'
      : err instanceof Anthropic.RateLimitError ? 'Se alcanzó el límite de uso de la API; intenta en un momento.'
      : err instanceof Anthropic.APIError ? `Error de la API de Claude (${err.status ?? 'sin estado'}).`
      : err instanceof Error ? err.message
      : 'Error desconocido.'
    console.error('Resumen con IA falló; se usa el resumen básico:', err)
    return NextResponse.json({ text: writeSummaryWithRules(snapshot), source: 'rules', totals, warning: reason })
  }
}
