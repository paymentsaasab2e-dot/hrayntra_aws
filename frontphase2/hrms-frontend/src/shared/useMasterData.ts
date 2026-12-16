"use client"

import * as React from 'react'
import { api } from './api'

export interface MasterDepartment {
  id: string
  code: string
  name: string
  status: 'ACTIVE' | 'INACTIVE'
  headEmployeeId?: string
  costCenterId?: string
}

export interface MasterDesignation {
  id: string
  code: string
  title: string
  departmentId?: string
  departmentName?: string
  gradeId?: string
  gradeCode?: string
  status: 'ACTIVE' | 'INACTIVE'
}

export interface MasterGrade {
  id: string
  code: string
  name: string
  status: 'ACTIVE' | 'INACTIVE'
  minSalary?: number
  maxSalary?: number
  noticePeriodDays?: number
}

export interface MasterCostCentre {
  id: string
  code: string
  name: string
  status: 'ACTIVE' | 'INACTIVE'
}

interface MasterDataSnapshot {
  departments: MasterDepartment[]
  designations: MasterDesignation[]
  grades: MasterGrade[]
  costCentres: MasterCostCentre[]
}

const EMPTY: MasterDataSnapshot = { departments: [], designations: [], grades: [], costCentres: [] }
const CACHE_TTL_MS = 60_000

let cache: { at: number; data: MasterDataSnapshot } | null = null
let inflight: Promise<MasterDataSnapshot> | null = null
const listeners = new Set<(data: MasterDataSnapshot) => void>()

async function fetchMasterData(force = false): Promise<MasterDataSnapshot> {
  if (!force && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.data
  if (inflight) return inflight
  inflight = api.masterData
    .getAll()
    .then((res: any) => {
      const d = res?.data || {}
      const data: MasterDataSnapshot = {
        departments: d.departments || [],
        designations: d.designations || [],
        grades: d.grades || [],
        costCentres: d.costCentres || [],
      }
      cache = { at: Date.now(), data }
      listeners.forEach((fn) => fn(data))
      return data
    })
    .catch(() => cache?.data || EMPTY)
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** Call after master data is edited so every open form refreshes. */
export function invalidateMasterData() {
  cache = null
  void fetchMasterData(true)
}

/**
 * Shared, cached access to the tenant's master data (departments, designations,
 * grades, cost centres). Only ACTIVE records are returned in the `active*` lists.
 */
export function useMasterData() {
  const [data, setData] = React.useState<MasterDataSnapshot>(cache?.data || EMPTY)
  const [loading, setLoading] = React.useState(!cache)

  React.useEffect(() => {
    let alive = true
    listeners.add(setData)
    fetchMasterData().then((d) => {
      if (!alive) return
      setData(d)
      setLoading(false)
    })
    return () => {
      alive = false
      listeners.delete(setData)
    }
  }, [])

  const activeDepartments = React.useMemo(
    () => data.departments.filter((d) => d.status === 'ACTIVE'),
    [data.departments]
  )
  const activeDesignations = React.useMemo(
    () => data.designations.filter((d) => d.status === 'ACTIVE'),
    [data.designations]
  )
  const activeGrades = React.useMemo(() => data.grades.filter((g) => g.status === 'ACTIVE'), [data.grades])
  const activeCostCentres = React.useMemo(
    () => data.costCentres.filter((c) => c.status === 'ACTIVE'),
    [data.costCentres]
  )

  /** Designations valid for a department name (org-wide ones are always included). */
  const designationsForDepartment = React.useCallback(
    (departmentName?: string) => {
      const dept = departmentName
        ? activeDepartments.find((d) => d.name.toLowerCase() === departmentName.toLowerCase())
        : undefined
      return activeDesignations.filter((d) => !d.departmentId || !dept || d.departmentId === dept.id)
    },
    [activeDepartments, activeDesignations]
  )

  return {
    ...data,
    activeDepartments,
    activeDesignations,
    activeGrades,
    activeCostCentres,
    designationsForDepartment,
    loading,
    reload: () => fetchMasterData(true),
  }
}
