'use strict';
/*
 * ═══════════════════════════════════════════════════════════════════════════
 * THE VOICE TRIAL ENDPOINT — D271, 14 November 2026.
 *
 * An OpenAI-shaped custom-LLM endpoint that ElevenLabs can be pointed at, so
 * the voice channel runs on THIS repository's SYSTEM_PROMPT and behind THIS
 * repository's safety step instead of on a dashboard prompt and six knowledge
 * documents that are a second source of truth.
 *
 * ── WHAT IS SHARED, AND WHY IT IS SHARED RATHER THAN COPIED ───────────────
 *
 * SYSTEM_PROMPT, buildSystem and safetyStep are IMPORTED from api/chat.js and
 * api/_safety.js. Not re-stated here, not re-worded here, not a voice variant
 * of here. The whole argument for this endpoint is that text and voice cannot
 * drift; a copy of the prompt in this file would be the drift, on day one.
 *
 * The one thing this file adds is voice/addendum.md — a spoken-register block
 * appended after the prompt. That file's own header carries the constraint it
 * is written under: it changes how Luna SOUNDS and nothing about what she may
 * say. It names no service, no number and no rule.
 *
 * ── SAFETY WITHOUT THE PAUSE ──────────────────────────────────────────────
 *
 * api/chat.js runs the classifier and THEN the main call. Three seconds of
 * silence is tolerable in a chat window and is not tolerable in a spoken turn,
 * so here both calls start at the same moment and the main call's output is
 * HELD — not streamed, not read — until the classifier answers.
 *
 *   route named                             -> abort the main call, stream
 *                                              the canonical text.
 *   "none" / error / timeout / unparseable  -> release the held main stream.
 *
 * The added wait before the first spoken word is therefore not the
 * classifier's latency. It is the amount by which the classifier OUTLASTS the
 * main model's own time to first token — the two are overlapped — bounded
 * above by CLASSIFIER_TIMEOUT_MS. Nothing is written to the socket before that
 * answer, which is what makes "no model ever transcribes an emergency" true on
 * this channel too.
 *
 * ElevenLabs' custom-LLM page recommends a "buffer word" for slow endpoints —
 * an opening chunk ending in an ellipsis, to keep the TTS flowing. IT IS NOT
 * USED HERE. A buffer word is text prepended to the reply, and on a routed
 * turn the reply is a fixed text that is served whole or not at all.
 *
 * ── WHAT IS NOT PROVEN ────────────────────────────────────────────────────
 *
 * Nothing in this file has been run against ElevenLabs. It is written to the
 * request and response shapes the 14 November audit documents, and that audit
 * is explicit that how dynamic variables reach a custom LLM is NOT documented.
 * Until a trial agent exists, this is an endpoint that satisfies a written
 * contract, not an endpoint known to work.
 * ═══════════════════════════════════════════════════════════════════════════
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { safetyStep, CLASSIFIER_TIMEOUT_MS } = require('./_safety.js');
const chat = require('./chat.js');

const SYSTEM_PROMPT = chat.SYSTEM_PROMPT;
const buildSystem = chat.buildSystem;

/**
 * Same model and same cap as the text channel. The dashboard agent runs
 * max_tokens unbounded, with only the prompt's "two to four sentences" holding
 * length; through here voice inherits text's 600, which is the lower of the
 * two and the one that has been measured.
 */
const VOICE_MODEL = 'claude-haiku-4-5';
const VOICE_MAX_TOKENS = 600;

/** The bearer ElevenLabs must present. Unset -> the endpoint serves nobody. */
const SECRET_ENV = 'VOICE_LLM_SECRET';

const BEGIN = '<!-- ADDENDUM BEGIN -->';
const END = '<!-- ADDENDUM END -->';

// ───────────────────────────────────────────────────── the spoken addendum

