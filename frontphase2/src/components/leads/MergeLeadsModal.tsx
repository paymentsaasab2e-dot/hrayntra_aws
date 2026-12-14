'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { GitMerge, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiMergeLeads } from '../../lib/api';
import type { Lead } from '../../app/leads/types';

type MergeLeadsModalProps = {
  isOpen: boolean;
  leads: Lead[];
  onClose: () => void;
  onSuccess: () => void;
};

function looksLikeCopyName(name?: string | null) {
  return /\scopy(?:\s+\d+)?$/i.test(String(name || '').trim());
}

export function MergeLeadsModal({ isOpen, leads, onClose, onSuccess }: MergeLeadsModalProps) {
  const [mounted, setMounted] = useState(false);
  const [primaryId, setPrimaryId] = useState('');
  const [merging, setMerging] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen || leads.length < 2) return;
    const preferred =
      leads.find((lead) => !looksLikeCopyName(lead.companyName))?.id ||
      leads.find((lead) => lead.convertedToClientId)?.id ||
      leads[0]?.id ||
      '';
    setPrimaryId(preferred);
    setMerging(false);
  }, [isOpen, leads]);

  const primaryLead = useMemo(
    () => leads.find((lead) => lead.id === primaryId) || null,
    [leads, primaryId],
  );
  const duplicateLead = useMemo(
    () => leads.find((lead) => lead.id !== primaryId) || null,
    [leads, primaryId],
  );

  if (!mounted || !isOpen || leads.length !== 2 || !primaryLead || !duplicateLead) return null;

  const handleMerge = async () => {
    setMerging(true);
    try {
      await apiMergeLeads({
        primaryId: primaryLead.id,
        duplicateId: duplicateLead.id,
      });
      toast.success(
        `Merged "${duplicateLead.companyName}" into "${primaryLead.companyName.replace(/\s+copy(?:\s+\d+)?$/i, '').trim() || primaryLead.companyName}"`,
      );
      onSuccess();
      onClose();
    } catch (error: any) {
      toast.error(error?.message || 'Failed to merge leads');
    } finally {
      setMerging(false);
    }
  };

  const fieldRows: Array<{ label: string; primary: string; duplicate: string }> = [
    {
      label: 'Company',
      primary: primaryLead.companyName || '—',
      duplicate: duplicateLead.companyName || '—',
    },
    {
      label: 'Contact',
      primary: primaryLead.contactPerson || primaryLead.contactName || '—',
      duplicate: duplicateLead.contactPerson || duplicateLead.contactName || '—',
    },
    {
      label: 'Email',
      primary: primaryLead.email || '—',
      duplicate: duplicateLead.email || '—',
    },
    {
      label: 'Phone',
      primary: primaryLead.phone || '—',
      duplicate: duplicateLead.phone || '—',
    },
    {
      label: 'Status',
      primary: primaryLead.status || '—',
      duplicate: duplicateLead.status || '—',
    },
    {
      label: 'Owner',
      primary: primaryLead.assignedTo?.name || '—',
      duplicate: duplicateLead.assignedTo?.name || '—',
    },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/45 p-4"
      onClick={() => {
        if (!merging) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <GitMerge className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Merge duplicate leads</h3>
              <p className="mt-1 text-sm text-slate-500">
                Keep one lead. Notes, files, and activity move onto it. The other goes to Recycle Bin.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={merging}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {leads.map((lead) => {
              const selected = lead.id === primaryId;
              return (
                <button
                  key={lead.id}
                  type="button"
                  onClick={() => setPrimaryId(lead.id)}
                  disabled={merging}
                  className={`rounded-xl border px-4 py-3 text-left transition ${
                    selected
                      ? 'border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-200'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {selected ? 'Keep as primary' : 'Merge into primary'}
                    </span>
                    <span
                      className={`h-4 w-4 rounded-full border ${
                        selected ? 'border-indigo-600 bg-indigo-600' : 'border-slate-300 bg-white'
                      }`}
                    />
                  </div>
                  <p className="mt-2 text-sm font-semibold text-slate-900">{lead.companyName}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {lead.contactPerson || lead.email || lead.phone || 'No contact details'}
                  </p>
                  {looksLikeCopyName(lead.companyName) && (
                    <p className="mt-2 text-[11px] font-medium text-amber-700">
                      Import duplicate name (“copy”)
                    </p>
                  )}
                </button>
              );
            })}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="grid grid-cols-[120px_1fr_1fr] gap-0 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <span>Field</span>
              <span>Primary (keep)</span>
              <span>Duplicate (remove)</span>
            </div>
            {fieldRows.map((row) => (
              <div
                key={row.label}
                className="grid grid-cols-[120px_1fr_1fr] gap-0 border-b border-slate-100 px-3 py-2 text-sm last:border-b-0"
              >
                <span className="text-xs font-medium text-slate-500">{row.label}</span>
                <span className="truncate pr-2 text-slate-800">{row.primary}</span>
                <span className="truncate text-slate-600">{row.duplicate}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={merging}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleMerge()}
            disabled={merging}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {merging ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitMerge className="h-4 w-4" />}
            {merging ? 'Merging…' : 'Merge leads'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
