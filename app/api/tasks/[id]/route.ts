import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

// Full task detail for the PDF report: every day note's title/text, but only a
// count of its files (the files themselves are heavy base64 and not needed).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const task = await prisma.task.findUnique({
    where: { id },
    include: {
      noteEntries: { orderBy: { createdAt: 'asc' } },
      dayNotes: {
        orderBy: { date: 'asc' },
        select: { id: true, date: true, title: true, text: true, author: true, _count: { select: { files: true } } },
      },
    },
  })
  if (!task) {
    return NextResponse.json({ error: 'Tarea no encontrada.' }, { status: 404 })
  }
  return NextResponse.json(task)
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json()
  const current = await prisma.task.findUnique({ where: { id }, select: { archived: true } })
  if (!current) {
    return NextResponse.json({ error: 'Tarea no encontrada.' }, { status: 404 })
  }
  // An archived task must stay finalized: reopening it also unarchives it.
  // If the client doesn't send `archived`, the current value is kept.
  const archived = body.completed
    ? (typeof body.archived === 'boolean' ? body.archived : current.archived)
    : false
  const task = await prisma.task.update({
    where: { id },
    data: {
      name: body.name,
      startDate: body.startDate,
      duration: Number(body.duration),
      notes: body.notes ?? '',
      completed: Boolean(body.completed),
      completedAt: body.completed ? (body.completedAt || null) : null,
      archived,
      // Keep the original archive date if it was already archived.
      ...(archived === current.archived ? {} : { archivedAt: archived ? new Date() : null }),
    },
  })
  return NextResponse.json(task)
}

// Archive / unarchive a task. Only finalized (completed) tasks can be archived.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json()
  if (typeof body.archived !== 'boolean') {
    return NextResponse.json({ error: 'El campo "archived" debe ser booleano.' }, { status: 400 })
  }
  const current = await prisma.task.findUnique({ where: { id }, select: { completed: true } })
  if (!current) {
    return NextResponse.json({ error: 'Tarea no encontrada.' }, { status: 404 })
  }
  if (body.archived && !current.completed) {
    return NextResponse.json({ error: 'Solo se pueden archivar tareas finalizadas.' }, { status: 409 })
  }
  const task = await prisma.task.update({
    where: { id },
    data: { archived: body.archived, archivedAt: body.archived ? new Date() : null },
  })
  return NextResponse.json(task)
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await prisma.task.delete({ where: { id } })
  return new Response(null, { status: 204 })
}
