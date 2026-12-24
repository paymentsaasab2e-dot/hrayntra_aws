"use client"
import { hrmsAlert, hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { SectionCard, DataTable, Button, type ColumnDef, StatusBadge, Input } from '@hryantra/ui'
import { useStore } from '@/store/StoreProvider'
import { Document, DocumentCategory } from '@/modules/documents/types'
import { FileText, Pencil, Trash2 } from 'lucide-react'
import { DocumentUploadDrawer } from '@/modules/documents/components/DocumentUploadDrawer'
import { DocumentDetailDrawer } from '@/modules/documents/components/DocumentDetailDrawer'

interface EmployeeDocumentsTabProps {
  employeeId: string
}

export function EmployeeDocumentsTab({ employeeId }: EmployeeDocumentsTabProps) {
  const { documents, currentUserRole, hasAction, updateDocument, deleteDocument } = useStore()
  const canEdit = currentUserRole === 'HR' || currentUserRole === 'Superadmin' || currentUserRole === 'Manager' || hasAction('employees_edit')
  const [isUploadOpen, setIsUploadOpen] = React.useState(false)
  const [selectedDoc, setSelectedDoc] = React.useState<Document | null>(null)
  const [editingDoc, setEditingDoc] = React.useState<Document | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [editForm, setEditForm] = React.useState({ name: '', category: 'Employee' as DocumentCategory, type: 'PDF', tags: '' })
  const [page, setPage] = React.useState(1)
  const [perPage, setPerPage] = React.useState(10)

  const employeeDocs = React.useMemo(() => {
    return documents.filter(d => d.employeeId === employeeId)
  }, [documents, employeeId])

  const openEdit = (doc: Document) => {
    setEditingDoc(doc)
    setEditForm({
      name: doc.name,
      category: doc.category,
      type: doc.type,
      tags: (doc.tags || []).join(', '),
    })
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingDoc) return
    setSaving(true)
    try {
      await updateDocument(editingDoc.id, {
        name: editForm.name.trim(),
        category: editForm.category,
        type: editForm.type,
        tags: editForm.tags.split(',').map(t => t.trim()).filter(Boolean),
      })
      setEditingDoc(null)
    } catch (err: any) {
      hrmsAlert(err?.message || 'Failed to update document')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (doc: Document) => {
    if (!await hrmsConfirm(`Delete document "${doc.name}"?`)) return
    try {
      await deleteDocument(doc.id)
      if (selectedDoc?.id === doc.id) setSelectedDoc(null)
    } catch (err: any) {
      hrmsAlert(err?.message || 'Failed to delete document')
    }
  }

  const columns: ColumnDef<Document>[] = [
    {
      id: 'name',
      accessorKey: 'name',
      header: 'Document Name',
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <FileText className="size-4 text-ds-neutral-400" />
          <span className="text-ds-body-sm font-semibold text-ds-brand-navy">{row.name}</span>
        </div>
      )
    },
    { id: 'category', accessorKey: 'category', header: 'Category', className: 'text-ds-body-sm text-ds-neutral-500' },
    { id: 'uploadedBy', accessorKey: 'uploadedBy', header: 'Uploaded By', className: 'text-ds-body-sm' },
    {
      id: 'date',
      accessorKey: 'uploadedAt',
      header: 'Date',
      cell: ({ row }) => (
        <span className="text-ds-body-sm text-ds-neutral-500" suppressHydrationWarning>
          {new Date(row.uploadedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
        </span>
      )
    },
    {
      id: 'status',
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.status} />
    },
    {
      id: 'actions',
      header: '',
      width: 120,
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={(e: React.MouseEvent) => { e.stopPropagation(); setSelectedDoc(row) }}>
            View
          </Button>
          {canEdit && (
            <>
              <button
                type="button"
                className="p-1.5 text-slate-400 hover:text-indigo-700 rounded-lg hover:bg-indigo-50"
                title="Edit document"
                onClick={(e) => { e.stopPropagation(); openEdit(row) }}
              >
                <Pencil className="size-3.5" />
              </button>
              <button
                type="button"
                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                title="Delete document"
                onClick={(e) => { e.stopPropagation(); handleDelete(row) }}
              >
                <Trash2 className="size-3.5" />
              </button>
            </>
          )}
        </div>
      )
    }
  ]

  return (
    <>
      <div className="flex flex-col gap-3">
        <SectionCard 
          title="Documents & Files" 
          titleAction={
            canEdit ? (
              <Button variant="outline" size="sm" onClick={() => setIsUploadOpen(true)}>
                Upload Document
              </Button>
            ) : undefined
          }
        >
          <DataTable
            data={employeeDocs}
            columns={columns}
            keyExtractor={(row) => row.id}
            emptyTitle="No documents found"
            emptyDescription="Official records and employee documents will appear here."
            pagination={{
              page,
              perPage,
              total: employeeDocs.length,
              onPageChange: setPage,
              onPerPageChange: setPerPage,
              perPageOptions: [10, 25, 50, 100],
            }}
          />
        </SectionCard>
      </div>

      <DocumentUploadDrawer open={isUploadOpen} onClose={() => setIsUploadOpen(false)} defaultEmployeeId={employeeId} />
      <DocumentDetailDrawer 
        open={selectedDoc !== null} 
        onClose={() => setSelectedDoc(null)} 
        document={selectedDoc}
        onEdit={canEdit && selectedDoc ? () => { openEdit(selectedDoc); setSelectedDoc(null) } : undefined}
        onDelete={canEdit && selectedDoc ? () => handleDelete(selectedDoc) : undefined}
      />

      {editingDoc && (
        <div className="fixed inset-0 z-[210] flex justify-end bg-slate-900/25">
          <div className="h-full w-full max-w-md bg-white shadow-xl flex flex-col overflow-hidden border-l border-indigo-100/70">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3 className="text-base font-bold text-slate-900">Edit document</h3>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setEditingDoc(null)}>✕</button>
            </div>
            <form onSubmit={handleSave} className="flex flex-col gap-4 p-5 overflow-y-auto">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Document name</label>
                <Input required value={editForm.name} onChange={(e) => setEditForm(p => ({ ...p, name: e.target.value }))} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Category</label>
                <select className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={editForm.category} onChange={(e) => setEditForm(p => ({ ...p, category: e.target.value as DocumentCategory }))}>
                  <option value="Employee">Employee</option>
                  <option value="Company">Company</option>
                  <option value="Compliance">Compliance</option>
                  <option value="Asset Receipt">Asset Receipt</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">File type</label>
                <Input value={editForm.type} onChange={(e) => setEditForm(p => ({ ...p, type: e.target.value }))} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Tags</label>
                <Input value={editForm.tags} onChange={(e) => setEditForm(p => ({ ...p, tags: e.target.value }))} placeholder="Comma separated" />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <Button type="button" variant="outline" onClick={() => setEditingDoc(null)} disabled={saving}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save document'}</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
