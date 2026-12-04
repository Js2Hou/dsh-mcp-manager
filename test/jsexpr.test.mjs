/**
 * Unit tests for the `!!js` dialect round-trip (issue #9, second defect).
 *
 * The settings form shows expression nodes as the `!!js <expr>` text the patch
 * file already uses and posts that text back on save; the host restores the
 * nodes before persisting. Without this, a save overwrote the expression with
 * its evaluated value (0.1.7 panel projection) or with `[object Object]` —
 * silent config corruption, and token leakage into the patch file.
 *
 * Run with `node --test test/`.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseJsExprText,
  renderJsExpr,
  toPanelConfig,
  toStoredConfig,
} from '../lib/index.js'

test('renderJsExpr and parseJsExprText are inverse helpers', () => {
  const node = { __jsExpr: "('Bearer ' + 'TOKEN')" }
  const text = renderJsExpr(node)
  assert.equal(text, "!!js ('Bearer ' + 'TOKEN')")
  assert.deepEqual(parseJsExprText(text), node)
  assert.equal(parseJsExprText('plain literal'), undefined)
})

test('toPanelConfig renders expression nodes as !!js text', () => {
  const raw = {
    serverName: 'github',
    transport: 'streamable-http',
    url: 'https://api.githubcopilot.com/mcp/',
    headers: { Authorization: { __jsExpr: "('Bearer ' + 'TOKEN')" } },
    env: { FLAG: { __jsExpr: "'on'" }, PLAIN: 'value' },
    args: ['-y', { __jsExpr: "'pkg'" }],
  }
  const panel = toPanelConfig(raw)
  assert.equal(panel.headers.Authorization, "!!js ('Bearer ' + 'TOKEN')")
  assert.equal(panel.env.FLAG, "!!js 'on'")
  assert.equal(panel.env.PLAIN, 'value')
  assert.deepEqual(panel.args, ['-y', "!!js 'pkg'"])
  assert.equal(JSON.stringify(panel).includes('[object Object]'), false)
})

test('toStoredConfig restores expression nodes from !!js text', () => {
  const stored = toStoredConfig({
    serverName: 'github',
    transport: 'streamable-http',
    url: 'https://api.githubcopilot.com/mcp/',
    headers: { Authorization: "!!js ('Bearer ' + 'TOKEN')", 'X-Literal': 'plain' },
    env: { FLAG: "!!js 'on'" },
  })
  assert.deepEqual(stored.headers.Authorization, { __jsExpr: "('Bearer ' + 'TOKEN')" })
  assert.equal(stored.headers['X-Literal'], 'plain')
  assert.deepEqual(stored.env.FLAG, { __jsExpr: "'on'" })
})

test('a form save round-trips expressions without corrupting the config', () => {
  // 1. authored patch row (stored form)
  const authored = {
    serverName: 'github',
    transport: 'streamable-http',
    url: 'https://api.githubcopilot.com/mcp/',
    headers: { Authorization: { __jsExpr: "('Bearer ' + (process.env.GITHUB_TOKEN ?? ''))" } },
    env: { TOKEN: { __jsExpr: "process.env.GITHUB_TOKEN" } },
  }
  // 2. panel projection shown in the settings form
  const panel = toPanelConfig(authored)
  // 3. the user edits an unrelated literal field and saves the form as-is
  const saved = toStoredConfig({ ...panel, url: 'https://api.githubcopilot.com/mcp/v2' })
  // 4. expressions must survive the round-trip; the literal edit must stick
  assert.deepEqual(saved.headers.Authorization, authored.headers.Authorization)
  assert.deepEqual(saved.env.TOKEN, authored.env.TOKEN)
  assert.equal(saved.url, 'https://api.githubcopilot.com/mcp/v2')
  assert.equal(JSON.stringify(saved).includes('[object Object]'), false)
})

test('plain configs are unchanged by the round-trip', () => {
  const plain = {
    serverName: 'zotero',
    transport: 'streamable-http',
    url: 'http://127.0.0.1:23120/mcp',
    headers: { 'Content-Type': 'application/json' },
    toolCallTimeoutMs: 60000,
    failOnStartupError: false,
  }
  // JSON normalization drops the `undefined` optional keys the projection adds.
  const roundTripped = JSON.parse(JSON.stringify(toStoredConfig(toPanelConfig(plain))))
  assert.deepEqual(roundTripped, plain)
})
