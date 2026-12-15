# Org Nodes, Leaf Sites & Site Managers — Complete Functioning Guide

Practical end-to-end guide for how **HQ / Division nodes**, **leaf sites**, and **site (or division) managers** work in CareerOS Phase 3 HRMS — based on what the code actually does today.

**Primary screens**

| What | URL |
|------|-----|
| Create / approve nodes & sites | `/org-structure` |
| Assign managers to nodes/sites | `/users` |
| HQ approve pending sites (inbox) | `/approvals` |
| Optional geofence for a site | `/locations` |

**Related code**

- Backend: `hrms-backend/src/modules/org-units/`
- Approvals: `hrms-backend/src/modules/approvals/`
- Users: `hrms-backend/src/modules/users/`
- UI: `hrms-frontend/src/modules/org/pages/OrgStructurePage.tsx`
- Spec (technical): `hrms-backend/docs/COMPLETE_HIERARCHY_SPEC.md`

---

## 1. Mental model (what is a “node”?)

Everything lives under one **Tenant**. The org tree is made of **`OrgUnit`** records.

```
Tenant
└── HQ root (node, isLeaf = false)          ← created with the tenant
    ├── Division / Branch (node)            ← can have children
    │   └── Leaf Site (isLeaf = true)       ← people work here; no children
    └── Leaf Site under HQ (optional)       ← skip division if you want
```

| Term in this guide | In code | Meaning |
|--------------------|---------|---------|
| **Node / Division** | `OrgUnit` with `isLeaf: false` | Branch in the tree. Can have child sites. |
| **Leaf site** | `OrgUnit` with `isLeaf: true` | Operational site. Employees are assigned here. **Cannot** have child sites. |
| **HQ** | Root unit: `parentId = null`, usually `levelOrder = 1` | Full-tenant view for ADMIN / HR. |
| **Site / Division manager** | `User` with `role = MANAGER` + `orgUnitId` set | **Not** a separate role or table. Binding = manager of that node/site. |
| **Work location** | `WorkLocation` (optional `orgUnitId`) | GPS geofence for punch — **not** the org node itself. |

**Statuses**

| Status | Meaning |
|--------|---------|
| `ACTIVE` | Live in the tree; usable for assignments. |
| `PENDING_HQ_APPROVAL` | Manager proposed a leaf site; waiting for HQ. |

There is **no** separate Prisma role named `site_supervisor` / `siteManager`. Approval-level labels (L1 Site Supervisor, L2 Division Manager, L3 HQ Admin) are **approval-chain metadata**, not login roles.

Login roles in use: `PLATFORM_OWNER` | `ADMIN` | `HR` | `MANAGER` | `EMPLOYEE`.

---

## 2. Who can do what

| Actor | Create Division (node) | Create Leaf Site | Approve / Reject pending site | Assign manager | Delete unit |
|-------|------------------------|------------------|-------------------------------|----------------|-------------|
| Platform Owner | Creates **HQ root** when creating tenant | — | — | Creates first tenant ADMIN | — |
| ADMIN / HR (HQ) | Yes → **ACTIVE** immediately | Yes → **ACTIVE** immediately | Yes | Yes (any org unit) | Yes (if no children & no employees) |
| MANAGER (bound to division) | **No** | Yes under their scope → **PENDING_HQ_APPROVAL** | No | Prefer within scope via Users | No |
| MANAGER (bound to leaf site) | No | No (cannot add site under site) | No | Limited | No |
| EMPLOYEE | No | No | No | No | No |

---

## 3. Complete flow — create tenant HQ (root node)

1. Platform owner opens Superadmin → create tenant (`POST /api/platform/tenants`).
2. System creates:
   - Tenant
   - **HQ root** `OrgUnit` (`parentId: null`, `isLeaf: false`, `levelOrder: 1`)
   - First tenant **ADMIN** user
3. Tenant admin / HR logs into that tenant and uses `/org-structure`.

After seed (demo), typical tree:

```
Yantra HQ
├── Engineering (division)
│   └── Pune Office (site)
└── Finance & Operations (division)
    └── Mumbai Office (site)
```

---

## 4. Complete flow — HQ creates a Division (non-leaf node)

**UI**

1. Go to **Org Structure** (`/org-structure`).
2. Open **Create** form.
3. Choose **Parent** = HQ (or another non-leaf ACTIVE unit).
4. Enter **Name** (e.g. `West Division`).
5. Leave **Leaf site** checkbox **unchecked** (`isLeaf = false`).
6. Save.

**Result**

- Unit created with `status: ACTIVE` immediately.
- `levelOrder = parent.levelOrder + 1`.
- `path` set to `{parent.path}{newId}/` for subtree queries.

**API**

```http
POST /api/org-units
Authorization: Bearer <token>
Content-Type: application/json

{
  "parentId": "<hq-or-parent-id>",
  "name": "West Division",
  "isLeaf": false
}
```

**Rules enforced**

