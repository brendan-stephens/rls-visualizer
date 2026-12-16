import { Client } from 'pg'
import type { SchemaData } from '@/types'
import { ROLES_SQL, ROLE_MEMBERSHIPS_SQL, TABLES_SQL, POLICIES_SQL, GRANTS_SQL, USER_SCHEMAS_SQL } from './queries'

// pg doesn't always parse text[] columns from subquery expressions as JS arrays —
// it may return the raw PostgreSQL array notation string e.g. "{PUBLIC,anon}".
function parsePgArray(value: unknown): string[] {
  if (Array.isArray(value)) return value as string[]
  if (typeof value !== 'string' || value === '{}') return []
  return value.slice(1, -1).split(',').map(s => s.replace(/^"|"$/g, ''))
}

export async function introspectDatabase(connectionString: string, schemas?: string[]): Promise<{ data: SchemaData; schemas: string[] }> {
  const useSSL = !connectionString.includes('sslmode=disable')
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000, ssl: useSSL ? { rejectUnauthorized: false } : false })
  await client.connect()
  try {
    let targetSchemas = schemas
    if (!targetSchemas?.length) {
      const r = await client.query(USER_SCHEMAS_SQL)
      targetSchemas = r.rows.map((row: { nspname: string }) => row.nspname)
    }
    // Sequential queries — single Client only supports one query at a time
    const rolesRes = await client.query(ROLES_SQL)
    const membershipsRes = await client.query(ROLE_MEMBERSHIPS_SQL)
    const tablesRes = await client.query(TABLES_SQL, [targetSchemas])
    const policiesRes = await client.query(POLICIES_SQL, [targetSchemas])
    const grantsRes = await client.query(GRANTS_SQL, [targetSchemas])

    const data: SchemaData = {
      roles: rolesRes.rows.map((r: { name: string; can_login: boolean; superuser: boolean; bypassrls: boolean }) => ({ name: r.name, canLogin: r.can_login, superuser: r.superuser, bypassrls: r.bypassrls })),
      roleMemberships: membershipsRes.rows.map((r: { member: string; role: string; inherit: boolean }) => ({ member: r.member, role: r.role, inherit: r.inherit })),
      tables: tablesRes.rows.map((r: { schema_name: string; table_name: string; rls_enabled: boolean; force_rls: boolean; owner: string }) => ({ schemaName: r.schema_name, tableName: r.table_name, rlsEnabled: r.rls_enabled, forceRls: r.force_rls, owner: r.owner })),
      policies: policiesRes.rows.map((r: { schema_name: string; table_name: string; policy_name: string; permissive: boolean; cmd: string; roles: unknown; using_sql: string | null; with_check_sql: string | null }) => ({ policyName: r.policy_name, schemaName: r.schema_name, tableName: r.table_name, permissive: r.permissive, cmd: r.cmd, roles: parsePgArray(r.roles), usingSql: r.using_sql, withCheckSql: r.with_check_sql })),
      grants: grantsRes.rows.map((r: { role_name: string; schema_name: string; table_name: string; privilege_type: string }) => ({ roleName: r.role_name, schemaName: r.schema_name, tableName: r.table_name, privilege: r.privilege_type })),
    }
    return { data, schemas: targetSchemas }
  } finally {
    await client.end()
  }
}