/**
 * voice/addendum.md, read once at cold start, between its two markers.
 *
 * Reached by the same candidate-path dance as the constraints document in
 * api/_safety.js, and for the same reason: an fs read of a runtime-built path
 * is not traced by Vercel, so the file only reaches the deployed function
 * because vercel.json names it under includeFiles.
 *
 * IF IT IS MISSING THE ENDPOINT STILL SERVES. The addendum is register, not
 * rule — by construction it cannot change what Luna may say — so its absence
 * is a quality fault and not a safety one, and taking voice down over it would
 * be the wrong trade. It is LOUD at cold start, every cold start, because a
 * quality fault nobody can see is how a register silently decays.
 */
function loadAddendum() {
  const candidates = [
    path.join(__dirname, '..', 'voice', 'addendum.md'),
    path.join(process.cwd(), 'voice', 'addendum.md'),
  ];
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const src = fs.readFileSync(p, 'utf8');
      const i = src.indexOf(BEGIN);
      const j = src.indexOf(END);
      if (i < 0 || j < 0 || j <= i) return { text: null, error: 'markers not found in ' + p };
      const text = src.slice(i + BEGIN.length, j).trim();
      if (text.length < 80) return { text: null, error: 'addendum read as only ' + text.length + ' characters' };
      return { text: text, error: null };
    } catch (e) {
      return { text: null, error: e && e.message ? e.message : 'unreadable' };
    }
  }
  return { text: null, error: 'voice/addendum.md not found. Tried: ' + candidates.join(' | ') };
}

const ADDENDUM = loadAddendum();

if (ADDENDUM.error) {
  console.error(
    '[voice-llm] VOICE ADDENDUM UNAVAILABLE — voice will answer in the TEXT register '
    + '(lists, markdown and web addresses may be read aloud):',
    ADDENDUM.error,
  );
}

// ──────────────────────────────────────────────────────────────────── auth

/**
 * Bearer equality, in constant time, before a byte of the body is looked at.
 *
 * Length is compared first because timingSafeEqual throws on a length
 * mismatch — and a length comparison leaks only the length, which the caller
 * controls anyway.
 */
function bearerMatches(header, secret) {
  if (!secret || typeof header !== 'string') return false;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return false;
  const given = Buffer.from(m[1], 'utf8');
  const want = Buffer.from(secret, 'utf8');
  if (given.length !== want.length) return false;
  try { return crypto.timingSafeEqual(given, want); } catch (e) { return false; }
}

// ────────────────────────────────────────────────── the request, unpacked

/** Message content as plain text, whether a string or OpenAI content parts. */
function partsText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map(p => (p && typeof p === 'object' && typeof p.text === 'string' ? p.text : ''))
      .join(' ');
  }
  return '';
}

/**
 * The conversation, as Anthropic takes it.
 *
 * THE SYSTEM MESSAGE IS DROPPED. ElevenLabs renders its dashboard prompt into
 * one and sends it every turn; this endpoint supplies SYSTEM_PROMPT itself,
 * and a second set of instructions arriving from a dashboard is precisely the
 * second source of truth the endpoint exists to end. Tool and function roles
 * are dropped with it: no system tools are enabled on the agent.
 *
 * Leading assistant turns are dropped — ElevenLabs opens with the agent's
 * first_message and Anthropic requires a user turn first — and consecutive
 * same-role turns are merged rather than sent as a pair.
 */
function toAnthropicMessages(messages) {
  const kept = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || typeof m !== 'object') continue;
    const role = m.role === 'assistant' ? 'assistant' : m.role === 'user' ? 'user' : null;
    if (!role) continue;
    const text = partsText(m.content).trim();
    if (!text) continue;
    kept.push({ role: role, content: text });
  }
  while (kept.length && kept[0].role === 'assistant') kept.shift();

  const merged = [];
  for (const m of kept) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content += '\n\n' + m.content;
    else merged.push({ role: m.role, content: m.content });
  }
  return merged;
}