- Parent must exist in tenant and be in your scope.
- Parent must **not** be a leaf (`Cannot add a site under another site` only applies when creating under a leaf; divisions must hang under non-leaf parents that allow children — UI only lists non-leaf ACTIVE parents).

---

## 5. Complete flow — HQ creates a Leaf Site

**UI**

1. `/org-structure` → Create.
2. Parent = **Division** (or HQ if you skip division).
3. Name = e.g. `Pune Office`.
4. Check **This is a leaf site** (`isLeaf = true`).
5. Save → **ACTIVE** immediately (because actor is HQ).

**API**

```http
POST /api/org-units
{
  "parentId": "<division-or-hq-id>",
  "name": "Pune Office",
  "isLeaf": true
}
```

**Hard rule:** parent itself must not be a leaf.

```
if (data.isLeaf && parent.isLeaf) → Error: "Cannot add a site under another site"
```

---

## 6. Complete flow — Division Manager proposes a Leaf Site

**Preconditions**

- User role = `MANAGER`.
- User `orgUnitId` = the **division** (non-leaf) they manage.
- Scope = that division + descendants.

**UI**

1. Manager opens `/org-structure` (sees their subtree).
2. Create → parent = their division → **must** tick leaf site.
3. Save.

**What happens**

1. Org unit created with `status: PENDING_HQ_APPROVAL`.
2. Approval row created: type `ORG_SETTINGS`, levels L3 only (HQ).
3. Site does **not** appear as fully live until HQ acts.

**If manager tries to create a division**

```
Error: "Division managers can only create leaf sites"
```

---

## 7. Complete flow — HQ approves or rejects a pending site

### Option A — Org Structure screen

1. HQ opens `/org-structure`.
2. Pending site shows status badge `PENDING_HQ_APPROVAL`.
3. **Approve** → `POST /api/org-units/:id/approve` → status becomes `ACTIVE`.
4. **Reject** → `POST /api/org-units/:id/reject` → pending unit is **deleted**.

### Option B — Approvals inbox

1. HQ opens `/approvals`.
2. Card type shows as **Org Site** (`ORG_SETTINGS`).
3. Approve / Reject via `POST /api/approvals/:id/act` with `{ "action": "approve" | "reject", "remark?: "..." }`.

| Action | Org unit | Approval row |
|--------|----------|--------------|
| Approve | `ACTIVE` | Completed / approved |
| Reject | Deleted | Rejected |

---

## 8. Complete flow — create / assign a Site Manager (or Division Manager)

There is **no** “Assign manager” button on the org tree. Managers are **users** bound to an org unit.

### Step-by-step (HQ)

1. Ensure the **Division** or **Leaf site** already exists and is `ACTIVE`.
2. Go to **Users** (`/users`).
3. **Create user** (or edit existing):
   - Role = **`MANAGER`**
   - **Org unit** = the division (for division manager) **or** the leaf site (for site manager)
   - Name, email, password as usual
4. Save.

**Effect**

- `User.orgUnitId` = that node/site.
- Linked employee (if any) gets the same `orgUnitId` synced by user service.
- Next login, org-scope middleware limits data to that unit’s **subtree**:
  - Bound to **division** → division + all leaf sites under it.
  - Bound to **leaf site** → that site only.

### API shape (create / update user)

```http
POST /api/users
{
  "email": "pune.manager@company.com",
  "password": "...",
  "role": "MANAGER",
  "displayName": "Pune Site Manager",
  "orgUnitId": "<leaf-site-or-division-id>"
}
```

```http
PUT /api/users/:id
{
  "orgUnitId": "<leaf-site-or-division-id>",
  "role": "MANAGER"
}
```

### How to choose binding

| Bind manager to | They can | Typical use |
|-----------------|----------|-------------|
| **Division** (non-leaf) | See division + sites; propose new leaf sites | Division / regional manager |
| **Leaf site** | See that site only; cannot create child sites | Site manager / site supervisor (same `MANAGER` role) |

Employees should usually be bound to a **leaf site** (`role: EMPLOYEE`, `orgUnitId` = site).

---

## 9. Rename, delete, and constraints

| Action | Who | Rules |
|--------|-----|-------|
| Rename | HQ or Manager (in scope) | `PUT /api/org-units/:id` `{ "name": "..." }` |
| Delete | HQ only | No child units; no employees in subtree |
| Create under leaf | Anyone | Blocked |
| Manager creates non-leaf | Manager | Blocked |

---

## 10. Scope behaviour (why managers only see their tree)

After auth, `orgScopeMiddleware` sets `req.orgScope`:

| Role | `allowedOrgUnitIds` |
|------|---------------------|
| ADMIN / HR | `null` (all) |
| MANAGER | Self org unit + descendants via `path` prefix |
| EMPLOYEE | Own org unit only |

Scoped APIs include: org units list, employees list, leaves list, and related operational data.

---

## 11. Optional — link a Work Location (geofence) to a site

