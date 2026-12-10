import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
const require = createRequire(import.meta.url)
const { COMMUNITY_STYLES, findCommunityStyle } = require('../../.tmp/autotest/src/screens/PlayDetail/folia/communityCatalog.js')
const { FOLIA_MODES, findFoliaMode, normalizeFoliaRandomModes } = require('../../.tmp/autotest/src/screens/PlayDetail/folia/playback.js')

test('community mode IDs map only to pinned Folium archives, not arbitrary paths', () => {
  assert(COMMUNITY_STYLES.length > 1)
  assert.equal(new Set(COMMUNITY_STYLES.map(s => s.id)).size, COMMUNITY_STYLES.length)
  for (const style of COMMUNITY_STYLES) {
    assert.match(style.sha256, /^[a-f0-9]{64}$/)
    assert.match(style.version, /^\d+\.\d+\.\d+$/)
    assert(style.size > 0 && style.size < 2 * 1024 * 1024)
    assert.equal(new URL(style.url).origin, 'https://folium-compound.cielaniska.top')
    assert.equal(findFoliaMode(style.mode), style.mode)
  }
  for (const bad of ['https://example.test', 'community:../../other', 'community:unknown', {}, null]) {
    assert.equal(findCommunityStyle(bad), undefined)
    assert.equal(findFoliaMode(bad), undefined)
  }
})

test('community CSS and module boot stay isolated and no mod joins the default random pool', () => {
  assert.equal(FOLIA_MODES.length, 19)
  assert.deepEqual(normalizeFoliaRandomModes([COMMUNITY_STYLES[0].mode]), [...FOLIA_MODES])
  const html = readFileSync(new URL('../folia-renderer/community/index.html', import.meta.url), 'utf8')
  assert.match(html, /default-src 'none'/)
  assert.match(html, /connect-src blob:;/)
  const adapter = readFileSync(new URL('../folia-renderer/CommunityFrame.tsx', import.meta.url), 'utf8')
  assert.match(adapter, /sandbox="allow-scripts"/)
  assert(!adapter.includes('allow-same-origin'))
})
