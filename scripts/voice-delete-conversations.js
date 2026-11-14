#!/usr/bin/env node
/**
 * voice-delete-conversations.js — delete every stored ElevenLabs conversation
 * for THIS app's agent, and nothing else. (D269, 14 November 2026.)
 *
 * WHAT IT TOUCHES
 *   Only DELETE /v1/convai/conversations/{conversation_id}, and only for ids
 *   returned by a list scoped to this agent. It never calls a delete on the
 *   agent, its knowledge base, or anything that is not one of those
 *   conversations. There is no code path here that writes agent config.
 *
 * THE AGENT ID IS NOT RESTATED HERE. It is read out of src/App.jsx, which is
 * where it is hardcoded, so this script cannot drift onto a different agent
 * than the app talks to. If the constant moves or changes shape, the script
 * refuses rather than guessing.
 *
 * THE KEY IS NEVER PRINTED. .env.local is parsed in-process into
 * process.env.ELEVENLABS_API_KEY; the file is not echoed, the value is not
 * logged, and it is never passed as a command-line argument (shell history
 * keeps those). An already-set process.env.ELEVENLABS_API_KEY wins, so CI or
 * a shell export can supply it without the file.
 *
 * NO CONTENT IS PRINTED. Conversation titles, transcripts and summaries are
 * never read out of the list response — only ids and start times, because the
 * report is a count and a date range.
 *
 * USAGE
 *   node scripts/voice-delete-conversations.js            # dry run: reports what it WOULD delete
 *   node scripts/voice-delete-conversations.js --confirm  # deletes
 *
 * Deletion is irreversible and ElevenLabs keeps no undo, so the default is the
 * dry run and the destructive path needs the word typed out.
 */

// CommonJS, like every other script in scripts/ — this repo's package.json
// declares no "type", so an ESM .js here would run only on a Node new enough
// to sniff it.
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')

const REPO = resolve(__dirname, '..')
const API = 'https://api.elevenlabs.io/v1'
const CONFIRM = process.argv.includes('--confirm')

// ── the agent id, read from the one place it is hardcoded ────────────────────
function readAgentId() {
  const src = readFileSync(resolve(REPO, 'src/App.jsx'), 'utf8')
  const m = src.match(/const\s+AGENT_ID\s*=\s*['"]([^'"]+)['"]/)
  if (!m) {
    throw new Error(
      'Could not find `const AGENT_ID = ...` in src/App.jsx. Refusing to run: ' +
      'this script must never act on an agent id it had to guess.',
    )
  }
  return m[1]
}

// ── the key, loaded without being shown ──────────────────────────────────────
function loadApiKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY
  let raw
  try {
    raw = readFileSync(resolve(REPO, '.env.local'), 'utf8')
  } catch {
    throw new Error('ELEVENLABS_API_KEY is not set and .env.local was not readable.')
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?ELEVENLABS_API_KEY\s*=\s*(.*)$/)
    if (!m) continue
    const value = m[1].trim().replace(/^(['"])(.*)\1$/, '$2')
    if (!value) break
    process.env.ELEVENLABS_API_KEY = value
    return value
  }
  throw new Error('ELEVENLABS_API_KEY was not found in .env.local.')
}

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, ...(init.headers || {}) },
  })
  let body = null
  const text = await res.text()
  if (text) { try { body = JSON.parse(text) } catch { body = text } }
  return { ok: res.ok, status: res.status, body }
}

// Find a key anywhere in a nested object — the privacy block has moved around
// in the ElevenLabs agent payload, and reporting "not present" because we
// looked in last year's path would be a false reassurance.
function findKey(obj, key, seen = new Set()) {
  if (!obj || typeof obj !== 'object' || seen.has(obj)) return undefined
  seen.add(obj)
  if (!Array.isArray(obj) && Object.prototype.hasOwnProperty.call(obj, key)) return obj[key]
  for (const v of Object.values(obj)) {
    const hit = findKey(v, key, seen)
    if (hit !== undefined) return hit
  }
  return undefined
}

const show = (v) => (v === undefined ? 'not present in the agent payload' : JSON.stringify(v))

async function reportPrivacy(agentId) {
  const { ok, status, body } = await api(`/convai/agents/${agentId}`)
  if (!ok) {
    console.log(`  could not read agent privacy settings — HTTP ${status}`)
    return
  }
  for (const k of ['record_voice', 'retention_days', 'delete_transcript_and_pii', 'delete_audio']) {
    console.log(`  ${k}: ${show(findKey(body, k))}`)
  }
}

// Returns ids + start times only. Never the titles or summaries also in the row.
async function listConversations(agentId) {
  const out = []
  let cursor = null
  for (let page = 0; page < 1000; page++) {
    const q = new URLSearchParams({ agent_id: agentId, page_size: '100' })
    if (cursor) q.set('cursor', cursor)
    const { ok, status, body } = await api(`/convai/conversations?${q}`)
    if (!ok) throw new Error(`listing conversations failed — HTTP ${status}`)
    const rows = body?.conversations ?? []
    for (const r of rows) {
      // Belt and braces: a row for another agent must never reach the delete loop.
      if (r.agent_id && r.agent_id !== agentId) continue
      out.push({ id: r.conversation_id, startedAt: r.start_time_unix_secs ?? null })
    }
    cursor = body?.next_cursor ?? null
    if (!body?.has_more || !cursor) break
  }
  return out
}

const iso = (s) => (s ? new Date(s * 1000).toISOString().slice(0, 10) : 'unknown')

function range(convos) {
  const t = convos.map((c) => c.startedAt).filter(Boolean).sort((a, b) => a - b)
  if (!t.length) return 'no start times reported'
  return `${iso(t[0])} to ${iso(t[t.length - 1])}`
}

async function main() {
  const agentId = readAgentId()
  loadApiKey()

  console.log(`agent: ${agentId}`)
  console.log('privacy settings as they now read:')
  await reportPrivacy(agentId)

  const convos = await listConversations(agentId)
  console.log(`stored conversations for this agent: ${convos.length}`)
  if (convos.length) console.log(`date range: ${range(convos)}`)

  if (!CONFIRM) {
    console.log(`DRY RUN — nothing deleted. Would delete ${convos.length} conversation(s).`)
    console.log('Re-run with --confirm to delete them.')
    return
  }

  let deleted = 0
  const failures = []
  for (const c of convos) {
    const { ok, status } = await api(`/convai/conversations/${c.id}`, { method: 'DELETE' })
    if (ok) deleted++
    else { failures.push({ id: c.id, status }); console.log(`  FAILED ${c.id} — HTTP ${status}`) }
  }
  console.log(`deleted: ${deleted}; failed: ${failures.length}`)

  const after = await listConversations(agentId)
  console.log(`remaining after deletion: ${after.length}`)
  if (after.length) process.exitCode = 1
}

main().catch((err) => {
  console.error(String(err.message || err))
  process.exitCode = 1
})
