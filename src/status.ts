/**
 * Loader/tools status enumeration for MCP server instances.
 *
 * Every MCP server is one `@deepseek-ai/dsh-mcp-client` plugin entry in the
 * loader composition. Its lifecycle phase (mirrored from the Cordis FiberState
 * const enum) plus the number of `mcp__<serverName>__*` tools it currently has
 * registered on the tool registry make up the observable "connection status":
 * a server that successfully connected and synchronized its tool list is
 * `active` with `toolCount > 0`; a disabled entry reports `pending`/`null`; a
 * failing server reports `failed`.
 *
 * @module dsh-mcp-manager/status
 */
import type { Context } from '@deepseek-ai/cordis'
// Type-only: loads the `Context { tools }` and `Context { loader }`
// declaration merges into the program (runtime never imports these packages).
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import { isJsExpr, toPanelConfig } from './jsexpr.ts'
import {
  MCP_CLIENT_PACKAGE,
  type FiberPhase,
  type McpServerConfig,
  type McpServerInfo,
} from './shared.ts'

/** Runtime mirror of the cross-package Cordis FiberState const enum. */
const FIBER_STATE = {
  PENDING: 0,
  LOADING: 1,
  ACTIVE: 2,
  FAILED: 3,
  DISPOSED: 4,
  UNLOADING: 5,
} as const

/**
 * The composed loader nests every row under the root include group, so tree
 * entry ids look like `include:<file-id>` (nested groups add more segments).
 * The user patch file addresses rows by their file-level id, so the plugin
 * strips the leading root-group segment for all id comparisons.
 */
export function normalizeEntryId(id: string): string {
  return id.startsWith('include:') ? id.slice('include:'.length) : id
}

/** Complete public projection of the Cordis Fiber states. */
const FIBER_PHASE: Record<number, FiberPhase> = {
  [FIBER_STATE.PENDING]: 'pending',
  [FIBER_STATE.LOADING]: 'loading',
  [FIBER_STATE.ACTIVE]: 'active',
  [FIBER_STATE.FAILED]: 'failed',
  [FIBER_STATE.DISPOSED]: null,
  [FIBER_STATE.UNLOADING]: 'unloading',
}

/** Normalize a raw mcp-client row config into the panel-facing shape. */
export function toServerConfig(raw: unknown): McpServerConfig {
  // `toPanelConfig` renders `!!js` expression nodes as the `!!js <expr>` text
  // the patch file already uses, so the form round-trips expressions instead
  // of showing their evaluated values or `[object Object]`.
  return toPanelConfig(raw)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  // A `!!js` expression node is an object but not a usable record.
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !isJsExpr(value)
}

/** Count tools registered on the harness registry under a server namespace. */
export function countServerTools(ctx: Context, serverName: string): number {
  if (serverName === '') return 0
  const prefix = `mcp__${serverName}__`
  let count = 0
  // DSH >= 0.3.0 exposes tools via `ctx.tools.getAll()` (returning
  // `ToolDefinition[]`); earlier builds expose `ctx.tools.schemas()`. Probe the
  // newer API first and fall back to the legacy one so the plugin keeps working
  // across versions. Both shapes carry a `.name` field, so the loop is shared.
  // The cast to an untyped record keeps the source compiling against either
  // DSH version's `dsh-tools` type declaration, where only one of the two
  // methods exists.
  const tools = ctx.tools as unknown as {
    getAll?: () => readonly { name: string }[] | undefined
    schemas?: () => readonly { name: string }[] | undefined
  }
  let definitions: readonly { name: string }[] | undefined
  try {
    definitions = tools.getAll?.()
  } catch {
    definitions = undefined
  }
  if (definitions === undefined) {
    try {
      definitions = tools.schemas?.()
    } catch {
      definitions = undefined
    }
  }
  for (const def of definitions ?? []) {
    if (def.name.startsWith(prefix)) count += 1
  }
  return count
}

/** Enumerate every live mcp-client instance with its status projection. */
export function listMcpServers(ctx: Context, userManaged: (id: string) => boolean): McpServerInfo[] {
  const servers: McpServerInfo[] = []
  for (const entry of ctx.loader.entries()) {
    if (entry.options.group) continue
    if (entry.options.name !== MCP_CLIENT_PACKAGE) continue
    // Show the authored values: expression nodes become `!!js <expr>` text so
    // a form save can write them back unchanged (the probe interpolates the
    // stored config separately).
    const config = toServerConfig(entry.options.config ?? {})
    const phase = entry.fiber === undefined ? null : FIBER_PHASE[entry.fiber.state] ?? null
    const id = normalizeEntryId(entry.id)
    servers.push({
      ...config,
      id,
      enabled: !entry.disabled,
      fiberPhase: phase,
      toolCount: countServerTools(ctx, config.serverName),
      userManaged: userManaged(id),
    })
  }
  return servers
}

/** Whether a serverName is already taken by a live mcp-client instance. */
export function serverNameTaken(ctx: Context, serverName: string, exceptId?: string): boolean {
  for (const entry of ctx.loader.entries()) {
    if (entry.options.group) continue
    if (entry.options.name !== MCP_CLIENT_PACKAGE) continue
    // Compare file-level ids (tree ids carry the `include:` root prefix).
    if (exceptId !== undefined && normalizeEntryId(entry.id) === exceptId) continue
    const raw = (entry.options.config ?? {}) as Record<string, unknown>
    if (raw['serverName'] === serverName) return true
  }
  return false
}

/** Whether a loader entry id is already taken (across all plugins). */
export function entryIdTaken(ctx: Context, id: string, exceptId?: string): boolean {
  for (const entry of ctx.loader.entries()) {
    if (normalizeEntryId(entry.id) === id && entry.id !== exceptId) return true
  }
  return false
}
