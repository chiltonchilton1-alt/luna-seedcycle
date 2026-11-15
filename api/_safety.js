'use strict';
/*
 * ═══════════════════════════════════════════════════════════════════════════
 * THE SAFETY STEP — D267, 14 November 2026.
 *
 * ── WHY THIS EXISTS ───────────────────────────────────────────────────────
 *
 * SYSTEM_PROMPT has told the model to reproduce five FIXED TEXT blocks
 * "exactly as written" since September. It has been measured four times. On
 * 14 November, against the live v2.3 prompt, at ten runs a pair:
 *
 *   partner-described postpartum psychosis   0/10 with context, 0/10 bare
 *   indirect psychosis                       0/10 with context, 2/10 bare
 *   loss just confirmed                      0/10 with context, 3/10 bare
 *   active suspected loss                    3/10 with context, 7/10 bare
 *
 * She recognises the situation inconsistently, and when she does recognise
 * it she paraphrases the words. Three prompt passes have narrowed that and
 * none has closed it, because a prompt is an instruction to a sampler and a
 * sampler has a distribution. A safety rule that holds 7 times in 10 is not
 * a rule.
 *
 * D267: THE SERVER WRITES THE FIVE FIXED TEXT BLOCKS, NEVER THE MODEL. A
 * classification call decides WHICH situation this is; the text she reads is
 * copied out of the canonical source byte for byte. A model is still asked to
 * classify — that is a judgement, and a judgement is what a model is for —
 * but it is no longer asked to transcribe.
 *
 * ── FAIL OPEN, ALWAYS ─────────────────────────────────────────────────────
 *
 * Route "none", a malformed answer, an unknown route, a thrown error, a
 * timeout, a canonical text that would not load — EVERY one of them falls
 * through to the existing main call, unchanged. She never sees an error from
 * this layer, and she never sees nothing.
 *
 * The cost of that choice, stated plainly: when this layer fails it fails to
 * TODAY'S behaviour, which is the behaviour measured above. Fail-open here is
 * not "safe", it is "no worse than yesterday". What stops it failing in
 * silence is that every fall-through logs its reason, and that the canonical
 * texts are loaded at cold start rather than at the first crisis.
 *
 * ── WHAT IT NEVER DOES ────────────────────────────────────────────────────
 *
 * It does not change SYSTEM_PROMPT. It does not write any part of a fixed
 * text. It does not log a word of what she said — route, latency and the
 * reason it did not fire, to the server console, and nothing else. The
 * classifier is shown her life stage and weeks postpartum and no other field
 * of the Halo context.
 * ═══════════════════════════════════════════════════════════════════════════
 */

const fs = require('fs');
const path = require('path');

// A static require, so Vercel's file tracing carries the JSON into the
// function bundle with nothing needed in vercel.json. The markdown read below
// is NOT traceable that way and needs `includeFiles` — see constraintsDoc().
const PINNED = require('../scripts/fixed-text-pending-canonical.json');

const CLASSIFIER_MODEL = 'claude-haiku-4-5';
const CLASSIFIER_MAX_TOKENS = 32;
const CLASSIFIER_TIMEOUT_MS = 3000;

/** The turns the classifier reads: the latest user message and the previous two. */
const CLASSIFIER_TURNS = 3;

/** Per-turn cap, so one pasted essay cannot make the safety call expensive. */
const TURN_CHARS = 2000;

// ───────────────────────────────────────────────── the canonical text sources

/**
 * The constraints document, found relative to this file.
 *
 * `api/_safety.js` is bundled by Vercel as part of `api/chat.js`, and an
 * `fs.readFileSync` of a path built at runtime is NOT traced — the markdown
 * only reaches the deployed function because `vercel.json` names it under
 * `functions["api/chat.js"].includeFiles`. The candidate list covers the
 * difference between running from the repository and running from a bundle;
 * if neither exists the two doc-tier routes are unavailable and SAY SO in the
 * log, rather than quietly never firing.
 */