Org node ≠ punch location.

1. Create leaf site on `/org-structure`.
2. Create geofence on `/locations` (lat/lng/radius).
3. Backend supports optional `orgUnitId` on `WorkLocation` to link them.
4. **Note:** the current locations UI may not expose the org-unit picker; linking is available via API / seed. Seed data often sets `orgUnitId` for demo sites.

---

## 12. API cheat sheet

### Org units — `/api/org-units`

| Method | Path | Roles | Body / notes |
|--------|------|-------|--------------|
| GET | `/` | Authenticated | Flat list (scoped); UI builds tree |
| GET | `/:id` | Authenticated | Single unit |
| POST | `/` | ADMIN, HR, MANAGER | `{ parentId, name, isLeaf }` |
| PUT | `/:id` | ADMIN, HR, MANAGER | `{ name }` |
| DELETE | `/:id` | ADMIN, HR | No children / no employees |
| POST | `/:id/approve` | ADMIN, HR | Pending → ACTIVE |
| POST | `/:id/reject` | ADMIN, HR | Deletes pending unit |

### Approvals — `/api/approvals`

| Method | Path | Notes |
|--------|------|-------|
| GET | `/inbox` | Includes Org Site (`ORG_SETTINGS`) for HQ |
| POST | `/:id/act` | `{ action: "approve" \| "reject", remark? }` |

### Users — `/api/users`

| Method | Path | Notes |
|--------|------|-------|
| POST | `/` | Create with `role` + `orgUnitId` |
| PUT | `/:id` | Rebind `orgUnitId` / change role |

Frontend client helpers: `api.orgUnits.*`, `api.approvals.*`, `api.users.*` in `hrms-frontend/src/shared/api.ts`.

---

## 13. Field reference (`OrgUnit`)

| Field | Purpose |
|-------|---------|
| `id` | Unit id |
| `tenantId` | Tenant isolation |
| `parentId` | Parent node (`null` = HQ root) |
| `levelOrder` | Depth (1 HQ, 2 division, 3 site typical) |
| `name` | Display name |
| `path` | Materialized path for subtree filters |
| `isLeaf` | `false` = node/division; `true` = leaf site |
| `status` | `ACTIVE` \| `PENDING_HQ_APPROVAL` |
| `createdByUserId` | Who created / proposed it |

UI badge labels on `/org-structure`:

- `levelOrder === 1` → **HQ**
- `isLeaf` → **Site**
- else → **Division**

---

## 14. End-to-end checklist (happy path)

Use this when setting up a new region:

1. **HQ** creates Division `West` (`isLeaf: false`) → ACTIVE.  
2. **HQ** creates Site `Pune` under West (`isLeaf: true`) → ACTIVE  
   **or** Division Manager proposes `Pune` → PENDING → HQ approves.  
3. **HQ** on `/users` creates user:
   - Role `MANAGER`
   - Org unit = `West` (division manager) **or** `Pune` (site manager).  
4. **HQ** creates employees with org unit = `Pune`.  
5. (Optional) Create geofence location and link to `Pune`.  
6. Manager logs in → sees only their subtree; can propose more leaf sites if bound to a division.  
7. HQ monitors pending sites on `/org-structure` and `/approvals`.

---

## 15. Common errors & meaning

| Message | Cause |
|---------|--------|
| `Parent org unit not found` | Bad / cross-tenant `parentId` |
| `Cannot create under org unit outside your scope` | Manager tried under another division |
| `Cannot add a site under another site` | Parent is already a leaf |
| `Division managers can only create leaf sites` | Manager tried `isLeaf: false` |
| `Only HQ or division managers can create org units` | Employee / wrong role |
| `Only HQ can approve org units` | Manager tried approve |
| `Org unit is not pending approval` | Approve/reject on ACTIVE unit |
| `Cannot delete: N employee(s) assigned…` | Move/reassign people first |
| `Cannot delete org unit with children` | Delete/move child sites first |

---

## 16. What is *not* in the product yet (so you don’t look for it)

- No separate **Site Manager** role enum — use `MANAGER` + `orgUnitId`.
- No **Assign manager** control on the org-tree cards (use `/users`).
- Org unit GET does **not** return a full managers/employees/locations payload — only unit fields + counts.
- Work Locations UI may not show org-unit binding even though the field exists in the schema/API.

---

## 17. Quick decision guide

```
Need a region / business unit that will contain sites?
  → Create Division (node, isLeaf = false) as HQ

Need an office / plant / store where people punch and work?
  → Create Leaf Site (isLeaf = true)

Need someone to run that office or region?
  → Create User role=MANAGER, orgUnitId=that Division or Site

Manager proposed a site?
  → HQ Approves on /org-structure or /approvals
```

---

*Last aligned with Phase 3 implementation: `OrgUnitService.create` / approve / reject, Users `orgUnitId` binding, Approvals `ORG_SETTINGS`, UI `/org-structure` + `/users` + `/approvals`.*