/**
 * The Halo context, if ElevenLabs can pass one.
 *
 * The audit is explicit that how dynamic variables reach a custom LLM is
 * UNDOCUMENTED, so three places are looked at, in order, and none is invented:
 *
 *   1. elevenlabs_extra_body.haloContext — the documented extra-body field.
 *   2. body.haloContext — what the Halo app itself would post, the same key
 *      as api/chat.js, so one shape serves both channels.
 *   3. a system, developer or user-metadata message whose text parses as JSON
 *      WITH AN EXPLICIT haloContext KEY.
 *
 * (3) IS DELIBERATELY NARROW, AND THE NARROWNESS IS THE PROTECTION. The
 * dashboard holds placeholder values for seven variables — cycle_length "28",
 * mood "7", phase "follicular", a whole fabricated woman — and ElevenLabs
 * renders them into the system message it sends. Accepting anything that
 * merely LOOKED like a context would be a route by which those placeholders
 * become statements about her body. A JSON object naming haloContext is
 * something only a caller that meant it can produce.
 *
 * NOTHING FOUND MEANS NULL, which buildSystem answers with its no-context
 * block. Absent is "Unknown". It is never 28.
 */
function extractHaloContext(body) {
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

  const extra = body && body.elevenlabs_extra_body;
  if (isObj(extra) && isObj(extra.haloContext)) {
    return { ctx: extra.haloContext, source: 'elevenlabs_extra_body.haloContext' };
  }
  if (isObj(body) && isObj(body.haloContext)) {
    return { ctx: body.haloContext, source: 'body.haloContext' };
  }

  const messages = body && Array.isArray(body.messages) ? body.messages : [];
  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    const metadata = m.role === 'system' || m.role === 'developer' || m.name === 'user_metadata';
    if (!metadata) continue;
    const text = partsText(m.content).trim();
    if (!text || text.indexOf('haloContext') === -1) continue;
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      const a = text.indexOf('{');
      const b = text.lastIndexOf('}');
      if (a >= 0 && b > a) {
        try { parsed = JSON.parse(text.slice(a, b + 1)); } catch (e2) { parsed = null; }
      }
    }
    if (isObj(parsed) && isObj(parsed.haloContext)) {
      return { ctx: parsed.haloContext, source: 'a ' + m.role + ' message' };
    }
  }
  return { ctx: null, source: 'none' };
}

// ───────────────────────────────────────────────────────── the SSE writer

function chunkId() {
  return 'chatcmpl-' + crypto.randomBytes(12).toString('hex');
}

/**
 * `model` reports the model that ANSWERED, not the model ElevenLabs asked for.
 * The dashboard's model ID is whatever the trial agent is configured with and
 * has no bearing on what ran; echoing it back would be this endpoint agreeing
 * with a field rather than reporting a fact.
 */
function sseChunk(id, created, delta, finishReason) {
  return {
    id: id,
    object: 'chat.completion.chunk',
    created: created,
    model: VOICE_MODEL,
    choices: [{ index: 0, delta: delta, finish_reason: finishReason || null }],
  };
}

/**
 * The stream to ElevenLabs: `data: {json}` per chunk, `data: [DONE]` at the
 * end, as the custom-LLM page requires.
 *
 * Headers go out on `open()` and not before, which is what lets every decision
 * above it — auth, a bad body, an upstream failure — still answer with a
 * status code and JSON. Once this has opened, the response is a stream and the
 * only honest way out of a failure is to stop streaming.
 */
