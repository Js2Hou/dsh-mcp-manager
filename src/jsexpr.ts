/**
 * The `!!js` YAML dialect, in one place.
 *
 * The user patch layer is a YAML array whose values may be `!!js` expressions
 * (`{ __jsExpr: "<expression>" }` after parsing). Two views of the same
 * config must not be confused:
 *
 *  - **stored form** — what the patch file holds: expression nodes are
 *    `{ __jsExpr }` objects (see {@link McpStoredConfig});
 *  - **panel form** — what the settings form shows and posts back: expression
 *    nodes render as the `!!js <expression>` text the file already uses, so a
 *    form save round-trips the expression instead of overwriting it with its
 *    evaluated value (or `[object Object]`).
 *
 * Zero `@deepseek-ai` runtime imports, matching the plugin's portability
 * constraint (it may be installed from any path).
 *
 * @module dsh-mcp-manager/jsexpr
 */
import type { McpServerConfig, McpStoredConfig, McpStoredValue } from './shared.ts'

/** Serialized `!!js` expression node marker. */
const JS_EXPR_KEY = '__jsExpr'

/** Prefix used when rendering an expression node back into panel text. */
const JS_EXPR_PREFIX = '!!js '

/** Whether a value is a serialized loader `!!js` expression node. */
export function isJsExpr(value: unknown): value is { __jsExpr: string } {
  return typeof value === 'object' && value !== null && JS_EXPR_KEY in value
}

/** Render a stored expression node as the `!!js <expression>` panel text. */
export function renderJsExpr(node: { __jsExpr: string }): string {
  return `${JS_EXPR_PREFIX}${node.__jsExpr}`
}

/**
 * Parse panel text back into a stored expression node.
 * @param text - a form value that may carry the `!!js ` prefix.
 * @returns the expression node, or undefined for plain literal text.
 */
export function parseJsExprText(text: string): { __jsExpr: string } | undefined {
  if (!text.startsWith(JS_EXPR_PREFIX)) return undefined
  return { __jsExpr: text.slice(JS_EXPR_PREFIX.length) }
}

/** Project one stored value into panel form (expressions become `!!js …` text). */
function storedValueToPanel(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (isJsExpr(value)) return renderJsExpr(value)
  return undefined
}

/** Project one panel value back into stored form (`!!js …` text becomes a node). */
function panelValueToStored(value: unknown): McpStoredValue | undefined {
  if (typeof value !== 'string') return undefined
  return parseJsExprText(value) ?? value
}

/**
 * Project a raw (stored) config into the panel shape: expression nodes render
 * as `!!js <expression>` text, literals pass through.
 * @param raw - raw config tree from `entry.options.config` or a patch row.
 * @returns the panel-facing config.
 */
export function toPanelConfig(raw: unknown): McpServerConfig {
  const cfg = (raw ?? {}) as Record<string, unknown>
  const value = (key: string): string | undefined => storedValueToPanel(cfg[key])
  const record = (key: string): Record<string, string> | undefined => {
    const source = cfg[key]
    if (typeof source !== 'object' || source === null || Array.isArray(source)) return undefined
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(source)) {
      const projected = storedValueToPanel(v)
      if (projected !== undefined) out[k] = projected
    }
    return out
  }
  const args = Array.isArray(cfg['args'])
    ? (cfg['args'] as unknown[]).map((item) => storedValueToPanel(item) ?? '')
    : undefined
  return {
    serverName: value('serverName') ?? '',
    transport: cfg['transport'] === 'stdio' ? 'stdio' : 'streamable-http',
    url: value('url'),
    command: value('command'),
    args,
    env: record('env'),
    cwd: value('cwd'),
    headers: record('headers'),
    toolCallTimeoutMs: typeof cfg['toolCallTimeoutMs'] === 'number'
      ? cfg['toolCallTimeoutMs']
      : undefined,
    failOnStartupError: typeof cfg['failOnStartupError'] === 'boolean'
      ? cfg['failOnStartupError']
      : undefined,
    reconnect: isRecord(cfg['reconnect']) ? cfg['reconnect'] as McpServerConfig['reconnect'] : undefined,
  }
}

/**
 * Project a panel-facing config back into the stored shape before writing the
 * patch layer: `!!js <expression>` text becomes a `{ __jsExpr }` node again so
 * a form save never silently replaces an expression with its evaluated value.
 * @param config - config submitted by the settings form.
 * @returns the stored config to write into the patch layer.
 */
export function toStoredConfig(config: McpServerConfig): McpStoredConfig {
  const stored: McpStoredConfig = {
    serverName: config.serverName,
    transport: config.transport,
    url: config.url === undefined ? undefined : panelValueToStored(config.url),
    command: config.command === undefined ? undefined : panelValueToStored(config.command),
    cwd: config.cwd === undefined ? undefined : panelValueToStored(config.cwd),
    toolCallTimeoutMs: config.toolCallTimeoutMs,
    failOnStartupError: config.failOnStartupError,
    reconnect: config.reconnect,
  }
  if (config.args !== undefined) {
    stored.args = config.args.map((item) => panelValueToStored(item) ?? item)
  }
  if (config.env !== undefined) {
    stored.env = mapRecord(config.env, panelValueToStored)
  }
  if (config.headers !== undefined) {
    stored.headers = mapRecord(config.headers, panelValueToStored)
  }
  return stored
}

function mapRecord(
  source: Record<string, string>,
  project: (value: unknown) => McpStoredValue | undefined,
): Record<string, McpStoredValue> {
  const out: Record<string, McpStoredValue> = {}
  for (const [key, value] of Object.entries(source)) {
    out[key] = project(value) ?? value
  }
  return out
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !isJsExpr(value)
}
