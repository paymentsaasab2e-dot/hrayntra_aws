"use client"

import * as React from 'react'
import { Input, Select } from '@hryantra/ui'
import { useMasterData } from '@/shared/useMasterData'

interface FieldProps {
  value: string
  onChange: (value: string) => void
  className?: string
  placeholder?: string
  disabled?: boolean
}

/**
 * Department picker backed by Master Data. Falls back to free text while no
 * departments are configured, and keeps a legacy value selectable so editing an
 * old record never silently wipes it.
 */
export function DepartmentField({ value, onChange, className, placeholder = 'Select department', disabled }: FieldProps) {
  const { activeDepartments, loading } = useMasterData()

  if (!loading && activeDepartments.length === 0) {
    return (
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={className}
        placeholder={placeholder}
        disabled={disabled}
      />
    )
  }

  const known = activeDepartments.some((d) => d.name.toLowerCase() === value.toLowerCase())
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className={className} disabled={disabled}>
      <option value="">{placeholder}</option>
      {!known && value && <option value={value}>{value} (not in master data)</option>}
      {activeDepartments.map((d) => (
        <option key={d.id} value={d.name}>
          {d.name}
        </option>
      ))}
    </Select>
  )
}

interface DesignationFieldProps extends FieldProps {
  /** Department name used to narrow the list */
  department?: string
}

/** Designation picker backed by Master Data (narrowed by department when given). */
export function DesignationField({
  value,
  onChange,
  department,
  className,
  placeholder = 'Select designation',
  disabled,
}: DesignationFieldProps) {
  const { designationsForDepartment, activeDesignations, loading } = useMasterData()

  if (!loading && activeDesignations.length === 0) {
    return (
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={className}
        placeholder={placeholder}
        disabled={disabled}
      />
    )
  }

  const options = designationsForDepartment(department)
  const known = options.some((d) => d.title.toLowerCase() === value.toLowerCase())
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className={className} disabled={disabled}>
      <option value="">{placeholder}</option>
      {!known && value && <option value={value}>{value} (not in master data)</option>}
      {options.map((d) => (
        <option key={d.id} value={d.title}>
          {d.title}
          {d.gradeCode ? ` · ${d.gradeCode}` : ''}
        </option>
      ))}
    </Select>
  )
}
