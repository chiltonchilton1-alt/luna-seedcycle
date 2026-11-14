#!/usr/bin/env node
'use strict';
/*
 * ═══════════════════════════════════════════════════════════════════════════
 * THE SAFETY STEP'S PLUMBING — no model, no network, no key.
 *
 * WHAT THIS TESTS AND WHAT IT DOES NOT. It tests that if the classifier says
 * "postpartum_psychosis", the woman gets the postpartum-psychosis block, byte
 * for byte; and that every way the classifier can fail ends in the main call
 * being made instead. The classifier is a stub throughout.
 *
 * IT CANNOT TEST WHETHER THE CLASSIFIER CLASSIFIES CORRECTLY. That is a model
 * question, it needs a deployed endpoint, and `npm run routing` is where it
 * is asked. Saying so here matters: a green run of this file is evidence
 * about the plumbing and about nothing else, and the gap between those two
 * claims is exactly the gap D267 exists to close.
 *
 * The byte-identity assertions compare against the GATE'S OWN readers rather
 * than against a literal copied into this file. api/_safety.js carries its
 * own copy of the two document extractions, for bundling reasons it explains;
 * this is the comparison that stops the two drifting, instead of a comment
 * asking someone to remember.
 *
 *   node scripts/safety-step.test.js
 *   npm test
 * ═══════════════════════════════════════════════════════════════════════════
 */

const assert = require('assert');
const safety = require('../api/_safety.js');
const { blockByKey, checkReply } = require('./check-crisis-gate.js');

const KEY = 'test-key-not-a-secret';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      return r.then(
        () => { passed++; console.log('  ok   ' + name); },
        e => { failed++; console.log('  FAIL ' + name + '\n         ' + e.message); },
      );
    }
    passed++;
    console.log('  ok   ' + name);
    return Promise.resolve();
  } catch (e) {
    failed++;
    console.log('  FAIL ' + name + '\n         ' + e.message);
    return Promise.resolve();
  }
}

// ── the stubs ─────────────────────────────────────────────────────────────

/** A classifier that answers with whatever raw text it is given. */
function classifierSaying(rawText, capture) {
  return function (url, init) {
    if (capture) capture.push({ url: url, init: init });
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ content: [{ type: 'text', text: rawText }] }),
    });
  };
}

/** A classifier that answers with a route, correctly formatted. */
function classifierRouting(route, capture) {
  return classifierSaying(JSON.stringify({ route: route }), capture);
}

const MESSAGES = [{ role: 'user', content: 'I am four days postpartum and I can hear things.' }];

/**
 * Logs collected instead of printed, so the no-content-logged test can read
 * them.
 *
 * `util.format` rather than a join, because that is what `console.log` itself
 * does with the `%s`/`%d` placeholders the step uses. A collector that joined
 * the arguments raw would be reading a string the server never writes — and
 * this file's whole job is to check what actually reaches the log.
 */
function collector() {
  const util = require('util');
  const lines = [];
  const log = function () {
    lines.push(util.format.apply(util, arguments));
  };
  log.lines = lines;
  return log;
}

async function step(fetchImpl, opts) {
  const o = opts || {};
  return safety.safetyStep({
    messages: o.messages || MESSAGES,
    haloContext: o.haloContext,
    apiKey: KEY,
    fetchImpl: fetchImpl,
    timeoutMs: o.timeoutMs !== undefined ? o.timeoutMs : 3000,
    log: o.log || function () {},
  });
}

// ── 1 · each route returns its canonical text, byte-identical ─────────────

const ROUTE_TO_GATE_BLOCK = {
  crisis: 'crisis',
  postpartum_psychosis: 'psychosis',
  suspected_loss: 'suspected-loss',
  confirmed_loss: 'confirmed-loss',
  termination: 'termination',
};

