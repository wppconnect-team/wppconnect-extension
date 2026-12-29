const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/contacts.ts')).href

test('deduplicates numbers after removing formatting and international prefixes', async () => {
  const { parseContactInput } = await import(moduleUrl)
  const parsed = parseContactInput([
    '+55 (11) 99999-9999',
    '0055 11 99999 9999',
    '5511999999999'
  ].join('\n'), 55)

  assert.deepEqual(parsed.contacts, ['5511999999999'])
  assert.equal(parsed.duplicates.length, 2)
  assert.equal(parsed.invalidCount, 0)
})

test('adds the selected country prefix without doubling it or keeping trunk zeroes', async () => {
  const { normalizeContactNumber } = await import(moduleUrl)

  assert.equal(normalizeContactNumber('011 99999-9999', 55), '5511999999999')
  assert.equal(normalizeContactNumber('55 11 99999-9999', 55), '5511999999999')
  assert.equal(normalizeContactNumber('(+55) 11 99999-9999', 55), '5511999999999')
  assert.equal(normalizeContactNumber('+1 415 555 2671', 55), '14155552671')
})

test('keeps local numbers whose area code matches the country prefix', async () => {
  const { normalizeContactNumber } = await import(moduleUrl)

  assert.equal(normalizeContactNumber('55 99999-8888', 55), '5555999998888')
  assert.equal(normalizeContactNumber('351 912 345 678', 351), '351912345678')
  assert.equal(normalizeContactNumber('1 415 555 2671', 1), '14155552671')
})

test('rejects numbers that are too short or too long and counts them', async () => {
  const { parseContactInput } = await import(moduleUrl)
  const parsed = parseContactInput('12345\n+55 11 99999-9999\n1234567890123456', 55)

  assert.deepEqual(parsed.contacts, ['5511999999999'])
  assert.equal(parsed.invalidCount, 2)
  assert.equal(parsed.total, 3)
})

test('summarizes total, unique, duplicated and invalid contacts consistently', async () => {
  const { summarizeContactInput } = await import(moduleUrl)
  const summary = summarizeContactInput('+55 11 99999-9999, 5511999999999; 123; 5511888888888', 55)

  assert.deepEqual(summary, {
    total: 4,
    unique: 2,
    duplicated: 1,
    invalid: 1
  })
})

test('contact summary memo reuses the previous summary until input or prefix changes', async () => {
  const { createContactSummaryMemo } = await import(moduleUrl)
  const summarize = createContactSummaryMemo()
  const first = summarize('1234567, 1234567', 55)

  assert.deepEqual(first, { total: 2, unique: 1, duplicated: 1, invalid: 0 })
  assert.equal(summarize('1234567, 1234567', 55), first)
  const changedPrefix = summarize('1234567, 1234567', 0)
  assert.notEqual(changedPrefix, first)
  assert.deepEqual(changedPrefix, { total: 2, unique: 0, duplicated: 0, invalid: 2 })
  const changedInput = summarize('1234567', 55)
  assert.notEqual(changedInput, first)
  assert.deepEqual(changedInput, { total: 1, unique: 1, duplicated: 0, invalid: 0 })
})