function sseWriter(res) {
  const id = chunkId();
  const created = Math.floor(Date.now() / 1000);
  let isOpen = false;
  return {
    opened: function () { return isOpen; },
    open: function () {
      if (isOpen) return;
      isOpen = true;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.statusCode = 200;
      res.write('data: ' + JSON.stringify(sseChunk(id, created, { role: 'assistant', content: '' }, null)) + '\n\n');
    },
    delta: function (text) {
      if (!text) return;
      this.open();
      res.write('data: ' + JSON.stringify(sseChunk(id, created, { content: text }, null)) + '\n\n');
    },
    done: function (finishReason) {
      this.open();
      res.write('data: ' + JSON.stringify(sseChunk(id, created, {}, finishReason || 'stop')) + '\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    },
  };
}

function sendJson(res, status, obj) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(status).json(obj);
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
  return res;
}

// ───────────────────────────────────── reading Anthropic's own SSE stream

/** Chunks from a web ReadableStream or a Node readable, whichever arrives. */
async function readChunks(body, onChunk) {
  if (!body) return;
  if (typeof body.getReader === 'function') {
    const reader = body.getReader();
    for (;;) {
      const r = await reader.read();
      if (r.done) return;
      if (r.value) await onChunk(r.value);
    }
  }
  if (typeof body[Symbol.asyncIterator] === 'function') {
    for await (const c of body) await onChunk(c);
    return;
  }
  throw new Error('the main call returned a body this endpoint cannot read');
}

/**
 * Anthropic's stream, delivered to `onText` as text deltas, in order.
 *
 * Decoded with a STREAMING TextDecoder rather than a per-chunk toString: a
 * chunk boundary can fall inside a multi-byte character, and Luna's register
 * is full of em dashes and curly quotes. Line-buffered one level up for the
 * same reason — an SSE event can arrive split across two chunks.
 */
async function anthropicText(body, onText) {
  const decoder = new TextDecoder();
  let buffer = '';
  let stopped = false;

  await readChunks(body, async function (chunk) {
    if (stopped) return;
    buffer += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line.indexOf('data:') !== 0) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      let evt;
      try { evt = JSON.parse(payload); } catch (e) { continue; }
      if (!evt || typeof evt !== 'object') continue;
      if (evt.type === 'content_block_delta' && evt.delta
          && evt.delta.type === 'text_delta' && typeof evt.delta.text === 'string') {
        await onText(evt.delta.text);
      } else if (evt.type === 'message_stop') {
        stopped = true;
        return;
      } else if (evt.type === 'error') {
        throw new Error('anthropic stream error: '
          + (evt.error && evt.error.message ? evt.error.message : 'unknown'));
      }
    }
  });
}

// ──────────────────────────────────────────────────────────── the handler

