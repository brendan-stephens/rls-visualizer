import type { Command, SchemaData, TableInfo, Role, Policy, CellVerdict, RoleMembership } from '@/types'

const CMD_MAP: Record<string, Command[]> = {
  'ALL': ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  '*': ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'SELECT': ['SELECT'], 'r': ['SELECT'],
  'INSERT': ['INSERT'], 'a': ['INSERT'],
  'UPDATE': ['UPDATE'], 'w': ['UPDATE'],
  'DELETE': ['DELETE'], 'd': ['DELETE'],
}

function getInheritedRoles(roleName: string, memberships: RoleMembership[]): Set<string> {
  const result = new Set<string>([roleName])
  const inheritMemberships = memberships.filter(m => m.inherit)
  let changed = true
  while (changed) {
    changed = false
    for (const m of inheritMemberships) {
      if (result.has(m.member) && !result.has(m.role)) {
        result.add(m.role)
        changed = true
      }
    }
  }
  return result
}

function hasPrivilege(role: Role, table: TableInfo, command: Command, grants: SchemaData['grants'], memberships: RoleMembership[]): boolean {
  if (role.superuser) return true
  const inheritedRoles = getInheritedRoles(role.name, memberships)
  const tableGrants = grants.filter(g => g.schemaName === table.schemaName && g.tableName === table.tableName)
  for (const grant of tableGrants) {
    const matchesPriv = grant.privilege === command || grant.privilege === 'ALL'
    const matchesRole = grant.roleName === 'PUBLIC' || inheritedRoles.has(grant.roleName)
    if (matchesPriv && matchesRole) return true
  }
  return false
}

function getApplicablePolicies(role: Role, table: TableInfo, command: Command, policies: Policy[], memberships: RoleMembership[]): { permissive: Policy[]; restrictive: Policy[] } {
  const inheritedRoles = getInheritedRoles(role.name, memberships)
  const tablePolicies = policies.filter(p => p.schemaName === table.schemaName && p.tableName === table.tableName)
  const applicable = tablePolicies.filter(p => {
    const cmds = CMD_MAP[p.cmd] ?? []
    if (!cmds.includes(command)) return false
    if (p.roles.length === 0 || p.roles.includes('PUBLIC')) return true
    return p.roles.some(r => inheritedRoles.has(r))
  })
  return { permissive: applicable.filter(p => p.permissive), restrictive: applicable.filter(p => !p.permissive) }
}

export function computeVerdict(role: Role, table: TableInfo, command: Command, data: SchemaData): CellVerdict {
  if (!hasPrivilege(role, table, command, data.grants, data.roleMemberships))
    return { verdict: 'denied', predicate: null, policies: [], note: 'No privilege' }
  if (!table.rlsEnabled) return { verdict: 'open', predicate: null, policies: [], note: 'RLS disabled' }
  if (role.superuser) return { verdict: 'open', predicate: null, policies: [], note: 'Superuser bypasses RLS' }
  if (role.bypassrls) return { verdict: 'open', predicate: null, policies: [], note: 'BYPASSRLS attribute' }
  if (table.owner === role.name && !table.forceRls) return { verdict: 'open', predicate: null, policies: [], note: 'Table owner (not forced)' }

  const { permissive, restrictive } = getApplicablePolicies(role, table, command, data.policies, data.roleMemberships)
  if (permissive.length === 0) return { verdict: 'denied', predicate: null, policies: [], note: 'No matching policy' }

  const useWithCheck = command === 'INSERT'
  const isUnconditional = permissive.some(p => {
    const expr = useWithCheck ? p.withCheckSql : p.usingSql
    return expr === null || expr === 'true'
  })
  if (isUnconditional && restrictive.length === 0)
    return { verdict: 'open', predicate: null, policies: permissive, note: 'Unrestricted policy' }

  const preds = permissive.map(p => useWithCheck ? p.withCheckSql : p.usingSql).filter((s): s is string => s !== null)
  return { verdict: 'conditional', predicate: preds.join(' OR '), policies: [...permissive, ...restrictive], note: null }
}
