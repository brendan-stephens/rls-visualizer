'use client'
import { useEffect, useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { computeVerdict } from '@/lib/access'
import type { SchemaData, Command, CellVerdict, Policy, TableInfo } from '@/types'

const COMMANDS: Command[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE']

function VerdictCell({ verdict, onClick }: { verdict: CellVerdict; onClick: () => void }) {
  const styles: Record<string, string> = {
    open: 'bg-green-900 text-green-300 border-green-800 hover:bg-green-800',
    conditional: 'bg-yellow-900 text-yellow-300 border-yellow-800 hover:bg-yellow-800',
    denied: 'bg-gray-800 text-gray-600 border-gray-700 hover:bg-gray-700',
  }
  const labels: Record<string, string> = { open: 'OPEN', conditional: 'COND', denied: 'DENY' }
  return (
    <button
      onClick={onClick}
      title={verdict.note ?? verdict.predicate ?? undefined}
      className={`${styles[verdict.verdict]} text-xs font-mono font-bold px-2 py-1 rounded border cursor-pointer transition-colors w-full`}
    >
      {labels[verdict.verdict]}
    </button>
  )
}

interface AuditIssue {
  severity: 'HIGH' | 'MEDIUM' | 'LOW'
  title: string
  description: string
}

function computeAuditIssues(data: SchemaData): AuditIssue[] {
  const issues: AuditIssue[] = []
  const sensitiveRoleNames = ['anon', 'anonymous', 'public']
  const anonRole = data.roles.find(r => sensitiveRoleNames.includes(r.name.toLowerCase()))

  for (const table of data.tables) {
    const tableKey = `${table.schemaName}.${table.tableName}`
    if (!table.rlsEnabled) {
      const anonGrants = data.grants.filter(g =>
        g.schemaName === table.schemaName && g.tableName === table.tableName &&
        (sensitiveRoleNames.includes(g.roleName.toLowerCase()) || g.roleName === 'PUBLIC')
      )
      if (anonGrants.length > 0) {
        issues.push({
          severity: 'HIGH',
          title: `RLS disabled with public grants on "${tableKey}"`,
          description: `Table has RLS disabled but grants to: ${[...new Set(anonGrants.map(g => g.roleName))].join(', ')}. All rows exposed.`,
        })
      } else {
        issues.push({
          severity: 'LOW',
          title: `RLS disabled on "${tableKey}"`,
          description: `No RLS enabled — any role with grants can read all rows.`,
        })
      }
    } else {
      const tablePolicies = data.policies.filter(p => p.schemaName === table.schemaName && p.tableName === table.tableName)
      if (tablePolicies.length === 0) {
        issues.push({
          severity: 'MEDIUM',
          title: `No policies on RLS-enabled "${tableKey}"`,
          description: `RLS is ON but no policies exist — all non-owner access is denied by default.`,
        })
      }
    }
    if (anonRole) {
      for (const cmd of COMMANDS) {
        const v = computeVerdict(anonRole, table, cmd, data)
        if (v.verdict === 'open') {
          issues.push({
            severity: 'HIGH',
            title: `"${anonRole.name}" has unrestricted ${cmd} on "${tableKey}"`,
            description: `The anonymous role can ${cmd} ALL rows.${v.note ? ` Reason: ${v.note}.` : ''}`,
          })
        }
      }
    }
  }
  const order: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 }
  return issues.sort((a, b) => order[a.severity] - order[b.severity])
}

function PolicySuggestions({ policy }: { policy: Policy }) {
  const suggestions: string[] = []
  if (policy.roles.length === 0 || policy.roles.includes('PUBLIC'))
    suggestions.push('Applies to PUBLIC — consider restricting to `authenticated` or specific roles.')
  if (!policy.usingSql && !policy.withCheckSql)
    suggestions.push('No row filter — grants access to ALL rows. Add a USING clause.')
  if (policy.usingSql === 'true' || policy.withCheckSql === 'true')
    suggestions.push('Filter is `true` — all rows pass. Consider `auth.uid() = user_id` for per-user isolation.')
  if (policy.cmd === '*' || policy.cmd === 'ALL')
    suggestions.push('ALL command — consider splitting into per-command policies for finer control.')
  if (suggestions.length === 0) return null
  return (
    <div className="mt-3 space-y-1.5">
      <p className="text-xs font-semibold text-indigo-400 uppercase tracking-wide">Suggestions</p>
      {suggestions.map((s, i) => (
        <div key={i} className="text-xs text-gray-300 bg-indigo-950/50 border border-indigo-900 rounded px-3 py-2">
          💡 {s}
        </div>
      ))}
    </div>
  )
}

export default function DashboardPage() {
  const router = useRouter()
  const [data, setData] = useState<SchemaData | null>(null)
  const [schemas, setSchemas] = useState<string[]>([])
  const [selectedRole, setSelectedRole] = useState('')
  const [activeTab, setActiveTab] = useState<'matrix' | 'audit' | 'policies'>('matrix')
  const [selectedCell, setSelectedCell] = useState<{ table: TableInfo; command: Command; verdict: CellVerdict } | null>(null)
  const [policySearch, setPolicySearch] = useState('')
  const [tableSearch, setTableSearch] = useState('')
  const [schemaFilter, setSchemaFilter] = useState('all')
  const [visibleCommands, setVisibleCommands] = useState<Set<Command>>(new Set(COMMANDS))
  const [visibleVerdicts, setVisibleVerdicts] = useState<Set<Verdict>>(new Set(['open', 'conditional']))
  const [rlsFilter, setRlsFilter] = useState<Set<'on' | 'off'>>(new Set(['on', 'off']))

  function toggleCommand(cmd: Command) {
    setVisibleCommands(prev => {
      const next = new Set(prev)
      if (next.has(cmd) && next.size > 1) next.delete(cmd)
      else next.add(cmd)
      return next
    })
  }

  function toggleVerdict(v: Verdict) {
    setVisibleVerdicts(prev => {
      const next = new Set(prev)
      if (next.has(v) && next.size > 1) next.delete(v)
      else next.add(v)
      return next
    })
  }

  useEffect(() => {
    const stored = sessionStorage.getItem('rlsData')
    const storedSchemas = sessionStorage.getItem('rlsSchemas')
    if (!stored) { router.push('/'); return }
    const parsed = JSON.parse(stored) as SchemaData
    setData(parsed)
    setSchemas(JSON.parse(storedSchemas ?? '[]') as string[])
    const anonRole = parsed.roles.find(r => ['anon', 'anonymous'].includes(r.name.toLowerCase()))
    setSelectedRole(anonRole?.name ?? parsed.roles[0]?.name ?? '')
  }, [router])

  const role = useMemo(() => data?.roles.find(r => r.name === selectedRole) ?? null, [data, selectedRole])
  const filteredTables = useMemo(() => {
    if (!data) return []
    return data.tables.filter(t => {
      if (schemaFilter !== 'all' && t.schemaName !== schemaFilter) return false
      if (tableSearch && !t.tableName.toLowerCase().includes(tableSearch.toLowerCase())) return false
      return true
    })
  }, [data, schemaFilter, tableSearch])

  const matrixData = useMemo(() => {
    if (!data || !role) return {} as Record<string, Record<Command, CellVerdict>>
    const result: Record<string, Record<Command, CellVerdict>> = {}
    for (const table of filteredTables) {
      const key = `${table.schemaName}.${table.tableName}`
      result[key] = {} as Record<Command, CellVerdict>
      for (const cmd of COMMANDS) result[key][cmd] = computeVerdict(role, table, cmd, data)
    }
    return result
  }, [data, role, filteredTables])

  const verdictFilteredTables = useMemo(() => {
    return filteredTables.filter(table => {
      const rlsKey = table.rlsEnabled ? 'on' : 'off'
      if (!rlsFilter.has(rlsKey)) return false
      const key = `${table.schemaName}.${table.tableName}`
      return COMMANDS.some(cmd =>
        visibleCommands.has(cmd) && visibleVerdicts.has(matrixData[key]?.[cmd]?.verdict)
      )
    })
  }, [filteredTables, matrixData, visibleCommands, visibleVerdicts, rlsFilter])

  const auditIssues = useMemo(() => data ? computeAuditIssues(data) : [], [data])
  const filteredPolicies = useMemo(() => {
    if (!data) return []
    const q = policySearch.toLowerCase()
    if (!q) return data.policies
    return data.policies.filter(p =>
      p.policyName.toLowerCase().includes(q) ||
      p.tableName.toLowerCase().includes(q) ||
      p.roles.some(r => r.toLowerCase().includes(q))
    )
  }, [data, policySearch])
  const uniqueSchemas = useMemo(() => [...new Set(data?.tables.map(t => t.schemaName) ?? [])], [data])
  const highIssues = auditIssues.filter(i => i.severity === 'HIGH').length

  if (!data) {
    return <div className="min-h-screen flex items-center justify-center"><div className="text-gray-400">Loading...</div></div>
  }

  const sevStyle: Record<string, string> = {
    HIGH: 'bg-red-950 border-red-800 text-red-300',
    MEDIUM: 'bg-yellow-950 border-yellow-800 text-yellow-300',
    LOW: 'bg-gray-900 border-gray-700 text-gray-400',
  }
  const sevBadge: Record<string, string> = {
    HIGH: 'bg-red-800 text-red-200',
    MEDIUM: 'bg-yellow-800 text-yellow-200',
    LOW: 'bg-gray-700 text-gray-300',
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden">
      {/* Nav */}
      <nav className="border-b border-gray-800 bg-gray-900 px-6 py-3 flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center flex-shrink-0">
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
          </div>
          <span className="font-semibold text-white">RLS Visualizer</span>
          <span className="text-gray-700">|</span>
          <span className="text-gray-400 text-sm">{schemas.join(', ')}</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-gray-500">{data.tables.length} tables · {data.policies.length} policies · {data.roles.length} roles</span>
          <button
            onClick={() => { sessionStorage.clear(); router.push('/') }}
            className="text-sm text-gray-400 hover:text-gray-200 bg-gray-800 hover:bg-gray-700 px-3 py-1.5 rounded-lg transition-colors"
          >
            New Connection
          </button>
        </div>
      </nav>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <aside className="w-60 border-r border-gray-800 bg-gray-900 p-4 overflow-y-auto flex-shrink-0">
          <div className="mb-5">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Schema</p>
            <select
              value={schemaFilter}
              onChange={e => setSchemaFilter(e.target.value)}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-indigo-500"
            >
              <option value="all">All schemas</option>
              {uniqueSchemas.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Roles</p>
            <div className="space-y-0.5">
              {data.roles.map(r => (
                <button
                  key={r.name}
                  onClick={() => setSelectedRole(r.name)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-sm transition-colors flex items-center justify-between gap-1 ${
                    r.name === selectedRole
                      ? 'bg-indigo-950 border border-indigo-800 text-indigo-200'
                      : 'hover:bg-gray-800 text-gray-300'
                  }`}
                >
                  <span className="font-mono text-xs truncate">{r.name}</span>
                  <div className="flex gap-0.5 flex-shrink-0">
                    {r.superuser && <span className="text-[10px] bg-red-900 text-red-400 px-1 rounded">SU</span>}
                    {r.bypassrls && <span className="text-[10px] bg-yellow-900 text-yellow-400 px-1 rounded">BR</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-6 pt-4 border-t border-gray-800">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Legend</p>
            <div className="space-y-1.5 text-xs">
              {[
                { label: 'OPEN', style: 'bg-green-900 text-green-300 border-green-800', desc: 'All rows accessible' },
                { label: 'COND', style: 'bg-yellow-900 text-yellow-300 border-yellow-800', desc: 'Policy-filtered rows' },
                { label: 'DENY', style: 'bg-gray-800 text-gray-600 border-gray-700', desc: 'No access' },
              ].map(({ label, style, desc }) => (
                <div key={label} className="flex items-center gap-2">
                  <span className={`${style} border px-2 py-0.5 rounded font-mono text-[11px] flex-shrink-0`}>{label}</span>
                  <span className="text-gray-500">{desc}</span>
                </div>
              ))}
              <div className="mt-1 text-gray-600 leading-5">SU = Superuser · BR = BYPASSRLS</div>
            </div>
          </div>
        </aside>

        {/* Main */}
        <main className="flex-1 overflow-hidden flex flex-col">
          <div className="border-b border-gray-800 px-6 flex gap-0 flex-shrink-0">
            {(['matrix', 'audit', 'policies'] as const).map(tab => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === tab ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-gray-400 hover:text-gray-200'
                }`}
              >
                {tab === 'matrix' && 'Access Matrix'}
                {tab === 'audit' && `Security Audit${highIssues > 0 ? ` · ${highIssues} HIGH` : ''}`}
                {tab === 'policies' && `Policies · ${data.policies.length}`}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-hidden flex">
            {/* Matrix Tab */}
            {activeTab === 'matrix' && (
              <div className="flex-1 overflow-auto p-6">
                {/* Role selector */}
                <div className="flex items-center gap-3 mb-4">
                  <span className="text-sm text-gray-400">Role:</span>
                  <select
                    value={selectedRole}
                    onChange={e => setSelectedRole(e.target.value)}
                    className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-gray-200 font-mono focus:outline-none focus:border-indigo-500"
                  >
                    {data.roles.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                  </select>
                  {role && (
                    <div className="flex gap-1.5">
                      {role.superuser && <span className="text-xs bg-red-900 text-red-300 px-2 py-0.5 rounded-full">Superuser</span>}
                      {role.bypassrls && <span className="text-xs bg-yellow-900 text-yellow-300 px-2 py-0.5 rounded-full">BYPASSRLS</span>}
                      {role.canLogin && <span className="text-xs bg-blue-900 text-blue-300 px-2 py-0.5 rounded-full">Can Login</span>}
                    </div>
                  )}
                  <span className="text-xs text-gray-600 ml-auto">Click any cell for details</span>
                </div>
                <div className="rounded-lg border border-gray-800 overflow-hidden">
                  <table className="w-full text-sm border-collapse">
                    <thead className="group">
                      {/* Column headers */}
                      <tr className="bg-gray-800">
                        <th className="text-left px-4 py-2.5 text-gray-400 font-medium text-xs uppercase tracking-wide border-r border-gray-700">Table</th>
                        <th className="text-center px-3 py-2.5 text-gray-400 font-medium text-xs uppercase tracking-wide border-r border-gray-700">RLS</th>
                        {COMMANDS.map(cmd => (
                          <th key={cmd} className="w-20">
                            <button
                              onClick={() => toggleCommand(cmd)}
                              title={visibleCommands.has(cmd) ? `Exclude ${cmd} from row filter` : `Include ${cmd} in row filter`}
                              className={`w-full px-3 py-2.5 text-xs font-medium uppercase tracking-wide transition-colors ${
                                visibleCommands.has(cmd) ? 'text-gray-200 hover:text-white' : 'text-gray-500 hover:text-gray-400'
                              }`}
                            >
                              {cmd}
                            </button>
                          </th>
                        ))}
                      </tr>
                      {/* Filter row — hidden until header hover, or when any filter is active */}
                      <tr className={`bg-gray-900 border-t border-gray-700 transition-opacity duration-150 ${
                        tableSearch || rlsFilter.size < 2 || visibleVerdicts.size < 3
                          ? 'opacity-100'
                          : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
                      }`}>
                        <th className="px-3 py-2 border-r border-gray-800">
                          <input
                            type="text"
                            placeholder="Filter tables…"
                            value={tableSearch}
                            onChange={e => setTableSearch(e.target.value)}
                            className="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-indigo-500 font-mono font-normal"
                          />
                        </th>
                        <th className="px-2 py-2 border-r border-gray-800">
                          <div className="flex gap-1 justify-center">
                            {(['on', 'off'] as const).map(state => (
                              <button
                                key={state}
                                onClick={() => setRlsFilter(prev => {
                                  const next = new Set(prev)
                                  if (next.has(state) && next.size > 1) next.delete(state)
                                  else next.add(state)
                                  return next
                                })}
                                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border transition-colors ${
                                  rlsFilter.has(state)
                                    ? state === 'on' ? 'bg-green-900 text-green-300 border-green-800' : 'bg-gray-800 text-gray-400 border-gray-600'
                                    : 'bg-transparent text-gray-600 border-gray-700'
                                }`}
                              >
                                {state.toUpperCase()}
                              </button>
                            ))}
                          </div>
                        </th>
                        <th colSpan={4} className="px-3 py-2">
                          <div className="flex gap-1.5 justify-center">
                            {([
                              { v: 'open' as Verdict,        label: 'OPEN', active: 'bg-green-900 text-green-300 border-green-800' },
                              { v: 'conditional' as Verdict, label: 'COND', active: 'bg-yellow-900 text-yellow-300 border-yellow-800' },
                              { v: 'denied' as Verdict,      label: 'DENY', active: 'bg-gray-800 text-gray-400 border-gray-600' },
                            ].map(({ v, label, active }) => (
                              <button
                                key={v}
                                onClick={() => toggleVerdict(v)}
                                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border transition-colors ${
                                  visibleVerdicts.has(v) ? active : 'bg-transparent text-gray-600 border-gray-700'
                                }`}
                              >
                                {label}
                              </button>
                            )))}
                          </div>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {verdictFilteredTables.map((table, i) => {
                        const key = `${table.schemaName}.${table.tableName}`
                        return (
                          <tr key={key} className={`border-t border-gray-800 ${i % 2 === 0 ? '' : 'bg-gray-900/40'}`}>
                            <td className="px-4 py-2 border-r border-gray-800">
                              <div className="text-[11px] text-gray-500 font-mono">{table.schemaName}.</div>
                              <div className="text-sm text-gray-200 font-mono">{table.tableName}</div>
                            </td>
                            <td className="px-3 py-2 text-center border-r border-gray-800">
                              {table.rlsEnabled
                                ? <span className="text-[11px] bg-green-900 text-green-300 px-1.5 py-0.5 rounded">ON{table.forceRls ? '+F' : ''}</span>
                                : <span className="text-[11px] bg-gray-800 text-gray-500 px-1.5 py-0.5 rounded">OFF</span>
                              }
                            </td>
                            {COMMANDS.map(cmd => {
                              const v = matrixData[key]?.[cmd]
                              return (
                                <td key={cmd} className="px-2 py-2">
                                  {v && <VerdictCell verdict={v} onClick={() => setSelectedCell({ table, command: cmd, verdict: v })} />}
                                </td>
                              )
                            })}
                          </tr>
                        )
                      })}
                      {verdictFilteredTables.length === 0 && (
                        <tr><td colSpan={6} className="text-center py-16 text-gray-600">
                          {filteredTables.length === 0 ? 'No tables found' : 'No tables match the active filters'}
                        </td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Audit Tab */}
            {activeTab === 'audit' && (
              <div className="flex-1 overflow-auto p-6">
                <h2 className="text-base font-semibold text-white mb-4">
                  Security Audit — {auditIssues.length} issue{auditIssues.length !== 1 ? 's' : ''}
                </h2>
                {auditIssues.length === 0
                  ? <div className="text-center py-16 text-gray-500">✓ No issues found</div>
                  : (
                    <div className="space-y-2">
                      {auditIssues.map((issue, i) => (
                        <div key={i} className={`border rounded-lg px-4 py-3 ${sevStyle[issue.severity]}`}>
                          <div className="flex items-start gap-3">
                            <span className={`text-[11px] font-bold px-2 py-0.5 rounded flex-shrink-0 mt-0.5 ${sevBadge[issue.severity]}`}>
                              {issue.severity}
                            </span>
                            <div>
                              <p className="font-medium text-sm">{issue.title}</p>
                              <p className="text-xs mt-0.5 opacity-75">{issue.description}</p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                }
              </div>
            )}

            {/* Policies Tab */}
            {activeTab === 'policies' && (
              <div className="flex-1 overflow-auto p-6">
                <input
                  type="text"
                  placeholder="Search by policy name, table, or role..."
                  value={policySearch}
                  onChange={e => setPolicySearch(e.target.value)}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-indigo-500 mb-4"
                />
                <div className="space-y-2">
                  {filteredPolicies.map((policy, i) => (
                    <div key={i} className="bg-gray-900 border border-gray-800 rounded-lg p-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm text-white">{policy.policyName}</span>
                        <span className="text-gray-600 text-xs">on</span>
                        <span className="font-mono text-sm text-indigo-400">{policy.schemaName}.{policy.tableName}</span>
                        <div className="flex gap-1.5 ml-auto flex-wrap">
                          <span className={`text-[11px] px-2 py-0.5 rounded ${policy.permissive ? 'bg-green-900 text-green-300' : 'bg-orange-900 text-orange-300'}`}>
                            {policy.permissive ? 'PERMISSIVE' : 'RESTRICTIVE'}
                          </span>
                          <span className="text-[11px] bg-gray-800 text-gray-300 px-2 py-0.5 rounded font-mono">
                            {policy.cmd === '*' || policy.cmd === 'ALL' ? 'ALL' : policy.cmd}
                          </span>
                          {(policy.roles.length === 0 || policy.roles.includes('PUBLIC'))
                            ? <span className="text-[11px] bg-orange-950 text-orange-300 px-2 py-0.5 rounded border border-orange-900">PUBLIC</span>
                            : policy.roles.map(r => <span key={r} className="text-[11px] bg-gray-800 text-gray-300 px-2 py-0.5 rounded">{r}</span>)
                          }
                        </div>
                      </div>
                      {policy.usingSql && (
                        <div className="mt-2 text-xs font-mono">
                          <span className="text-gray-500">USING: </span>
                          <code className="text-green-400">{policy.usingSql}</code>
                        </div>
                      )}
                      {policy.withCheckSql && (
                        <div className="mt-1 text-xs font-mono">
                          <span className="text-gray-500">WITH CHECK: </span>
                          <code className="text-blue-400">{policy.withCheckSql}</code>
                        </div>
                      )}
                      <PolicySuggestions policy={policy} />
                    </div>
                  ))}
                  {filteredPolicies.length === 0 && (
                    <div className="text-center py-16 text-gray-500">No policies match</div>
                  )}
                </div>
              </div>
            )}

            {/* Detail Panel */}
            {selectedCell && activeTab === 'matrix' && (
              <div className="w-80 border-l border-gray-800 bg-gray-900 overflow-y-auto flex-shrink-0">
                <div className="p-4 border-b border-gray-800 flex items-center justify-between">
                  <h3 className="font-semibold text-sm text-white">Cell Details</h3>
                  <button
                    onClick={() => setSelectedCell(null)}
                    className="text-gray-500 hover:text-gray-200 w-6 h-6 flex items-center justify-center rounded hover:bg-gray-800 text-lg"
                  >
                    ×
                  </button>
                </div>
                <div className="p-4 space-y-4 text-sm">
                  <div>
                    <p className="text-xs text-gray-500 mb-1">Table</p>
                    <p className="font-mono text-indigo-400 text-sm">{selectedCell.table.schemaName}.{selectedCell.table.tableName}</p>
                  </div>
                  <div className="flex gap-4">
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Role</p>
                      <code className="font-mono text-gray-200 text-xs bg-gray-800 px-2 py-1 rounded">{selectedRole}</code>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Command</p>
                      <code className="font-mono text-gray-200 text-xs bg-gray-800 px-2 py-1 rounded">{selectedCell.command}</code>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 mb-1">Access</p>
                    <span className={`text-xs font-bold px-3 py-1 rounded ${
                      selectedCell.verdict.verdict === 'open' ? 'bg-green-900 text-green-200' :
                      selectedCell.verdict.verdict === 'conditional' ? 'bg-yellow-900 text-yellow-200' :
                      'bg-gray-800 text-gray-400'
                    }`}>
                      {selectedCell.verdict.verdict.toUpperCase()}
                    </span>
                  </div>
                  {selectedCell.verdict.note && (
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Reason</p>
                      <p className="text-xs text-gray-300">{selectedCell.verdict.note}</p>
                    </div>
                  )}
                  {selectedCell.verdict.predicate && (
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Row Filter</p>
                      <code className="text-xs text-green-400 font-mono bg-gray-800 p-2 rounded block break-all">{selectedCell.verdict.predicate}</code>
                    </div>
                  )}
                  <div className="pt-2 border-t border-gray-800">
                    <p className="text-xs text-gray-500 mb-1">Table Status</p>
                    <div className="flex gap-1.5">
                      <span className={`text-[11px] px-2 py-0.5 rounded ${selectedCell.table.rlsEnabled ? 'bg-green-900 text-green-300' : 'bg-red-900 text-red-300'}`}>
                        RLS {selectedCell.table.rlsEnabled ? 'ON' : 'OFF'}
                      </span>
                      {selectedCell.table.forceRls && <span className="text-[11px] bg-yellow-900 text-yellow-300 px-2 py-0.5 rounded">FORCE</span>}
                    </div>
                    <p className="text-xs text-gray-500 mt-1.5">Owner: <span className="font-mono text-gray-300">{selectedCell.table.owner}</span></p>
                  </div>
                  {selectedCell.verdict.policies.length > 0 && (
                    <div>
                      <p className="text-xs text-gray-500 mb-2">Matching Policies ({selectedCell.verdict.policies.length})</p>
                      <div className="space-y-2">
                        {selectedCell.verdict.policies.map((p, i) => (
                          <div key={i} className="bg-gray-800 rounded-lg p-3">
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="font-mono text-xs text-white font-semibold">{p.policyName}</span>
                              <span className={`text-[10px] px-1.5 py-0.5 rounded ${p.permissive ? 'bg-green-900 text-green-300' : 'bg-orange-900 text-orange-300'}`}>
                                {p.permissive ? 'PERM' : 'REST'}
                              </span>
                            </div>
                            {p.usingSql && (
                              <div className="text-[11px] font-mono">
                                <span className="text-gray-500">USING: </span>
                                <code className="text-green-400">{p.usingSql}</code>
                              </div>
                            )}
                            {p.withCheckSql && (
                              <div className="text-[11px] font-mono mt-0.5">
                                <span className="text-gray-500">CHECK: </span>
                                <code className="text-blue-400">{p.withCheckSql}</code>
                              </div>
                            )}
                            <PolicySuggestions policy={p} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