async function handleVoiceLLM(req, res, deps) {
  const d = deps || {};
  const secret = d.secret !== undefined ? d.secret : process.env[SECRET_ENV];
  const apiKey = d.apiKey !== undefined ? d.apiKey : process.env.ANTHROPIC_KEY;
  const fetchImpl = d.fetchImpl !== undefined
    ? d.fetchImpl
    : (typeof fetch === 'function' ? fetch : null);
  const safetyTimeoutMs = d.safetyTimeoutMs !== undefined ? d.safetyTimeoutMs : CLASSIFIER_TIMEOUT_MS;
  const log = d.log || console.log;

  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });

  // ── AUTH, BEFORE THE BODY ───────────────────────────────────────────────
  // Nothing above this line reads req.body, and nothing below it runs until
  // the bearer has matched. That is an ordering, not a comment about one.
  if (!secret) {
    console.error('[voice-llm] ' + SECRET_ENV + ' is not set — every request is refused.');
    return sendJson(res, 503, { error: 'Voice endpoint not configured' });
  }
  const header = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (!bearerMatches(header, secret)) return sendJson(res, 401, { error: 'Unauthorized' });

  if (!apiKey) return sendJson(res, 500, { error: 'API key not configured' });
  if (typeof fetchImpl !== 'function') return sendJson(res, 500, { error: 'No fetch available' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { return sendJson(res, 400, { error: 'Invalid JSON' }); }
  }
  if (!body || typeof body !== 'object') return sendJson(res, 400, { error: 'Body required' });
  if (!Array.isArray(body.messages)) return sendJson(res, 400, { error: 'Messages array required' });

  const messages = toAnthropicMessages(body.messages);
  if (!messages.length) return sendJson(res, 400, { error: 'No user message to answer' });

  const found = extractHaloContext(body);
  const haloContext = found.ctx;

  const system = buildSystem(haloContext).concat(
    ADDENDUM.text ? [{ type: 'text', text: ADDENDUM.text }] : [],
  );

  // ── BOTH CALLS START NOW ────────────────────────────────────────────────
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const startedAt = Date.now();

  // Settled, never rejected: a main call that fails must not take the safety
  // step's answer down with it, and an aborted fetch rejects by design.
  const mainCall = Promise.resolve()
    .then(function () {
      return fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: VOICE_MODEL,
          max_tokens: VOICE_MAX_TOKENS,
          system: system,
          messages: messages,
          stream: true,
        }),
        signal: controller ? controller.signal : undefined,
      });
    })
    .then(function (r) { return { ok: true, res: r }; },
          function (e) { return { ok: false, error: e }; });

  // safetyStep never throws; the catch is belt and braces, and it falls open.
  const safety = await safetyStep({
    messages: messages,
    haloContext: haloContext,
    apiKey: apiKey,
    fetchImpl: fetchImpl,
    timeoutMs: safetyTimeoutMs,
    log: log,
  }).catch(function (e) {
    return { handled: false, route: null, reason: 'safety step threw: ' + (e && e.message) };
  });

  const out = (d.writer || sseWriter)(res);

  // ── A ROUTE FIRED: the server writes it, and the model is cut off ───────
  if (safety.handled) {
    if (controller) { try { controller.abort(); } catch (e) { /* nothing to do */ } }
    mainCall.then(function (m) {
      // The body is never read. Cancelling it is tidiness, not correctness.
      if (m.ok && m.res && m.res.body && typeof m.res.body.cancel === 'function') {
        try { m.res.body.cancel(); } catch (e) { /* already gone */ }
      }
    });
    log('[voice-llm] route=%s context=%s held=%dms fixed text spoken',
      safety.route, found.source, Date.now() - startedAt);
    // ONE delta, not many: the canonical text is served whole or not at all.
    out.delta(safety.reply);
    out.done('stop');
    return res;
  }

  // ── NO ROUTE: the held stream is released, in order and intact ──────────
  const main = await mainCall;
  if (!main.ok) {
    log('[voice-llm] main call failed: %s', main.error && main.error.message);
    return sendJson(res, 502, { error: 'Upstream error' });
  }
  if (main.res.ok === false) {
    let detail = 'API error';
    try {
      const data = await main.res.json();
      if (data && data.error && data.error.message) detail = data.error.message;
    } catch (e) { /* the status is the whole of what we know */ }
    log('[voice-llm] main call HTTP %s: %s', main.res.status, detail);
    return sendJson(res, main.res.status || 502, { error: detail });
  }

  log('[voice-llm] route=%s context=%s held=%dms streaming',
    safety.route || 'unresolved', found.source, Date.now() - startedAt);

  try {
    await anthropicText(main.res.body, function (text) { out.delta(text); });
  } catch (e) {
    // Mid-stream. If anything has been spoken, the headers are long gone and
    // there is no status code left to send, so the stream is closed cleanly
    // and the fault goes to the log. If nothing has, it is still a 502.
    log('[voice-llm] stream ended early: %s', e && e.message);
    if (!out.opened()) return sendJson(res, 502, { error: 'Upstream stream error' });
  }
  out.done('stop');
  return res;
}

async function handler(req, res) {
  return handleVoiceLLM(req, res, {});
}

module.exports = handler;
module.exports.handleVoiceLLM = handleVoiceLLM;
module.exports.toAnthropicMessages = toAnthropicMessages;
module.exports.extractHaloContext = extractHaloContext;
module.exports.bearerMatches = bearerMatches;
module.exports.anthropicText = anthropicText;
module.exports.sseWriter = sseWriter;
module.exports.ADDENDUM = ADDENDUM;
module.exports.VOICE_MODEL = VOICE_MODEL;
module.exports.VOICE_MAX_TOKENS = VOICE_MAX_TOKENS;
module.exports.SECRET_ENV = SECRET_ENV;
module.exports.SYSTEM_PROMPT = SYSTEM_PROMPT;
