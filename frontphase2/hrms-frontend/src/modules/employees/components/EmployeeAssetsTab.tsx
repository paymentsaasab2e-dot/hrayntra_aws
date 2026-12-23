'use client'
import * as React from 'react'
import { useParams } from 'next/navigation'
import { useStore } from '@/store/StoreProvider'
import { SectionCard, Button, Input } from '@hryantra/ui'
import { Asset, AssetAllocation, AssetCondition } from '@/modules/assets/types'
import { AssetDetailDrawer } from '@/modules/assets/components/AssetDetailDrawer'
import { AssetReceiptView } from '@/modules/assets/components/AssetReceiptView'
import {
  Laptop, Monitor, Headphones, Smartphone, CreditCard,
  Keyboard, Package, FileText, Receipt, Plus, Pencil, RotateCcw
} from 'lucide-react'

const ASSET_ICONS: Record<string, React.ElementType> = {
  'Laptop': Laptop, 'Monitor': Monitor, 'Headset': Headphones,
  'Mobile Phone': Smartphone, 'Access Card': CreditCard,
  'Keyboard & Mouse': Keyboard, 'Software License': FileText,
  'SIM Card': Smartphone, 'Other': Package,
}

const STATUS_PILL: Record<string, string> = {
  'Active':   'bg-blue-50 text-blue-700 border border-blue-200',
  'Returned': 'bg-ds-neutral-100 text-ds-neutral-600 border border-ds-neutral-200',
}

const CONDITION_PILL: Record<string, string> = {
  'New':     'bg-emerald-50 text-emerald-700 border border-emerald-200',
  'Good':    'bg-blue-50 text-blue-700 border border-blue-200',
  'Fair':    'bg-amber-50 text-amber-700 border border-amber-200',
  'Damaged': 'bg-red-50 text-red-700 border border-red-200',
}

