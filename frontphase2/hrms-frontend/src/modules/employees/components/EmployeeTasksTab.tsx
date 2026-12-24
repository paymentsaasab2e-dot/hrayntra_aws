'use client'

import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { SectionCard, DataTable, StatusBadge, SeverityBadge, Button, type ColumnDef } from '@hryantra/ui'
import { Task } from '../../tasks/types'
import { useStore } from '@/store/StoreProvider'
import { TaskFormDrawer } from '../../tasks/components/TaskFormDrawer'
import { Pencil, Plus, Trash2 } from 'lucide-react'

interface EmployeeTasksTabProps {
  employeeId: string
}

export function EmployeeTasksTab({ employeeId }: EmployeeTasksTabProps) {
  const { tasks, currentUserRole, hasAction, updateTask, deleteTask } = useStore()
  const canEdit = currentUserRole === 'HR' || currentUserRole === 'Superadmin' || currentUserRole === 'Manager' || hasAction('employees_edit')
  const [page, setPage] = React.useState(1)
  const [perPage, setPerPage] = React.useState(10)
  const [formOpen, setFormOpen] = React.useState(false)
  const [editingTask, setEditingTask] = React.useState<Task | null>(null)

  const employeeTasks = React.useMemo(() => {
    return tasks.filter(t => t.assignee.id === employeeId || t.assignees?.some(a => a.id === employeeId))
  }, [tasks, employeeId])

  const columns: ColumnDef<Task>[] = [
    { id: 'title', accessorKey: 'title', header: 'Task Title', className: 'text-ds-body font-medium' },
    {
      id: 'status',
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => canEdit ? (
        <select
          className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold"
          value={row.status}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => updateTask(row.id, { status: e.target.value as Task['status'] })}
        >
          <option value="todo">To do</option>
          <option value="in_progress">In progress</option>
          <option value="blocked">Blocked</option>
          <option value="completed">Completed</option>
        </select>
      ) : <StatusBadge status={row.status} />
    },
    {
      id: 'priority',
      accessorKey: 'priority',
      header: 'Priority',
      cell: ({ row }) => <SeverityBadge level={row.priority} />
    },
    { id: 'dueDate', accessorKey: 'dueDate', header: 'Due Date', className: 'text-ds-body-sm text-muted-foreground' },
    ...(canEdit ? [{
      id: 'actions',
      header: '',
      width: 90,
      cell: ({ row }: { row: Task }) => (
        <div className="flex justify-end gap-1">
          <button
            type="button"
            className="p-1.5 text-slate-400 hover:text-indigo-700 rounded-lg hover:bg-indigo-50"
            title="Edit task"
            onClick={(e) => {
              e.stopPropagation()
              setEditingTask(row)
              setFormOpen(true)
            }}
          >
            <Pencil className="size-3.5" />
          </button>
          <button
            type="button"
            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
            title="Delete task"
            onClick={async (e) => {
              e.stopPropagation()
              if (!await hrmsConfirm(`Delete task "${row.title}"?`)) return
              await deleteTask(row.id)
            }}
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      )
    } as ColumnDef<Task>] : []),
  ]

  return (
    <div className="flex flex-col gap-3">
      <SectionCard
        title="Assigned Tasks"
        titleAction={
          canEdit ? (
            <Button
              size="sm"
              onClick={() => {
                setEditingTask(null)
                setFormOpen(true)
              }}
              className="text-xs h-8"
            >
              <Plus className="size-3.5 mr-1" /> Assign Task
            </Button>
          ) : undefined
        }
      >
        <DataTable
          data={employeeTasks}
          columns={columns}
          keyExtractor={(row) => row.id}
          emptyTitle="No tasks assigned"
          emptyDescription="This employee currently has no active tasks."
          pagination={{
            page,
            perPage,
            total: employeeTasks.length,
            onPageChange: setPage,
            onPerPageChange: setPerPage,
            perPageOptions: [10, 25, 50, 100],
          }}
        />
      </SectionCard>

      <TaskFormDrawer
        open={formOpen}
        onClose={() => {
          setFormOpen(false)
          setEditingTask(null)
        }}
        defaultAssigneeId={employeeId}
        editingTask={editingTask}
      />
    </div>
  )
}
