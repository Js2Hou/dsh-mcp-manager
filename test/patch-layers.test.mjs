/**
 * Unit tests for patch-layer resolution.
 *
 * MCP entries may be declared in the home layer (`$DSH_HOME/cordis.patch.yml`)
 * instead of the profile layer. The loader applies the home layer afterwards,
 * so a `{id, name, disabled}` override appended to the profile layer is
 * discarded — the panel used to report success while nothing changed. These
 * tests pin down which file each mutation must target.
 *
 * Run with `node --test test/`.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { patchLayerFiles, resolveEntryFile } from '../lib/index.js'

/** Create a throwaway DSH_HOME with a profile patch and a home patch. */
function makeHome(homeRows, profileRows) {
  const home = mkdtempSync(join(tmpdir(), 'dsh-mcp-layers-'))
  const profileDir = join(home, 'profiles', 'desktop')
  mkdirSync(profileDir, { recursive: true })
  writeFileSync(join(home, 'cordis.patch.yml'), homeRows, 'utf8')
  writeFileSync(join(profileDir, 'cordis.patch.yml'), profileRows, 'utf8')
  process.env.DSH_HOME = home
  return {
    home,
    homePatch: join(home, 'cordis.patch.yml'),
    profilePatch: join(profileDir, 'cordis.patch.yml'),
  }
}

const HOME_DECLARES_REA = `- insert:
    - id: rea-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: rea
        transport: stdio
        command: node
        args: [rea.mjs, mcp]
      disabled: true
`

const EMPTY = '[]\n'

const PROFILE_DECLARES_LOCAL = `- insert:
    - id: local-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: local
        transport: stdio
        command: node
`

const BARE_OVERRIDE = `- id: rea-mcp
  name: '@deepseek-ai/dsh-mcp-client'
  disabled: false
`

test('layers are searched home-first, profile last (the write target)', () => {
  const { homePatch, profilePatch } = makeHome(EMPTY, EMPTY)
  assert.deepEqual(patchLayerFiles(profilePatch), [homePatch, profilePatch])
})

test('an explicit home patchFile is not duplicated', () => {
  const { homePatch } = makeHome(EMPTY, EMPTY)
  assert.deepEqual(patchLayerFiles(homePatch), [homePatch])
})

test('entry declared in the home layer is edited there', () => {
  const { homePatch, profilePatch } = makeHome(HOME_DECLARES_REA, EMPTY)
  assert.equal(resolveEntryFile(patchLayerFiles(profilePatch), 'rea-mcp'), homePatch)
})

test('stale profile override does not capture a home-declared entry (bug #regression)', () => {
  // The panel used to append this bare row to the profile layer; the loader
  // then ignored it because the home layer is applied afterwards.
  const { homePatch, profilePatch } = makeHome(HOME_DECLARES_REA, BARE_OVERRIDE)
  assert.equal(resolveEntryFile(patchLayerFiles(profilePatch), 'rea-mcp'), homePatch)
})

test('entry declared in the profile layer stays there', () => {
  const { profilePatch } = makeHome(EMPTY, PROFILE_DECLARES_LOCAL)
  assert.equal(resolveEntryFile(patchLayerFiles(profilePatch), 'local-mcp'), profilePatch)
})

test('a bundle-defined entry falls back to the profile layer', () => {
  const { profilePatch } = makeHome(EMPTY, EMPTY)
  assert.equal(resolveEntryFile(patchLayerFiles(profilePatch), 'bundle-mcp'), profilePatch)
})
