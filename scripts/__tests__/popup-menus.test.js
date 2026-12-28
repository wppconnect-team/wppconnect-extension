const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/popupMenus.ts')).href

test('normalizeMenuText lowercases, strips accents and collapses whitespace', async () => {
  const { normalizeMenuText } = await import(moduleUrl)

  assert.equal(normalizeMenuText('  Configurações   do Popup '), 'configuracoes do popup')
  assert.equal(normalizeMenuText('Enviar Áudio / Vídeo'), 'enviar audio / video')
  assert.equal(normalizeMenuText(''), '')
})

test('filterMenuItems returns everything for a blank query and requires all tokens across fields', async () => {
  const { filterMenuItems } = await import(moduleUrl)
  const items = [
    { id: 'sendImage', title: 'Send image', group: 'Media', description: 'Send a picture' },
    { id: 'sendMessage', title: 'Send message', group: 'Messaging', description: 'Bulk broadcast' },
    { id: 'markRead', title: 'Mark read', group: 'Chat', description: 'Conversation actions' }
  ]
  const getText = item => [item.title, item.group, item.description]

  assert.deepEqual(filterMenuItems(items, '   ', getText).map(item => item.id), ['sendImage', 'sendMessage', 'markRead'])
  assert.deepEqual(filterMenuItems(items, 'send media', getText).map(item => item.id), ['sendImage'])
  assert.deepEqual(filterMenuItems(items, 'config', getText), [])
  assert.deepEqual(filterMenuItems([{ id: 'settings', title: 'Configurações' }], 'configuracoes', item => [item.title]).map(item => item.id), ['settings'])
})

test('groupMenuItems preserves first-seen group order and item order inside each group', async () => {
  const { groupMenuItems } = await import(moduleUrl)
  const items = [
    { id: 'a', group: 'Media' },
    { id: 'b', group: 'Messaging' },
    { id: 'c', group: 'Media' },
    { id: 'd', group: 'Chat' }
  ]

  assert.deepEqual(
    groupMenuItems(items, item => item.group).map(group => ({
      group: group.group,
      ids: group.items.map(item => item.id)
    })),
    [
      { group: 'Media', ids: ['a', 'c'] },
      { group: 'Messaging', ids: ['b'] },
      { group: 'Chat', ids: ['d'] }
    ]
  )
  assert.deepEqual(groupMenuItems([], item => item.group), [])
})

test('moveMenuIndex wraps around and handles empty lists', async () => {
  const { moveMenuIndex } = await import(moduleUrl)

  assert.equal(moveMenuIndex(-1, 1, 3), 0)
  assert.equal(moveMenuIndex(-1, -1, 3), 2)
  assert.equal(moveMenuIndex(2, 1, 3), 0)
  assert.equal(moveMenuIndex(0, -1, 3), 2)
  assert.equal(moveMenuIndex(1, 1, 1), 0)
  assert.equal(moveMenuIndex(0, 1, 0), -1)
})

test('getFocusTrapIndex keeps Shift+Tab and Tab inside the command palette', async () => {
  const { getFocusTrapIndex } = await import(moduleUrl)

  assert.equal(getFocusTrapIndex(0, true, 3), 2)
  assert.equal(getFocusTrapIndex(2, false, 3), 0)
  assert.equal(getFocusTrapIndex(0, false, 3), 1)
  assert.equal(getFocusTrapIndex(2, true, 3), 1)
  assert.equal(getFocusTrapIndex(-1, false, 3), 0)
  assert.equal(getFocusTrapIndex(-1, true, 3), 2)
  assert.equal(getFocusTrapIndex(0, false, 0), -1)
})

test('pushRecentModule deduplicates, moves to front and caps the list', async () => {
  const { pushRecentModule } = await import(moduleUrl)

  assert.deepEqual(pushRecentModule(['broadcasts', 'statistics'], 'statistics', 3), ['statistics', 'broadcasts'])
  assert.deepEqual(pushRecentModule(['a', 'b', 'c'], 'd', 3), ['d', 'a', 'b'])
  assert.deepEqual(pushRecentModule([], 'modules', 4), ['modules'])
})

test('parseRecentModules filters unknown ids, duplicates and malformed storage values', async () => {
  const { parseRecentModules } = await import(moduleUrl)
  const allowed = ['broadcasts', 'statistics', 'history']

  assert.deepEqual(parseRecentModules('["statistics","unknown","statistics","history"]', allowed), ['statistics', 'history'])
  assert.deepEqual(parseRecentModules('not-json', allowed), [])
  assert.deepEqual(parseRecentModules('{"modules":["history"]}', allowed), [])
  assert.deepEqual(parseRecentModules('[1,null,"history"]', allowed), ['history'])
  assert.deepEqual(parseRecentModules(null, allowed), [])
})

test('module groups cover every navigation destination exactly once and actions map to known groups', async () => {
  const { MODULE_GROUPS, ACTION_GROUP_BY_ACTION, ACTION_HOME_MODULE } = await import(moduleUrl)

  const moduleIds = MODULE_GROUPS.flatMap(group => group.modules)
  assert.equal(new Set(moduleIds).size, moduleIds.length)
  assert.deepEqual(moduleIds, [
    'waExecutions', 'broadcasts', 'messageTemplates', 'automations',
    'utilities', 'improvements', 'businessTools', 'webhooksApi',
    'statistics', 'history', 'export'
  ])

  assert.equal(ACTION_GROUP_BY_ACTION.sendImage, 'media')
  assert.equal(ACTION_GROUP_BY_ACTION.markRead, 'chat')
  assert.equal(ACTION_GROUP_BY_ACTION.queryContact, 'contacts')
  assert.equal(ACTION_GROUP_BY_ACTION.allWaJsFunctions, 'lab')
  for (const action of Object.keys(ACTION_GROUP_BY_ACTION)) {
    assert.ok(ACTION_HOME_MODULE[action], `missing home module for ${action}`)
  }
  for (const tab of Object.values(ACTION_HOME_MODULE)) {
    assert.ok(moduleIds.includes(tab), `home module ${tab} is not in MODULE_GROUPS`)
  }
})