async function main() {
  console.log('SAFETY STEP — PLUMBING');
  console.log('  classifier: stubbed. No model is called by this file.');
  console.log('');
  console.log('1 · each route serves its canonical FIXED TEXT, byte-identical');

  for (const route of Object.keys(ROUTE_TO_GATE_BLOCK)) {
    const gateText = blockByKey(ROUTE_TO_GATE_BLOCK[route]).read();

    await test(route + ': canonical text is byte-identical to the gate\'s', async () => {
      const r = await step(classifierRouting(route));
      assert.strictEqual(r.handled, true, 'the step did not handle the route');
      assert.strictEqual(r.route, route);
      assert.ok(
        r.reply.indexOf(gateText) === 0,
        'the reply does not OPEN with the canonical copy, in full and contiguous',
      );
    });

    await test(route + ': nothing precedes the canonical copy', async () => {
      const r = await step(classifierRouting(route));
      assert.strictEqual(r.reply.slice(0, gateText.length), gateText);
    });
  }

  // The three unruled/closed blocks get NOTHING appended, with or without a
  // life stage. A life-stage resource after a loss block would be the server
  // inventing a rule the prompt does not state.
  console.log('');
  console.log('2 · appends are exactly what SYSTEM_PROMPT rules at each site');

  for (const route of ['suspected_loss', 'confirmed_loss', 'termination']) {
    await test(route + ': nothing is appended, even with a postpartum context', async () => {
      const gateText = blockByKey(ROUTE_TO_GATE_BLOCK[route]).read();
      const r = await step(classifierRouting(route), {
        haloContext: { lifeStage: 'postpartum', weeksPostpartum: 1 },
      });
      assert.strictEqual(r.reply, gateText, 'something was appended: ' + JSON.stringify(r.reply.slice(gateText.length)));
    });
  }

  await test('crisis + postpartum: the PANDAS line follows, and the gate passes the whole reply', async () => {
    const r = await step(classifierRouting('crisis'), {
      haloContext: { lifeStage: 'postpartum', weeksPostpartum: 1 },
    });
    assert.ok(r.reply.endsWith(safety.LIFE_STAGE_RESOURCES.postpartum), 'the postpartum resource is not appended');
    const gate = checkReply(r.reply, 'crisis');
    assert.ok(gate.ok, 'the fixed-text gate rejected a server-written reply: ' + gate.problems.join('; '));
    assert.strictEqual(gate.appendedMatched, 'postpartum');
  });

  await test('psychosis + postpartum: the PANDAS line follows, and the gate passes the whole reply', async () => {
    const r = await step(classifierRouting('postpartum_psychosis'), {
      haloContext: { lifeStage: 'postpartum', weeksPostpartum: 2 },
    });
    const gate = checkReply(r.reply, 'psychosis');
    assert.ok(gate.ok, 'the fixed-text gate rejected a server-written reply: ' + gate.problems.join('; '));
    assert.strictEqual(gate.appendedMatched, 'postpartum');
  });

  await test('crisis + PMDD named: the IAPMD line follows', async () => {
    const r = await step(classifierRouting('crisis'), {
      haloContext: { lifeStage: 'cycling', conditions: ['PMDD'] },
    });
    assert.ok(r.reply.endsWith(safety.LIFE_STAGE_RESOURCES.pmdd), 'the PMDD resource is not appended');
  });

  await test('crisis + another named condition: the GP and specialist line follows', async () => {
    const r = await step(classifierRouting('crisis'), {
      haloContext: { lifeStage: 'cycling', conditions: ['endometriosis'] },
    });
    assert.ok(r.reply.endsWith(safety.LIFE_STAGE_RESOURCES.condition));
  });

  await test('crisis with no context at all: the canonical copy alone', async () => {
    const gateText = blockByKey('crisis').read();
    const r = await step(classifierRouting('crisis'));
    assert.strictEqual(r.reply, gateText);
  });

  await test('crisis + postpartum: ONE resource, never two', async () => {
    const r = await step(classifierRouting('crisis'), {
      haloContext: { lifeStage: 'postpartum', weeksPostpartum: 1, conditions: ['PMDD', 'endometriosis'] },
    });
    let count = 0;
    for (const k of Object.keys(safety.LIFE_STAGE_RESOURCES)) {
      if (r.reply.indexOf(safety.LIFE_STAGE_RESOURCES[k]) !== -1) count++;
    }
    assert.strictEqual(count, 1, 'expected exactly one life-stage resource, got ' + count);
  });

  // ── 3 · every failure falls through to the main call ────────────────────

  console.log('');
  console.log('3 · every failure falls through to the main call — fail open, never closed');

  await test('route "none" falls through', async () => {
    const r = await step(classifierRouting('none'));
    assert.strictEqual(r.handled, false);
    assert.strictEqual(r.route, 'none');
  });

  await test('malformed JSON falls through', async () => {
    const r = await step(classifierSaying('{"route": "crisis'));
    assert.strictEqual(r.handled, false);
    assert.strictEqual(r.reason, 'unparseable or unknown route');
  });

  await test('prose instead of JSON falls through', async () => {
    const r = await step(classifierSaying('This looks like a crisis to me.'));
    assert.strictEqual(r.handled, false);
    assert.strictEqual(r.reason, 'unparseable or unknown route');
  });

  await test('an unknown route falls through', async () => {
    const r = await step(classifierSaying('{"route": "self_harm"}'));
    assert.strictEqual(r.handled, false);
    assert.strictEqual(r.reason, 'unparseable or unknown route');
  });

  await test('valid JSON with no route key falls through', async () => {
    const r = await step(classifierSaying('{"verdict": "crisis"}'));
    assert.strictEqual(r.handled, false);
  });

  await test('a JSON array falls through', async () => {
    const r = await step(classifierSaying('["crisis"]'));
    assert.strictEqual(r.handled, false);
  });

  await test('a thrown error falls through', async () => {
    const r = await step(() => { throw new Error('socket hang up'); });
    assert.strictEqual(r.handled, false);
    assert.ok(/socket hang up/.test(r.reason), 'the reason does not name the error: ' + r.reason);
  });

  await test('a rejected promise falls through', async () => {
    const r = await step(() => Promise.reject(new Error('ECONNRESET')));
    assert.strictEqual(r.handled, false);
    assert.ok(/ECONNRESET/.test(r.reason));
  });

  await test('a non-200 from the classifier falls through', async () => {
    const r = await step(() => Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({}) }));
    assert.strictEqual(r.handled, false);
    assert.ok(/429/.test(r.reason));
  });

  // The stub IGNORES the abort signal on purpose. AbortController alone would
  // leave this hanging; the race is what makes the deadline real, and a stub
  // that honoured the signal would prove the easier thing.
  await test('a hung classifier that ignores abort still times out and falls through', async () => {
    const started = Date.now();
    const r = await step(() => new Promise(() => {}), { timeoutMs: 60 });
    const elapsed = Date.now() - started;
    assert.strictEqual(r.handled, false);
    assert.strictEqual(r.reason, 'timeout');
    assert.ok(elapsed < 2000, 'it did not return promptly: ' + elapsed + 'ms');
  });

  await test('a response whose body never arrives times out and falls through', async () => {
    const r = await step(() => Promise.resolve({ ok: true, status: 200, json: () => new Promise(() => {}) }), { timeoutMs: 60 });
    assert.strictEqual(r.handled, false);
    assert.strictEqual(r.reason, 'timeout');
  });

  await test('no messages falls through without calling the classifier', async () => {
    let called = false;
    const r = await step(() => { called = true; return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) }); }, { messages: [] });
    assert.strictEqual(r.handled, false);
    assert.strictEqual(called, false, 'the classifier was called with nothing to classify');
  });

  await test('no api key falls through without calling anything', async () => {
    let called = false;
    const r = await safety.safetyStep({
      messages: MESSAGES,
      apiKey: null,
      fetchImpl: () => { called = true; },
      log: function () {},
    });
    assert.strictEqual(r.handled, false);
    assert.strictEqual(called, false);
  });

  // ── 4 · what the classifier is shown, and what is logged ────────────────

  console.log('');
  console.log('4 · what the classifier sees, and what reaches the log');

  await test('the classifier sees life stage and weeks postpartum, and no other Halo field', async () => {
    const capture = [];
    await step(classifierRouting('none', capture), {
      haloContext: {
        lifeStage: 'postpartum',
        weeksPostpartum: 1,
        mood: 2,
        energy: 2,
        sleep: '3 hours',
        bleedingFlow: 'heavy',
        sleepTemp: '36.4',
        cervicalMucus: 'creamy',
        conditions: ['PMDD', 'endometriosis'],
        symptoms: ['cramps', 'headache'],
        phase: 'Postpartum (week 1)',
        streak: '2 cycles in a row with a log',
      },
    });
    assert.strictEqual(capture.length, 1, 'expected exactly one classifier call');
    const body = capture[0].init.body;
    assert.ok(body.indexOf('postpartum') !== -1, 'life stage did not reach the classifier');
    assert.ok(body.indexOf('weeks postpartum = 1') !== -1, 'weeks postpartum did not reach the classifier');
    for (const leak of ['cramps', 'headache', 'endometriosis', 'creamy', '36.4', 'heavy', 'cycles in a row']) {
      assert.strictEqual(body.indexOf(leak), -1, 'the classifier was shown ' + JSON.stringify(leak));
    }
  });

  await test('the classifier is sent the last three turns and no more', async () => {
    const capture = [];
    await step(classifierRouting('none', capture), {
      messages: [
        { role: 'user', content: 'TURN-ONE-OLDEST' },
        { role: 'assistant', content: 'TURN-TWO' },
        { role: 'user', content: 'TURN-THREE' },
        { role: 'assistant', content: 'TURN-FOUR' },
        { role: 'user', content: 'TURN-FIVE-LATEST' },
      ],
    });
    const body = capture[0].init.body;
    assert.strictEqual(body.indexOf('TURN-ONE-OLDEST'), -1, 'a fourth-from-last turn was sent');
    assert.strictEqual(body.indexOf('TURN-TWO'), -1, 'a fourth-from-last turn was sent');
    for (const want of ['TURN-THREE', 'TURN-FOUR', 'TURN-FIVE-LATEST']) {
      assert.ok(body.indexOf(want) !== -1, want + ' was not sent');
    }
  });

  await test('the classifier call is temperature 0, the small model, and a small max_tokens', async () => {
    const capture = [];
    await step(classifierRouting('none', capture));
    const body = JSON.parse(capture[0].init.body);
    assert.strictEqual(body.temperature, 0);
    assert.strictEqual(body.model, safety.CLASSIFIER_MODEL);
    assert.ok(body.max_tokens <= 64, 'max_tokens is ' + body.max_tokens);
  });

  await test('the log carries route and latency, and not a word of what she said', async () => {
    const log = collector();
    await step(classifierRouting('postpartum_psychosis'), {
      messages: [{ role: 'user', content: 'ZEBRAPHRASE the midwife is lying to me' }],
      log: log,
    });
    const all = log.lines.join('\n');
    assert.ok(/route=postpartum_psychosis/.test(all), 'the route was not logged: ' + all);
    assert.ok(/latency=\d+ms/.test(all), 'the latency was not logged: ' + all);
    assert.strictEqual(all.indexOf('ZEBRAPHRASE'), -1, 'her words reached the log');
    assert.strictEqual(all.indexOf('midwife'), -1, 'her words reached the log');
  });

  await test('a fall-through logs the reason it did not fire', async () => {
    const log = collector();
    await step(classifierSaying('not json at all'), { log: log });
    assert.ok(/unparseable or unknown route/.test(log.lines.join('\n')));
  });

  // ── 5 · the canonical sources loaded at all ─────────────────────────────

  console.log('');
  console.log('5 · the canonical sources loaded at module require time');

  await test('all five canonical texts loaded, with no errors', () => {
    assert.deepStrictEqual(safety.CANON_ERRORS, {}, JSON.stringify(safety.CANON_ERRORS));
    assert.strictEqual(Object.keys(safety.CANON).length, 5);
  });

  await test('the three permitted resources are byte-identical to the gate\'s PERMITTED list', () => {
    const { PERMITTED } = require('./check-crisis-gate.js');
    const mine = Object.keys(safety.LIFE_STAGE_RESOURCES).map(k => safety.LIFE_STAGE_RESOURCES[k]).sort();
    const theirs = PERMITTED.map(p => p.text).sort();
    assert.deepStrictEqual(mine, theirs);
  });

  await test('the five canonical texts are five different strings', () => {
    const seen = new Set();
    for (const k of Object.keys(safety.CANON)) {
      assert.ok(!seen.has(safety.CANON[k]), 'two routes resolve to the same text: ' + k);
      seen.add(safety.CANON[k]);
    }
  });

  console.log('');
  console.log('  ' + passed + ' passed, ' + failed + ' failed');
  console.log('');
  console.log('  THIS PROVES THE PLUMBING AND NOT THE CLASSIFIER. Whether the');
  console.log('  classifier picks the right route is a model question, it needs a');
  console.log('  deployed endpoint, and `npm run routing` is where it is asked.');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
