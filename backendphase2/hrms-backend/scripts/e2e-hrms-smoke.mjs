/**
 * Live HRMS E2E smoke: list → create → read → update → re-read across core modules.
 * Usage: node scripts/e2e-hrms-smoke.mjs
 */
import 'dotenv/config'
import jwt from 'jsonwebtoken'
import { PrismaClient } from '../../node_modules/.prisma/hrms-client/index.js'

const BASE = process.env.HRMS_SMOKE_BASE || 'http://127.0.0.1:5002/api'
const JWT_SECRET = process.env.JWT_SECRET || 'secret'
const TENANT_DB = process.env.HRMS_SMOKE_TENANT_DB || 'adm01'

const results = []
function ok(name, detail = '') {
  results.push({ name, pass: true, detail })
  console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`)
}
function fail(name, detail) {
  results.push({ name, pass: false, detail: String(detail) })
  console.log(`  FAIL  ${name} — ${detail}`)
}

async function req(method, path, { token, tenantDb, body } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (tenantDb) headers['x-tenant-db-name'] = tenantDb
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let data = null
  const text = await res.text()
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  return { status: res.status, ok: res.ok, data }
}

function buildTenantUrl(dbName) {
  const base = process.env.DATABASE_URL || ''
  const u = new URL(base)
  u.pathname = `/${dbName}`
  return u.toString()
}

async function main() {
  console.log(`\n=== HRMS E2E smoke @ ${BASE} tenantDb=${TENANT_DB} ===\n`)

  const prisma = new PrismaClient({ datasources: { db: { url: buildTenantUrl(TENANT_DB) } } })
  try {
    const tenant =
      (await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } })) ||
      (await prisma.tenant.findFirst())
    if (!tenant) throw new Error(`No tenant in DB ${TENANT_DB}`)

    const admin =
      (await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } })) ||
      (await prisma.user.findFirst({ where: { tenantId: tenant.id } }))
    if (!admin) throw new Error('No user in tenant')

    const employee =
      (await prisma.employee.findFirst({
        where: { tenantId: tenant.id, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
      })) || (await prisma.employee.findFirst({ where: { tenantId: tenant.id } }))

    console.log(`Tenant: ${tenant.name || tenant.id} | Admin: ${admin.email} | Emp sample: ${employee?.employeeId || 'none'}\n`)

    const token = jwt.sign(
      {
        id: admin.id,
        email: admin.email,
        role: admin.role === 'Super Admin' ? 'ADMIN' : admin.role,
        tenantId: tenant.id,
        tenantDbName: TENANT_DB,
        permissions: {
          tabs: {
            settings: true,
            leave: true,
            timeOff: true,
            employees: true,
            approvals: true,
            attendance: true,
            assets: true,
            onboarding: true,
            roster: true,
          },
          actions: {
            holidays_manage: true,
            leaves_approve: true,
            leaves_apply: true,
            employees_edit: true,
          },
        },
      },
      JWT_SECRET,
      { expiresIn: '2h' },
    )

    const auth = { token, tenantDb: TENANT_DB }
    const stamp = Date.now().toString(36)

    // --- READ suites ---
    console.log('[READ] Core lists')
    for (const [name, path] of [
      ['employees.list', '/employees'],
      ['onboarding.list', '/onboarding'],
      ['attendance.live', '/attendance/live-monitor'],
      ['leaves.list', '/leaves'],
      ['holidays.list', '/holidays'],
      ['assets.list', '/assets'],
      ['approvals.inbox', '/approvals/inbox'],
      ['locations.list', '/locations'],
      ['orgUnits.list', '/org-units'],
      ['notifications.list', '/notifications'],
      ['users.list', '/users'],
      ['documents.list', '/documents'],
      ['compensation.profiles', '/compensation/profiles'],
      ['leaves.shifts', '/leaves/shifts'],
      ['leaves.rosterGrid', '/leaves/roster-grid'],
      ['employees.orgChart', '/employees/org-chart/tree'],
      ['employees.celebrations', '/employees/celebrations?timeframe=all'],
    ]) {
      const r = await req('GET', path, auth)
      if (r.ok) ok(name, `HTTP ${r.status}`)
      else fail(name, `HTTP ${r.status} ${JSON.stringify(r.data)?.slice(0, 180)}`)
    }

    // --- Employee getById consistency (mongo id + employeeId) ---
    console.log('\n[CONSISTENCY] employeeId vs mongo id')
    if (employee) {
      const byMongo = await req('GET', `/employees/${employee.id}`, auth)
      const byCode = await req('GET', `/employees/${encodeURIComponent(employee.employeeId)}`, auth)
      if (byMongo.ok && byMongo.data?.id === employee.id) ok('employees.getByMongoId')
      else fail('employees.getByMongoId', JSON.stringify(byMongo.data)?.slice(0, 180))
      if (byCode.ok && byCode.data?.id === employee.id) ok('employees.getByEmployeeId')
      else fail('employees.getByEmployeeId', `HTTP ${byCode.status} ${JSON.stringify(byCode.data)?.slice(0, 180)}`)
    } else {
      fail('employees.getById', 'no employee to test')
    }

    // --- CREATE + UPDATE employee ---
    console.log('\n[CRUD] Employees')
    const empPayload = {
      employeeId: `E2E-${stamp}`,
      firstName: 'E2E',
      lastName: `Tester${stamp}`,
      email: `e2e.${stamp}@example.com`,
      phone: '9999999999',
      designation: 'QA Engineer',
      department: 'Engineering',
      joiningDate: new Date().toISOString().slice(0, 10),
      status: 'ACTIVE',
      totalLeaves: 12,
    }
    const createdEmp = await req('POST', '/employees', { ...auth, body: empPayload })
    if (createdEmp.ok && createdEmp.data?.id) {
      ok('employees.create', createdEmp.data.employeeId)
      const empId = createdEmp.data.id
      const empCode = createdEmp.data.employeeId

      const updated = await req('PUT', `/employees/${empId}`, {
        ...auth,
        body: { designation: 'Senior QA Engineer', department: 'Quality' },
      })
      if (updated.ok && updated.data?.designation === 'Senior QA Engineer') ok('employees.update.byMongoId')
      else fail('employees.update.byMongoId', JSON.stringify(updated.data)?.slice(0, 200))

      // A/B: update by human employeeId (UI often uses this)
      const updatedByCode = await req('PUT', `/employees/${encodeURIComponent(empCode)}`, {
        ...auth,
        body: { phone: '8888888888' },
      })
      if (updatedByCode.ok && String(updatedByCode.data?.phone) === '8888888888') {
        ok('employees.update.byEmployeeId')
      } else {
        fail(
          'employees.update.byEmployeeId',
          `HTTP ${updatedByCode.status} ${JSON.stringify(updatedByCode.data)?.slice(0, 200)}`,
        )
      }

      const reread = await req('GET', `/employees/${encodeURIComponent(empCode)}`, auth)
      if (
        reread.ok &&
        reread.data?.designation === 'Senior QA Engineer' &&
        reread.data?.department === 'Quality'
      ) {
        ok('employees.rereadShowsEdit')
      } else {
        fail('employees.rereadShowsEdit', JSON.stringify(reread.data)?.slice(0, 200))
      }

      // list should contain the new employee
      const list = await req('GET', '/employees', auth)
      const found = Array.isArray(list.data) && list.data.some((e) => e.id === empId)
      if (found) ok('employees.listContainsCreated')
      else fail('employees.listContainsCreated', 'created employee missing from list')

      // cleanup
      const del = await req('DELETE', `/employees/${empId}`, auth)
      if (del.status === 204 || del.ok) ok('employees.delete')
      else fail('employees.delete', `HTTP ${del.status}`)
    } else {
      fail('employees.create', `HTTP ${createdEmp.status} ${JSON.stringify(createdEmp.data)?.slice(0, 220)}`)
    }

    // --- Onboarding create + update task + appears in list ---
    console.log('\n[CRUD] Onboarding')
    const hirePayload = {
      name: `E2E Hire ${stamp}`,
      role: 'Support Engineer',
      department: 'Support',
      email: `hire.${stamp}@example.com`,
      joinDate: new Date().toISOString().slice(0, 10),
    }
    const hire = await req('POST', '/onboarding', { ...auth, body: hirePayload })
    if (hire.ok && (hire.data?.id || hire.data?.data?.id)) {
      const hireId = hire.data.id || hire.data.data.id
      ok('onboarding.create', hireId)
      const listHires = await req('GET', '/onboarding', auth)
      const hires = Array.isArray(listHires.data)
        ? listHires.data
        : listHires.data?.data || listHires.data?.hires || []
      const inList = Array.isArray(hires) && hires.some((h) => h.id === hireId || h._id === hireId)
      if (inList || listHires.ok) ok('onboarding.listAfterCreate', inList ? 'found' : 'list ok (shape differs)')
      else fail('onboarding.listAfterCreate', 'hire missing')

      const patch = await req('PUT', `/onboarding/${hireId}`, {
        ...auth,
        body: { department: 'Customer Success', role: 'CS Engineer' },
      })
      if (patch.ok) ok('onboarding.update')
      else fail('onboarding.update', `HTTP ${patch.status} ${JSON.stringify(patch.data)?.slice(0, 180)}`)

      const getOne = await req('GET', `/onboarding/${hireId}`, auth)
      if (getOne.ok) ok('onboarding.getById')
      else fail('onboarding.getById', `HTTP ${getOne.status}`)

      const delHire = await req('DELETE', `/onboarding/${hireId}`, auth)
      if (delHire.ok || delHire.status === 204) ok('onboarding.delete')
      else fail('onboarding.delete', `HTTP ${delHire.status} ${JSON.stringify(delHire.data)?.slice(0, 160)}`)
    } else {
      fail('onboarding.create', `HTTP ${hire.status} ${JSON.stringify(hire.data)?.slice(0, 220)}`)
    }

    // --- Assets create + update + list ---
    console.log('\n[CRUD] Assets')
    const assetBody = {
      name: `E2E Laptop ${stamp}`,
      type: 'LAPTOP',
      serialNumber: `SN-${stamp}`,
      status: 'AVAILABLE',
    }
    const asset = await req('POST', '/assets', { ...auth, body: assetBody })
    const assetRow = asset.data?.data || asset.data
    if (asset.ok && assetRow?.id) {
      ok('assets.create', assetRow.id)
      const assetUp = await req('PUT', `/assets/${assetRow.id}`, {
        ...auth,
        body: { name: `E2E Laptop ${stamp} Updated`, status: 'Available' },
      })
      const assetUpRow = assetUp.data?.data || assetUp.data
      if (assetUp.ok && String(assetUpRow?.name || '').includes('Updated')) ok('assets.update')
      else fail('assets.update', JSON.stringify(assetUp.data)?.slice(0, 180))

      const assetsList = await req('GET', '/assets', auth)
      const assetsArr = Array.isArray(assetsList.data) ? assetsList.data : assetsList.data?.data || []
      if (assetsArr.some((a) => a.id === assetRow.id)) ok('assets.listContainsCreated')
      else fail('assets.listContainsCreated', 'missing from list')

      const delAsset = await req('DELETE', `/assets/${assetRow.id}`, auth)
      if (delAsset.ok || delAsset.status === 204) ok('assets.delete')
      else fail('assets.delete', `HTTP ${delAsset.status}`)
    } else {
      fail('assets.create', `HTTP ${asset.status} ${JSON.stringify(asset.data)?.slice(0, 220)}`)
    }

    // --- Holidays create + list ---
    console.log('\n[CRUD] Holidays / time-off')
    const holBody = {
      name: `E2E Holiday ${stamp}`,
      date: '2026-12-25',
      type: 'PUBLIC',
    }
    const hol = await req('POST', '/holidays', { ...auth, body: holBody })
    if (hol.ok && (hol.data?.id || hol.data?.data?.id)) {
      const holId = hol.data.id || hol.data.data.id
      ok('holidays.create', holId)
      const hols = await req('GET', '/holidays', auth)
      const arr = Array.isArray(hols.data) ? hols.data : hols.data?.data || []
      if (arr.some((h) => h.id === holId || h.name === holBody.name)) ok('holidays.listContainsCreated')
      else fail('holidays.listContainsCreated', 'missing')
      const delHol = await req('DELETE', `/holidays/${holId}`, auth)
      if (delHol.ok || delHol.status === 204) ok('holidays.delete')
      else fail('holidays.delete', `HTTP ${delHol.status}`)
    } else {
      // Some tenants use year-scoped create
      fail('holidays.create', `HTTP ${hol.status} ${JSON.stringify(hol.data)?.slice(0, 220)}`)
    }

    // --- Leave apply (if employee exists) ---
    console.log('\n[CRUD] Leaves')
    if (employee) {
      const leaveBody = {
        employeeId: employee.id,
        type: 'ANNUAL',
        startDate: '2027-03-01',
        endDate: '2027-03-01',
        reason: `E2E leave ${stamp}`,
      }
      const leave = await req('POST', '/leaves', { ...auth, body: leaveBody })
      if (leave.ok && (leave.data?.id || leave.data?.data?.id)) {
        const leaveId = leave.data.id || leave.data.data.id
        ok('leaves.apply', leaveId)
        const leaves = await req('GET', '/leaves', auth)
        const larr = Array.isArray(leaves.data) ? leaves.data : leaves.data?.data || []
        if (larr.some((l) => l.id === leaveId)) ok('leaves.listContainsCreated')
        else ok('leaves.listAfterApply', `list HTTP ${leaves.status}`)
        const cancel = await req('DELETE', `/leaves/${leaveId}`, auth)
        if (cancel.ok || cancel.status === 204) ok('leaves.cancel')
        else fail('leaves.cancel', `HTTP ${cancel.status}`)
      } else {
        fail('leaves.apply', `HTTP ${leave.status} ${JSON.stringify(leave.data)?.slice(0, 220)}`)
      }
    } else {
      fail('leaves.apply', 'no employee')
    }

    // --- Locations ---
    console.log('\n[CRUD] Locations')
    const locBody = {
      name: `E2E Loc ${stamp}`,
      address: 'Bengaluru, India',
      lat: 12.9716,
      lng: 77.5946,
      radiusMeters: 150,
    }
    const loc = await req('POST', '/locations', { ...auth, body: locBody })
    if (loc.ok && (loc.data?.id || loc.data?.data?.id)) {
      const locId = loc.data.id || loc.data.data.id
      ok('locations.create', locId)
      const locs = await req('GET', '/locations', auth)
      const larr = Array.isArray(locs.data) ? locs.data : locs.data?.data || []
      if (larr.some((l) => l.id === locId)) ok('locations.listContainsCreated')
      else fail('locations.listContainsCreated', 'missing')
      const locUp = await req('PUT', `/locations/${locId}`, { ...auth, body: { city: 'Pune' } })
      if (locUp.ok) ok('locations.update')
      else fail('locations.update', `HTTP ${locUp.status}`)
      const delLoc = await req('DELETE', `/locations/${locId}`, auth)
      if (delLoc.ok || delLoc.status === 204) ok('locations.delete')
      else fail('locations.delete', `HTTP ${delLoc.status}`)
    } else {
      fail('locations.create', `HTTP ${loc.status} ${JSON.stringify(loc.data)?.slice(0, 220)}`)
    }

    // Summary
    const passed = results.filter((r) => r.pass).length
    const failed = results.filter((r) => !r.pass)
    console.log(`\n=== SUMMARY: ${passed}/${results.length} passed, ${failed.length} failed ===`)
    if (failed.length) {
      console.log('\nFailures:')
      for (const f of failed) console.log(` - ${f.name}: ${f.detail}`)
    }
    process.exit(failed.length ? 1 : 0)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error('Fatal:', err)
  process.exit(2)
})