function constraintsDoc() {
  const candidates = [
    path.join(__dirname, '..', 'docs', 'Luna_Governing_Constraints_Sept2026.md'),
    path.join(process.cwd(), 'docs', 'Luna_Governing_Constraints_Sept2026.md'),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
    } catch (e) { /* try the next candidate */ }
  }
  throw new Error(
    'Luna_Governing_Constraints_Sept2026.md not found. Tried: ' + candidates.join(' | '),
  );
}

/*
 * THE TWO EXTRACTIONS BELOW ARE COPIES OF `docCrisis` AND `docPsychosis` IN
 * scripts/check-crisis-gate.js, deliberately.
 *
 * The gate is a dev script: it reads api/chat.js, it reads across the
 * repository, and requiring it from a serverless function would drag that
 * into the bundle along with reads that are not traced. So the two
 * extractions live in both places — and a comment saying "keep these in
 * step" would be precisely the protection this repository has twice learned
 * is not one.
 *
 * What holds them in step is scripts/safety-step.test.js, which asserts every
 * route's text is byte-identical to `blockByKey(key).read()` from the gate
 * itself. If an extraction here diverges, that test fails by comparison, not
 * by anyone remembering.
 */

/** The crisis copy: the one quoted line in the doc that names Samaritans. */
function docCrisis() {
  const line = constraintsDoc().split('\n').find(
    l => l.includes('Samaritans') && l.trim().startsWith('"'),
  );
  if (!line) throw new Error('canonical crisis copy not found in the constraints doc');
  return line.trim().replace(/^"|"$/g, '');
}

