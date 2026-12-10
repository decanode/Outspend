import fs from 'fs'
import path from 'path'
import { parseQueueLine, notificationText, notificationToMessage, messagesFromLines, defaultAllowlist, notificationAppNames } from '../src/services/NotificationParser'
import { analyzeSms } from '../src/services/RegexEngine'
import { notificationNudge, notificationStatusLine } from '../src/services/NotificationAccess'

const NOW = new Date(2027, 0, 5, 12, 0).getTime()
const DIR = path.join(__dirname, 'fixtures', 'notifications')
const cases = fs.readdirSync(DIR).filter(f => f.endsWith('.json'))
  .flatMap(f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')).cases || [])

const read = (c) => {
  const msg = notificationToMessage({ package: c.package, title: c.title || '', text: c.text || '', bigText: c.bigText || '', postTime: NOW })
  if (!msg) return null
  return analyzeSms(msg.sender, msg.body, msg.timestamp, undefined, { notification: true, merchantHint: msg.merchantHint }).tx || null
}

describe('notification fixtures', () => {
  test.each(cases.map(c => [c.name, c]))('%s', (_name, c) => {
    const tx = read(c)
    if (!c.expect) { expect(tx).toBeNull(); return }
    expect(tx).not.toBeNull()
    expect(tx.type).toBe(c.expect.type)
    expect(tx.amount).toBe(c.expect.amount)
    if (c.expect.merchant) expect(tx.merchant).toBe(c.expect.merchant)
    expect(tx.source).toBe('NOTIFICATION')
  })
})

describe('notification reading', () => {
  test('queue lines: bad input is dropped, long text is capped', () => {
    expect(parseQueueLine('not json')).toBeNull()
    expect(parseQueueLine('{"title":"x"}')).toBeNull()
    expect(parseQueueLine('{"package":"a.b","postTime":0}')).toBeNull()
    const n = parseQueueLine(JSON.stringify({ package: 'com.phonepe.app', title: 't', text: 'x'.repeat(5000), postTime: NOW }))
    expect(n.text.length).toBe(2000)
  })

  test('title and the longer of text and big text make one line', () => {
    expect(notificationText({ title: 'Paid ₹45', text: 'to X', bigText: '' })).toBe('Paid ₹45 to X')
    expect(notificationText({ title: 'Paid', text: 'a', bigText: 'Paid ₹45 to Chai' })).toBe('Paid Paid ₹45 to Chai')
  })

  test('an app that is not allowed is dropped, even with a payment inside', () => {
    const n = { package: 'com.example.chat', title: 'Paid ₹120', text: 'to Ramesh', bigText: '', postTime: NOW }
    expect(notificationToMessage(n)).toBeNull()
    expect(notificationToMessage({ ...n, package: 'com.phonepe.app' })).not.toBeNull()
    expect(notificationToMessage({ ...n, package: 'com.phonepe.app' }, { allowed: ['net.one97.paytm'] })).toBeNull()
  })

  test('the same notification has the same id, a different time a different one', () => {
    const id = (t) => {
      const m = notificationToMessage({ package: 'com.phonepe.app', title: 'Paid ₹20', text: 'to Chai', bigText: '', postTime: t })
      return analyzeSms(m.sender, m.body, m.timestamp, undefined, { notification: true }).tx.external_id
    }
    expect(id(NOW)).toBe(id(NOW))
    expect(id(NOW)).not.toBe(id(NOW + 60000))
  })

  test('lines become messages; the rest are dropped', () => {
    const lines = [
      JSON.stringify({ package: 'com.phonepe.app', title: 'Paid ₹120', text: 'to Ramesh Kumar', postTime: NOW }),
      JSON.stringify({ package: 'com.phonepe.app', title: 'Offer', text: 'Win up to ₹100', postTime: NOW }),
      'garbage',
    ]
    const messages = messagesFromLines(lines)
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({ sender: 'com.phonepe.app', notification: true })
  })

  test('the default list names the UPI apps first and every bank package is marked to verify', () => {
    expect(defaultAllowlist()).toEqual(expect.arrayContaining(['com.phonepe.app', 'com.google.android.apps.nbu.paisa.user', 'net.one97.paytm', 'in.org.npci.upiapp']))
    expect(notificationAppNames()).toContain('PhonePe')
    const rules = require('../src/regions/india/notificationRules.json')
    for (const a of rules.apps) if (a.kind !== 'upi') expect(a.verify).toBe(true)
  })

  test('the phone-side list and the rules file name the same apps, and WhatsApp is not one of them', () => {
    const kt = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/com/decanode/outspend/NotificationAllowlist.kt'), 'utf8')
    const block = kt.slice(kt.indexOf('val DEFAULTS'), kt.indexOf('val MIXED'))
    const native = [...block.matchAll(/^\s*"([A-Za-z0-9._]+)",/gm)].map(m => m[1]).sort()
    expect(native).toEqual([...defaultAllowlist()].sort())
    expect(native.some(p => p.includes('whatsapp'))).toBe(false)
    const mixed = kt.slice(kt.indexOf('val MIXED'), kt.indexOf('private val AMOUNT'))
    const rules = require('../src/regions/india/notificationRules.json')
    for (const a of rules.apps.filter(x => x.kind === 'mixed')) expect(mixed).toContain(a.package)
  })
})

describe('when to talk about notifications', () => {
  const base = { available: true, enabled: false, accepted: false, dismissedAt: null, now: NOW }
  test('offer, lost, and silence', () => {
    expect(notificationNudge(base)).toEqual({ kind: 'offer' })
    expect(notificationNudge({ ...base, accepted: true })).toEqual({ kind: 'lost' })
    expect(notificationNudge({ ...base, enabled: true })).toBeNull()
    expect(notificationNudge({ ...base, available: false })).toBeNull()
    expect(notificationNudge({ ...base, dismissedAt: NOW - 86400000 })).toBeNull()
    expect(notificationNudge({ ...base, dismissedAt: NOW - 8 * 86400000 })).toEqual({ kind: 'offer' })
  })
  test('status lines', () => {
    expect(notificationStatusLine({ available: false, enabled: false })).toMatch(/Not available/)
    expect(notificationStatusLine({ available: true, enabled: true })).toMatch(/^On/)
  })
})