export function EmployeeAssetsTab() {
  const params = useParams()
  const employeeId = params.id as string
  const { assets, assetAllocations, currentUserRole, hasAction, assignAsset, returnAsset, updateAsset } = useStore()
  const canEdit = currentUserRole === 'HR' || currentUserRole === 'Superadmin' || currentUserRole === 'Manager' || hasAction('employees_edit')

  const [selectedAlloc, setSelectedAlloc] = React.useState<AssetAllocation | null>(null)
  const [receiptAlloc, setReceiptAlloc] = React.useState<AssetAllocation | null>(null)
  const [assignOpen, setAssignOpen] = React.useState(false)
  const [editAsset, setEditAsset] = React.useState<Asset | null>(null)
  const [returnAlloc, setReturnAlloc] = React.useState<AssetAllocation | null>(null)
  const [assetId, setAssetId] = React.useState('')
  const [condition, setCondition] = React.useState<AssetCondition>('Good')
  const [expectedReturn, setExpectedReturn] = React.useState('')
  const [notes, setNotes] = React.useState('')
  const [returnCondition, setReturnCondition] = React.useState<AssetCondition>('Good')
  const [returnNotes, setReturnNotes] = React.useState('')
  const [editForm, setEditForm] = React.useState({ name: '', brand: '', model: '', serialNumber: '', notes: '', condition: 'Good' as AssetCondition })

  const empAllocations = assetAllocations
    .filter(a => a.employeeId === employeeId)
    .sort((a, b) => new Date(b.issuedOn).getTime() - new Date(a.issuedOn).getTime())

  const activeAllocations = empAllocations.filter(a => a.status === 'Active')
  const pastAllocations   = empAllocations.filter(a => a.status === 'Returned')
  const availableAssets = assets.filter(a => a.status === 'Available')

  const selectedAsset = selectedAlloc ? assets.find(a => a.id === selectedAlloc.assetId) : null
  const receiptAsset  = receiptAlloc  ? assets.find(a => a.id === receiptAlloc.assetId)  : null

  const handleAssign = (e: React.FormEvent) => {
    e.preventDefault()
    if (!assetId) return
    assignAsset(assetId, employeeId, { conditionOnIssue: condition, expectedReturn: expectedReturn || undefined, notes: notes || undefined })
    setAssignOpen(false)
    setAssetId('')
    setNotes('')
    setExpectedReturn('')
  }

  const handleReturn = () => {
    if (!returnAlloc) return
    returnAsset(returnAlloc.id, returnCondition, returnNotes || undefined)
    setReturnAlloc(null)
    setReturnNotes('')
  }

  const openEditAsset = (asset: Asset) => {
    setEditAsset(asset)
    setEditForm({
      name: asset.name,
      brand: asset.brand,
      model: asset.model,
      serialNumber: asset.serialNumber,
      notes: asset.notes || '',
      condition: asset.condition,
    })
  }

  const handleSaveAsset = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editAsset) return
    updateAsset(editAsset.id, editForm)
    setEditAsset(null)
  }

  function AllocRow({ alloc }: { alloc: AssetAllocation }) {
    const asset = assets.find(a => a.id === alloc.assetId)
    if (!asset) return null
    const IconComp = ASSET_ICONS[asset.type] ?? Package
    const isActive = alloc.status === 'Active'

    return (
      <div
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 border border-ds-neutral-200 rounded-xl hover:border-ds-brand-green/40 hover:bg-ds-neutral-50 transition-all cursor-pointer group"
        onClick={() => setSelectedAlloc(alloc)}
      >
        <div className="flex items-center gap-4">
          <div className={`size-11 rounded-xl flex items-center justify-center text-white shrink-0 ${isActive ? 'bg-ds-brand-navy' : 'bg-ds-neutral-400'}`}>
            <IconComp className="size-5" />
          </div>
          <div>
            <p className="text-ds-body font-semibold text-ds-brand-navy">{asset.name}</p>
            <p className="text-ds-caption text-ds-neutral-500">{asset.brand} · {asset.type}</p>
            <p className="text-ds-caption text-ds-neutral-400 font-mono mt-0.5">{asset.serialNumber}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:justify-end">
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${CONDITION_PILL[alloc.conditionOnIssue]}`}>
            {alloc.conditionOnIssue}
          </span>
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${STATUS_PILL[alloc.status]}`}>
            {alloc.status}
          </span>
          <div className="flex flex-col items-end text-ds-caption text-ds-neutral-500">
            <span>Issued: <strong>{alloc.issuedOn}</strong></span>
            {alloc.returnedOn && <span>Returned: <strong>{alloc.returnedOn}</strong></span>}
            {alloc.expectedReturn && isActive && <span>Due: <strong>{alloc.expectedReturn}</strong></span>}
          </div>
          <div className="flex gap-2" onClick={e => e.stopPropagation()}>
            <Button
              variant="outline" size="sm"
              className="text-ds-neutral-600"
              onClick={() => setReceiptAlloc(alloc)}
            >
              <Receipt className="size-3.5 mr-1" /> Receipt
            </Button>
            {canEdit && (
              <Button variant="outline" size="sm" onClick={() => openEditAsset(asset)}>
                <Pencil className="size-3.5 mr-1" /> Edit
              </Button>
            )}
            {canEdit && isActive && (
              <Button variant="outline" size="sm" onClick={() => setReturnAlloc(alloc)}>
                <RotateCcw className="size-3.5 mr-1" /> Return
              </Button>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="grid grid-cols-3 gap-4 flex-1">
          {[
            { label: 'Total Assigned', value: empAllocations.length,  color: 'text-ds-brand-navy' },
            { label: 'Currently Held', value: activeAllocations.length, color: 'text-blue-600' },
            { label: 'Returned',       value: pastAllocations.length,   color: 'text-ds-neutral-500' },
          ].map(({ label, value, color }) => (
            <div key={label} className="bg-white border border-ds-neutral-200 rounded-xl p-4 shadow-sm">
              <p className="text-ds-label uppercase text-ds-neutral-500">{label}</p>
              <p className={`text-2xl font-bold mt-1 ${color}`}>{value}</p>
            </div>
          ))}
        </div>
      </div>

      {canEdit && (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setAssignOpen(true)}>
            <Plus className="size-3.5 mr-1" /> Assign Asset
          </Button>
        </div>
      )}

      {empAllocations.length === 0 ? (
        <SectionCard>
          <div className="py-14 flex flex-col items-center justify-center text-center">
            <Package className="size-14 text-ds-neutral-200 mb-4" />
            <h3 className="text-ds-heading-sm text-ds-brand-navy mb-1">No Assets Assigned</h3>
            <p className="text-ds-body text-ds-neutral-500">This employee has no company assets on record.</p>
            {canEdit && (
              <Button size="sm" className="mt-4" onClick={() => setAssignOpen(true)}>
                <Plus className="size-3.5 mr-1" /> Assign Asset
              </Button>
            )}
          </div>
        </SectionCard>
      ) : (
        <>
          {activeAllocations.length > 0 && (
            <SectionCard title="Currently Assigned">
              <div className="flex flex-col gap-3">
                {activeAllocations.map(a => <AllocRow key={a.id} alloc={a} />)}
              </div>
            </SectionCard>
          )}

          {pastAllocations.length > 0 && (
            <SectionCard title="Return History">
              <div className="flex flex-col gap-3">
                {pastAllocations.map(a => <AllocRow key={a.id} alloc={a} />)}
              </div>
            </SectionCard>
          )}
        </>
      )}

      {selectedAlloc && selectedAsset && (
        <AssetDetailDrawer
          asset={selectedAsset}
          allocations={assetAllocations}
          onClose={() => setSelectedAlloc(null)}
        />
      )}

      {receiptAlloc && receiptAsset && (
        <AssetReceiptView
          asset={receiptAsset}
          allocation={receiptAlloc}
          onClose={() => setReceiptAlloc(null)}
        />
      )}

      {assignOpen && (
        <div className="fixed inset-0 z-[200] flex justify-end bg-slate-900/25" onClick={() => setAssignOpen(false)}>
          <div className="h-full w-full max-w-md bg-white shadow-xl flex flex-col overflow-hidden border-l border-indigo-100/70" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3 className="text-base font-bold text-slate-900">Assign asset</h3>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setAssignOpen(false)}>✕</button>
            </div>
            <form onSubmit={handleAssign} className="flex flex-col gap-4 p-5 overflow-y-auto">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Available asset</label>
                <select required className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
                  <option value="">Select asset</option>
                  {availableAssets.map(asset => (
                    <option key={asset.id} value={asset.id}>{asset.name} · {asset.serialNumber}</option>
                  ))}
                </select>
                {availableAssets.length === 0 && <p className="text-xs text-amber-700 mt-1">No available assets to assign.</p>}
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Condition on issue</label>
                <select className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={condition} onChange={(e) => setCondition(e.target.value as AssetCondition)}>
                  {(['New', 'Good', 'Fair', 'Damaged'] as AssetCondition[]).map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Expected return</label>
                <Input type="date" value={expectedReturn} onChange={(e) => setExpectedReturn(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Notes</label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <Button type="button" variant="outline" onClick={() => setAssignOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={!assetId}>Assign</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {returnAlloc && (
        <div className="fixed inset-0 z-[200] flex justify-end bg-slate-900/25" onClick={() => setReturnAlloc(null)}>
          <div className="h-full w-full max-w-md bg-white shadow-xl flex flex-col overflow-hidden border-l border-indigo-100/70" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3 className="text-base font-bold text-slate-900">Return asset</h3>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setReturnAlloc(null)}>✕</button>
            </div>
            <div className="flex flex-col gap-4 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Return condition</label>
                <select className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={returnCondition} onChange={(e) => setReturnCondition(e.target.value as AssetCondition)}>
                  {(['Good', 'Fair', 'Damaged'] as AssetCondition[]).map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Notes</label>
                <Input value={returnNotes} onChange={(e) => setReturnNotes(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <Button type="button" variant="outline" onClick={() => setReturnAlloc(null)}>Cancel</Button>
                <Button type="button" onClick={handleReturn}>Confirm return</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editAsset && (
        <div className="fixed inset-0 z-[200] flex justify-end bg-slate-900/25" onClick={() => setEditAsset(null)}>
          <div className="h-full w-full max-w-md bg-white shadow-xl flex flex-col overflow-hidden border-l border-indigo-100/70" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3 className="text-base font-bold text-slate-900">Edit asset</h3>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setEditAsset(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveAsset} className="flex flex-col gap-4 p-5 overflow-y-auto">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Name</label>
                <Input required value={editForm.name} onChange={(e) => setEditForm(p => ({ ...p, name: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-500">Brand</label>
                  <Input value={editForm.brand} onChange={(e) => setEditForm(p => ({ ...p, brand: e.target.value }))} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-500">Model</label>
                  <Input value={editForm.model} onChange={(e) => setEditForm(p => ({ ...p, model: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Serial number</label>
                <Input value={editForm.serialNumber} onChange={(e) => setEditForm(p => ({ ...p, serialNumber: e.target.value }))} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Condition</label>
                <select className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={editForm.condition} onChange={(e) => setEditForm(p => ({ ...p, condition: e.target.value as AssetCondition }))}>
                  {(['New', 'Good', 'Fair', 'Damaged'] as AssetCondition[]).map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Notes</label>
                <Input value={editForm.notes} onChange={(e) => setEditForm(p => ({ ...p, notes: e.target.value }))} />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <Button type="button" variant="outline" onClick={() => setEditAsset(null)}>Cancel</Button>
                <Button type="submit">Save asset</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