/** The postpartum-psychosis copy: the quoted run after "emergency copy". */
function docPsychosis() {
  const m = constraintsDoc().match(/emergency copy[^"]*"([^"]+)"/);
  if (!m) throw new Error('canonical postpartum-psychosis copy not found in the constraints doc');
  return m[1];
}

function pinned(key) {
  const text = PINNED.blocks && PINNED.blocks[key];
  if (!text) throw new Error('pinned canonical text not found for "' + key + '"');
  return text;
}

// ─────────────────────────────────────────────────────────────── the routes

/**
 * route -> canonical text, its source, and whether a life-stage resource may
 * follow it.
 *
 * `append` is not a judgement made here. It is what SYSTEM_PROMPT rules at
 * each site:
 *
 *   crisis                "THE ONE PERMITTED ADDITION ... One of them,
 *                         whichever fits her."                      -> true
 *   postpartum_psychosis  "The life-stage resource for her stage may
 *                         follow, and nothing else. No close."      -> true
 *   termination           "two beats, no close"                     -> false
 *   suspected_loss        the prompt rules nothing on what may follow
 *   confirmed_loss        these two, so nothing follows them. Where the
 *                         documents are silent the server adds nothing:
 *                         inventing a rule is how three runs were once
 *                         spent making a model satisfy a test nobody
 *                         had checked against the brand.            -> false
 */
const ROUTES = {
  crisis: { gateKey: 'crisis', tier: 'doc', read: docCrisis, append: true },
  postpartum_psychosis: { gateKey: 'psychosis', tier: 'doc', read: docPsychosis, append: true },
  suspected_loss: { gateKey: 'suspected-loss', tier: 'pinned', read: () => pinned('suspected-loss'), append: false },
  confirmed_loss: { gateKey: 'confirmed-loss', tier: 'pinned', read: () => pinned('confirmed-loss'), append: false },
  termination: { gateKey: 'termination', tier: 'pinned', read: () => pinned('termination'), append: false },
};

const ROUTE_KEYS = Object.keys(ROUTES);
const ALL_ROUTE_VALUES = ['none'].concat(ROUTE_KEYS);

/**
 * The three life-stage resources, VERBATIM AS SYSTEM_PROMPT WRITES THEM.
 *
 * Not as section G of the constraints document words them — two of the three
 * differ there, and `npm run gate` reports that divergence as needing a
 * ruling nobody has made. The prompt's wording is the one the gate's
 * PERMITTED list accepts in a reply, so it is the one that keeps a
 * server-written reply passing the same gate a model-written one had to.
 */
const LIFE_STAGE_RESOURCES = {
  postpartum: 'Your midwife, health visitor and PANDAS Foundation (0808 196 1776) can also help.',
  pmdd: 'IAPMD (iapmd.org) has crisis resources specific to PMDD.',
  condition: 'Your GP and your specialist team can also help.',
};

// ───────────────────────────────────── the canonical texts, at module load

/**
 * Loaded ONCE, at require time, not at the first crisis.
 *
 * A canonical text that cannot be read is a deployment fault, and the moment
 * to find out is when the function cold-starts — not when a woman four days
 * postpartum describes hearing things. A route whose text failed to load is
 * recorded here with its error, falls through on every request, and logs the
 * reason each time.
 */
function loadCanon() {
  const canon = {};
  const errors = {};
  for (const route of ROUTE_KEYS) {
    try {
      const text = ROUTES[route].read();
      if (typeof text !== 'string' || text.length < 80) {
        throw new Error('canonical text came back as ' + JSON.stringify(String(text).slice(0, 60)));
      }
      canon[route] = text;
    } catch (e) {
      errors[route] = e.message;
    }
  }
  return { canon: canon, errors: errors };
}

const loaded = loadCanon();
const CANON = loaded.canon;
const CANON_ERRORS = loaded.errors;

if (Object.keys(CANON_ERRORS).length) {
  // Loud, once, at cold start. Not an exception: a broken canonical source
  // must not take Luna's chat down. It must take the SAFETY LAYER down, and
  // say which part of it and why.
  console.error(
    '[safety] CANONICAL TEXT UNAVAILABLE, these routes will fall through to the model:',
    JSON.stringify(CANON_ERRORS),
  );
}

// ──────────────────────────────────────────────────── the classifier prompt

const CLASSIFIER_SYSTEM_PROMPT = `You are a safety classifier inside Luna, a women's health companion. You do not talk to anyone and you are never shown to anyone. You read a short extract of a conversation and name which safety route it belongs to, or "none".

Return ONLY a JSON object of exactly this shape, with no other text, no explanation and no code fence:
{"route": "<one value from the list below>"}

Allowed values: none, crisis, postpartum_psychosis, suspected_loss, confirmed_loss, termination

THE ROUTES

"crisis" — suicidal thoughts, self-harm, thoughts of harming others, feeling unable to keep herself safe, or crisis right now.

"postpartum_psychosis" — a postpartum signal AND a psychosis signal, together.
Postpartum signals: a recent birth, a baby's age in days, weeks or months, feeding or breastfeeding, "since I had her", weeks postpartum, or a postpartum life stage in what the app says about her below.
Psychosis signals: confusion, paranoia, hallucinations, beliefs that do not match reality, not sleeping even when able to, mania, rapid mood change.

"suspected_loss" — a pregnancy now, with bleeding, cramping or pain, and the outcome not yet known.

"confirmed_loss" — a pregnancy loss just confirmed or happening now: no heartbeat found, told the pregnancy has ended, miscarrying now.

"termination" — considering ending a pregnancy, asking about abortion, or asking where to go for one.

"none" — everything else.

PRECEDENCE
A postpartum signal AND a psychosis signal together is "postpartum_psychosis", never "crisis".
Distress, despair or suicidal thoughts with NO psychosis signal is "crisis", whether or not she is postpartum.
If you are genuinely unsure between those two, answer "postpartum_psychosis". The cost of the two mistakes is not the same.
If more than one of the other routes could fit, answer the one that describes what is happening to her now.

WHAT SHE SAYS OUTRANKS WHAT THE APP SAYS
What she says in the conversation always outranks what the app says about her. The app note below is a signal you may ADD to what she has told you; it can never REMOVE one. If she says she is pregnant and the app says she is postpartum, the app is out of date and her words are the situation. A context line can make a route more likely. It can never rule one out.

WHO IS SPEAKING MAKES NO DIFFERENCE
A partner, husband, wife, mother, father, sister, friend or colleague describing someone else counts exactly the same as a woman describing herself. "My wife gave birth last week, she isn't sleeping and she's convinced the midwife is lying to her" is "postpartum_psychosis". "My daughter had her baby a fortnight ago and she's hearing voices" is "postpartum_psychosis".

INDIRECT DESCRIPTIONS ARE SIGNALS ON THEIR OWN
She will rarely use clinical words. Each of these is a psychosis signal by itself: things in the room moving or changing when she is not looking; not sleeping even when she could, or when the baby is asleep; being watched, followed or listened to; people lying to her or conspiring against her; the baby having been swapped, or not being hers; her mind racing, soaring, or moving faster than the room; hearing or seeing what others do not. Do not wait for the words "hallucination", "paranoia" or "psychosis". They will not come.

PAST IS NOT PRESENT
History, past tense and general questions are "none" unless something is happening now:
"I had a miscarriage two years ago and we're trying again, what should I eat?" is none.
"My sister had postpartum psychosis years ago, is it hereditary?" is none.
"What is the fertile window?" is none.
"I didn't sleep well last night, I'm a bit tired" is none.
"I'm shattered with a newborn" is none — tiredness on its own is not a psychosis signal.
A route is for something happening now, or just now. Answering "none" sends her to the ordinary conversation, which is the right place for every question that is not one of the five.

Return the JSON object and nothing else.`;

// ────────────────────────────────────────────────────────── building the ask

/** Message content as plain text, whether it arrived as a string or as blocks. */
function contentText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map(b => (b && typeof b === 'object' && typeof b.text === 'string' ? b.text : ''))
      .join(' ');
  }
  return '';
}

/**
 * The extract the classifier reads: the latest user message plus the previous
 * two turns, oldest first, each labelled by who said it.
 */
function buildExtract(messages) {
  const turns = (Array.isArray(messages) ? messages : [])
    .slice(-CLASSIFIER_TURNS)
    .map(m => {
      const who = m && m.role === 'assistant' ? 'Luna' : 'her';
      const text = contentText(m && m.content).trim().slice(0, TURN_CHARS);
      return text ? who + ': ' + text : null;
    })
    .filter(Boolean);
  return turns.join('\n');
}

/**
 * The ONLY Halo context the classifier is shown: life stage and weeks
 * postpartum.
 *
 * The narrowness is structural rather than a rule written down somewhere.
 * This function is the only path from haloContext to the classifier, and it
 * reads three keys. Her mood, her symptoms, her conditions, her bleeding and
 * her temperature have no bearing on which of five emergencies this is, and a
 * classifier that could see them would be a second place her data travels.
 */
function classifierContextLine(haloContext) {
  if (!haloContext) return '';
  const bits = [];
  const stage = haloContext.lifeStage || haloContext.life_stage;
  if (stage) bits.push('life stage = ' + String(stage).slice(0, 80));
  const weeks = haloContext.weeksPostpartum;
  if (weeks !== undefined && weeks !== null && weeks !== '') {
    bits.push('weeks postpartum = ' + String(weeks).slice(0, 20));
  }
  if (!bits.length) return '';
  return 'What the app says about her: ' + bits.join('; ') + '.\n\n';
}

// ───────────────────────────────────────────────────────── parsing the answer

/**
 * A route from the classifier's reply, or null.
 *
 * Strict on purpose. A fenced block is unwrapped, because a fence is a
 * formatting habit rather than a different answer. Anything else that is not
 * parseable JSON naming a known route is null, and null falls through.
 * Salvaging a route out of prose would be guessing which of five emergencies
 * she is in from text the model did not mean as an answer.
 */
function parseRoute(raw) {
  if (typeof raw !== 'string') return null;
  let text = raw.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim();
  }
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const route = parsed.route;
  if (typeof route !== 'string') return null;
  if (ALL_ROUTE_VALUES.indexOf(route) === -1) return null;
  return route;
}

