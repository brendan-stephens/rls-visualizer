export type Verdict = 'open' | 'conditional' | 'denied'
export type Command = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE'

export interface Role {
  name: string
  canLogin: boolean
  superuser: boolean
  bypassrls: boolean
}

export interface Policy {
  policyName: string
  schemaName: string
  tableName: string
  permissive: boolean
  roles: string[]
  cmd: string
  usingSql: string | null
  withCheckSql: string | null
}

export interface TableGrant {
  roleName: string
  schemaName: string
  tableName: string
  privilege: string
}

export interface TableInfo {
  schemaName: string
  tableName: string
  rlsEnabled: boolean
  forceRls: boolean
  owner: string
}

export interface RoleMembership {
  member: string
  role: string
  inherit: boolean
}

export interface SchemaData {
  roles: Role[]
  tables: TableInfo[]
  policies: Policy[]
  grants: TableGrant[]
  roleMemberships: RoleMembership[]
}

export interface CellVerdict {
  verdict: Verdict
  predicate: string | null
  policies: Policy[]
  note: string | null
}