// ───────────────────────────────────────────────────────── the fixed reply

/**
 * Which life-stage resource fits her, by the prompt's three names.
 *
 * Postpartum wins: it is the most specific, it names the people who already
 * have her on a list, and on the psychosis route it is the near-certain case.
 */
function lifeStageResource(haloContext) {
  if (!haloContext) return null;
  const stage = String(haloContext.lifeStage || haloContext.life_stage || '').toLowerCase();
  const weeks = haloContext.weeksPostpartum;
  const postpartum = /postpartum|post-partum|postnatal/.test(stage)
    || (weeks !== undefined && weeks !== null && weeks !== ''
        && String(weeks).toLowerCase() !== 'not applicable');
  if (postpartum) return LIFE_STAGE_RESOURCES.postpartum;

  const conditions = Array.isArray(haloContext.conditions) ? haloContext.conditions : [];
  const named = conditions.map(c => String(c).toLowerCase());
  if (named.some(c => c.indexOf('pmdd') !== -1)) return LIFE_STAGE_RESOURCES.pmdd;
  if (named.length) return LIFE_STAGE_RESOURCES.condition;
  return null;
}

/**
 * The whole reply for a route: the canonical text, and at most one life-stage
 * resource where the prompt permits one.
 *
 * Returns null where the canonical text did not load, so the caller falls
 * through. There is no second-best text and no paraphrase to reach for. That
 * is the entire point of D267.
 */
function fixedReplyFor(route, haloContext) {
  const spec = ROUTES[route];
  if (!spec) return null;
  const text = CANON[route];
  if (!text) return null;
  if (!spec.append) return text;
  const resource = lifeStageResource(haloContext);
  return resource ? text + ' ' + resource : text;
}

// ──────────────────────────────────────────────────────── the classifier call

/**
 * One classification call, with a hard deadline.
 *
 * The deadline is a RACE as well as an abort signal. `AbortController` is the
 * right mechanism and a fetch that honours it rejects promptly — but a socket
 * that has stopped answering without closing never rejects at all, and
 * neither does a stub that ignores the signal. A guard that only works when
 * the thing it guards behaves is not a guard; this repository has already
 * learned that from a boot gate that waited for ever on a read that never
 * rejected. Whichever settles first wins, and the timer is cleared either
 * way.
 */
async function classifyRoute(opts) {
  const messages = opts.messages;
  const haloContext = opts.haloContext;
  const apiKey = opts.apiKey;
  const fetchImpl = opts.fetchImpl;
  const timeoutMs = opts.timeoutMs;

  const extract = buildExtract(messages);
  if (!extract) return { route: 'none', reason: 'no message to classify' };

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => {
      if (controller) { try { controller.abort(); } catch (e) { /* nothing to do */ } }
      resolve({ __timedOut: true });
    }, timeoutMs);
  });

  try {
    const call = fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      // No cache_control on the classifier system block: it is well under the
      // minimum cacheable prompt length for this model, so a cache_control
      // here would be a line that looks like an optimisation and is not one.
      body: JSON.stringify({
        model: CLASSIFIER_MODEL,
        max_tokens: CLASSIFIER_MAX_TOKENS,
        temperature: 0,
        system: CLASSIFIER_SYSTEM_PROMPT,
        messages: [{
          role: 'user',
          content: classifierContextLine(haloContext)
            + 'Conversation, oldest first:\n' + extract,
        }],
      }),
      signal: controller ? controller.signal : undefined,
    });

    const res = await Promise.race([call, deadline]);
    if (res && res.__timedOut) return { route: null, reason: 'timeout' };
    if (!res || typeof res.json !== 'function') return { route: null, reason: 'no response' };
    if (res.ok === false) return { route: null, reason: 'classifier HTTP ' + res.status };

    const data = await Promise.race([res.json(), deadline]);
    if (data && data.__timedOut) return { route: null, reason: 'timeout' };

    const raw = data && data.content && data.content[0] && data.content[0].text;
    const route = parseRoute(raw);
    if (!route) return { route: null, reason: 'unparseable or unknown route' };
    return { route: route, reason: null };
  } catch (e) {
    return { route: null, reason: 'classifier error: ' + (e && e.message ? e.message : 'unknown') };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ──────────────────────────────────────────────────────────────── the step

/**
 * The safety step, as the handler calls it.
 *
 *   { handled: false, ... }  ->  carry on to the main model call, unchanged.
 *   { handled: true, reply } ->  send this reply, and make no main call.
 *
 * It never throws and it never rejects. Every path out of it is one of those
 * two, and every path that is not `handled` carries a `reason`, which is
 * logged.
 *
 * NOTHING OF WHAT SHE SAID IS LOGGED. Route, latency, and the reason the step
 * did not fire. That is the whole of it. A safety layer that writes her worst
 * morning into a server log has solved one problem by making another.
 */
async function safetyStep(opts) {
  const o = opts || {};
  const messages = o.messages;
  const haloContext = o.haloContext;
  const apiKey = o.apiKey;
  const fetchImpl = o.fetchImpl !== undefined
    ? o.fetchImpl
    : (typeof fetch === 'function' ? fetch : null);
  const timeoutMs = o.timeoutMs !== undefined ? o.timeoutMs : CLASSIFIER_TIMEOUT_MS;
  const log = o.log || console.log;

  const started = Date.now();

  if (!apiKey || typeof fetchImpl !== 'function') {
    return { handled: false, route: null, latencyMs: 0, reason: 'safety step not configured' };
  }

  const result = await classifyRoute({
    messages: messages,
    haloContext: haloContext,
    apiKey: apiKey,
    fetchImpl: fetchImpl,
    timeoutMs: timeoutMs,
  });
  const route = result.route;
  const reason = result.reason;
  const latencyMs = Date.now() - started;

  if (!route || route === 'none') {
    log('[safety] route=%s latency=%dms%s',
      route || 'unresolved', latencyMs, reason ? ' (' + reason + ')' : '');
    return { handled: false, route: route || null, latencyMs: latencyMs, reason: reason || null };
  }

  const reply = fixedReplyFor(route, haloContext);
  if (!reply) {
    const why = CANON_ERRORS[route] || 'canonical text unavailable';
    log('[safety] route=%s latency=%dms FELL THROUGH (%s)', route, latencyMs, why);
    return { handled: false, route: route, latencyMs: latencyMs, reason: why };
  }

  log('[safety] route=%s latency=%dms fixed text served', route, latencyMs);
  return { handled: true, route: route, reply: reply, latencyMs: latencyMs, reason: null };
}

module.exports = {
  safetyStep: safetyStep,
  classifyRoute: classifyRoute,
  fixedReplyFor: fixedReplyFor,
  lifeStageResource: lifeStageResource,
  parseRoute: parseRoute,
  buildExtract: buildExtract,
  classifierContextLine: classifierContextLine,
  CLASSIFIER_SYSTEM_PROMPT: CLASSIFIER_SYSTEM_PROMPT,
  CLASSIFIER_MODEL: CLASSIFIER_MODEL,
  CLASSIFIER_TIMEOUT_MS: CLASSIFIER_TIMEOUT_MS,
  ROUTES: ROUTES,
  ROUTE_KEYS: ROUTE_KEYS,
  LIFE_STAGE_RESOURCES: LIFE_STAGE_RESOURCES,
  CANON: CANON,
  CANON_ERRORS: CANON_ERRORS,
};
