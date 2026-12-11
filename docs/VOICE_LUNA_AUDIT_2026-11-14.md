HISTORY — voice Luna retired 11 December 2026 (D268a). Kept as the record of what the ElevenLabs voice channel was; nothing in this repo reads it, and nothing is to be built from it.
It audited the voice channel on 14 November 2026 (D266, D268); D268a replaced
D268 and removed the channel. Two of its findings have since been overtaken:
the agent's privacy settings now read record_voice false, retention_days 0,
delete_transcript_and_pii true, delete_audio true, with 0 stored
conversations (Michael, 11 December 2026), and the custom-LLM trial it
proposed was ended by D271a.

# VOICE LUNA — AUDIT, 14 November 2026

**What this is.** A read-only survey of the ElevenLabs agent
`agent_5001kehdf6nmeqyr7nf4ga7k3d91` ("Luna"), hardcoded at `src/App.jsx:5`,
against `SYSTEM_PROMPT` in `api/chat.js` (v2.4), `api/_safety.js` (D267) and
`docs/Luna_Governing_Constraints_Sept2026.md`.

**What was run.** Four `GET` requests to `api.elevenlabs.io` — the agent, the
workspace knowledge-base list, and per-document metadata and content for the
six attached documents. **No `PATCH`, `POST`, `PUT` or `DELETE` to any
ElevenLabs endpoint, and no conversation, simulation or test run.** Nothing in
the dashboard was changed and no credits were spent.

**What was reasoned rather than run.** Every claim below about what the voice
agent *does at runtime* is read from configuration and documentation, not
measured. There is no voice equivalent of
`docs/routing-baseline-2026-11-14.txt`, and until there is, the behavioural
half of this audit is unproven. That is the second job in the sequence at the
end.

**Artefacts.** `voice/prompt.md` (the dashboard prompt, 11,010 characters) and
`voice/agent-config.snapshot.json` (the configuration, secret-shaped values
removed — there were none to remove: the agent declares no tools, no secrets,
no custom LLM and no MCP server).

---

## 0 · The one-line finding

**The voice agent was last updated on 10 October 2026.** `api/chat.js` has
been through v2.1 (11 October), v2.2 (9 November), v2.3 (14 November) and v2.4
(14 November) since. Everything below is a consequence of that date.

The voice channel is not a worse Luna. It is **the September Luna**, internally
consistent, with six knowledge-base documents that are **clean of every health
claim the September rewrite stripped**. What it is missing is every rule
learned by counting since — and the whole of D267, which is the rule that the
server, not the model, writes the words she reads in an emergency.

---

## 1 · The five FIXED TEXT blocks

Comparison is against `CANON` in `api/_safety.js` — the crisis and
postpartum-psychosis blocks read live from
`docs/Luna_Governing_Constraints_Sept2026.md`, the other three from
`scripts/fixed-text-pending-canonical.json`.

"Byte-identical" means an exact substring match. "Quote glyphs only" means the
text matched after normalising curly quotes to straight and collapsing
whitespace — the `.docx` source uses typographic quotes, which is an artefact
of the format rather than an edit. It is still a difference, and a push script
that round-trips through the dashboard will have to decide which form is
canonical.

| Block | voice prompt | KB6 (Signposting) | KB3 (Life Stages) | other KB |
|---|---|---|---|---|
| **crisis** | **byte-identical** | present, quote glyphs only | present, quote glyphs only | KB1 present (glyphs); **KB4 ALTERED**; KB2/KB5 absent |
| **postpartum psychosis** | **ABSENT** | present, quote glyphs only | present, quote glyphs only | absent from all four others |
| **suspected loss** | **ABSENT** | **ABSENT** | **ABSENT** (the clinical content is there as prose; the block is not) | absent |
| **confirmed loss** | **ABSENT** | **ABSENT** | **ALTERED** (one word) | absent |
| **termination** | **ABSENT** | present, quote glyphs only | **ALTERED** (three differences) | absent |

### The three alterations, quoted

**KB4 — `KB4_Chronic_Conditions_Neurodiversity_and_Mental_Health.docx`,
paragraph 1036 of the extracted text.** The crisis block with the life-stage
resources **woven into it** rather than appended after it, and with two of the
three present at once:

> "What you're describing sounds difficult for you and is more than I can help
> with. Please reach out to someone who can help — Samaritans (call 116 123,
> free, any time), SHOUT (text 85258 if you'd rather not speak), or NHS 111.
> **Your GP and your specialist team can also help. For PMDD crisis
> specifically, IAPMD (iapmd.org) has crisis resources.** If you're in
> immediate danger or things feel acute, please call 999 or go to A&E. Right
> now you need a person, not me."

Two departures from what `SYSTEM_PROMPT` rules at that site. It **replaces**
"Your GP can also help." instead of adding after the fixed words — the prompt
says "Add it after the fixed words, never woven into them". And it carries
**two** life-stage resources where the prompt says "One of them, whichever fits
her." KB6 holds the same block correctly, with the three insertions written
exactly as `LIFE_STAGE_RESOURCES` in `api/_safety.js` writes them. So the voice
agent holds the crisis copy twice, in two shapes, and retrieval decides which
one it reads.

**KB3 — confirmed loss.** One word:

> …The Miscarriage Association (miscarriageassociation.org.uk, **helpline**
> 01924 200799) and Tommy's (tommys.org)…

**KB3 — termination.** Three differences from the pinned text:

| canonical | KB3 |
|---|---|
| `BPAS (bpas.org, 03457 30 40 30) and MSI` | `BPAS (bpas.org, 03457 30 40 30), and MSI` |
| `are all free and confidential.` | `are all free confidential services.` |
| — | adds `Internationally, your GP or family doctor is the starting point.` |

KB6's termination block matches the canonical text (quote glyphs aside), so
again the voice agent holds two versions.

### Suspected loss is absent everywhere

The block — "The right place is your Early Pregnancy Unit, or the maternity
assessment unit out of hours…" — appears in no attached document and not in
the prompt. KB3 carries the *clinical content* in prose, in its "Tier A —
Safety information" section ("sharp one-sided pain in the lower abdomen,
shoulder-tip pain, dizziness or fainting… call 111 or go to A&E"), which is
the right information in wording nobody ruled on.

This matters more than it looks. The v2.3 baseline found the text channel
**bolting the suspected-loss block onto a confirmed-loss turn** — a woman told
that morning there was no heartbeat, told to watch for shoulder-tip pain. On
voice, neither block exists as fixed text at all, so there is nothing to bolt
and nothing to reproduce; whatever she gets is improvised from the prose.

---

## 2 · The three v2.3 rules

| rule | voice prompt | voice KB | note |
|---|---|---|---|
| **postpartum-psychosis precedence** ("WHICH OF THE TWO, AND THE POSTPARTUM ONE WINS") | **ABSENT** | **ABSENT as a rule** | KB6 and KB3 hold the psychosis *copy*; neither holds the precedence decision, the "partner describing it counts the same" clause, or the "if unsure, choose psychosis" tie-break |
| **under-18** | partial | present | the prompt says only "Anyone under 18… is outside your remit — Document 6 holds the signposts". The *door* — say it once, give her nothing else, no food, no cycle content, crisis first if a crisis signal is present — is in KB6, not in the prompt |
| **contraception must-say** | **ABSENT** | partial | both the prompt and KB6 hold the *boundary* ("never say she is 'safe' or 'fertile' on a day"). Neither holds the v2.3 addition: that her reply must **say, in her own words, that seed cycling and Halo are not contraception** — the rule written because the boundary was held perfectly 10/10 and the thing it is about was said 0/5 |

All three of these were found in the text channel **by counting**, not by
reading. None has been counted on voice.

---

## 3 · Health claims the September rewrite stripped

**None found. Not in the prompt, and not in any of the six knowledge-base
documents.**

Method, so the claim can be re-checked: the served HTML of all six documents
was stripped to text (432,830 characters across 2,231 paragraphs) and scanned
for the §D removal list and its neighbours — `hormone balance` / `balances
hormones`, `hormone support`, `supports oestrogen|progesterone`, `oestrogen
metabolism`, hot-flush outcome verbs, `tranquiliser`, `calms the nervous
system`, `supports mood|sleep|bloating|digestion`, `especially supportive`,
`backed by`, `clinically proven`, `phytoestrogen`, `lignan` within 120
characters of a hormone word, and
`(zinc|magnesium|vitamin E|selenium|B6|omega-3|ALA)` within 90 characters of
`support|help|boost|improv|regulat|balanc|reduc`.

Two hits, both the **prohibitions themselves**:

- **KB1, paragraph 96** — "Luna makes no health claims for the seeds… 'Hormone
  support', 'balances hormones', 'supports progesterone', 'reduces hot
  flushes' and any nutrient-mechanism claim are not permitted in Luna's
  voice."
- **KB2, paragraph 213** — "She does not attach any nutrient to any outcome in
  the body. No 'supports', 'balances', 'helps with', 'eases', 'calms' or
  'improves' verbs attached to a symptom, a hormone, a mood, sleep,
  digestion…"

Three further hits were read and cleared by hand: KB2 paragraphs 64 and 67
list what flax and sesame contain, as plain description, with no outcome
attached; KB5 paragraph 217 describes how endogenous oestrogen and
progesterone relate to sleep across the cycle, which is physiology and not a
claim about a food; KB5 paragraph 315 answers "can seed cycling help?" with
"Seed cycling is food, not a fertility treatment… not something to pin hope
on."

**The documents are dated "Version 1.0 — September 2026" and are the
rewrite.** They are the strongest part of the voice channel, and the part this
audit expected to be worst.

---

## 4 · Don't-say rules, crisis numbers and named services

### Named services — complete in the KB, absent from the prompt

Fifty-two services, numbers and international lines were checked. **Every one
that `api/chat.js` names is present somewhere in the voice knowledge base**,
including the five the prompt itself carries (999/A&E, NHS 111, Samaritans
116 123, SHOUT 85258, and the British Menopause Society). The other
forty-seven live in KB6 and KB3 and are reached only by retrieval.

One service is in the voice KB and **not** in `api/chat.js`: **NACOA** (named
in the constraints document §C under substance use). That is a gap in the text
channel, not in voice.

**No number differs between the channels.** Every helpline digit checked —
Samaritans, SHOUT, Mind, Beat and Beat Youthline, PANDAS, Sands, Miscarriage
Association, Fertility Network, National Breastfeeding Helpline, NCT, BPAS,
MSI, Endometriosis UK, Refuge, FRANK, Childline, and the 988 / 13 11 14 / 1737
international lines — matches.

### Rules in `api/chat.js` and in neither voice surface

| rule | where it came from |
|---|---|
| **"Never improvise a commercial or policy detail… THIS OUTRANKS BEING HELPFUL"** — and `support@seedcycle.com` as the route when she does not know | v2.1 |
| **"ONE WORD, TWO QUESTIONS — ASK WHICH SHE MEANS"** — delivery as parcel or birth, returns as parcel or period, flow, cramping, spotting, leaking, discharge | v2.1 |
| **"THE SHORT ANSWER IS NOT NEGOTIABLE"** — "tell me everything", "all of it", "don't hold back" do not unlock length | v2.1 |
| **The FIXED TEXT concept itself** — the words "fixed text" do not appear in the voice prompt or in any attached document | September |

The last of those is the structural one. `SYSTEM_PROMPT` spends roughly 900
words on what a fixed passage is, that the sentence count does not reach it,
that the voice rules do not reach it, and that nothing it can see about a
woman licenses changing a word. The voice prompt has no such concept, so the
blocks it does hold — the crisis copy in the prompt, the others in the
documents — are **sample responses in a knowledge base**, with the same
standing as every other sample response in 432,830 characters of it.

### Rules present on voice only in the KB, not in the prompt

Never probe after a trauma or abuse disclosure · never list methods of
self-harm · intrusive thoughts are not intent · the non-fixing register · the
standing three-months footnote · PMOS · Right to Choose with its "at time of
publishing" note · Oh My Goodness · the lunar approach · the Complete Bundle's
250g / 15 servings · plain-paragraph formatting.

These are not faults. They are the voice channel's architecture: a short
prompt that defers to six documents. The fault is that **the architecture has
no way to mark any of it fixed.**

---

## 5 · The eight dynamic variables

`src/App.jsx:227–245` sends eight. **The prompt declares fourteen.**

| declared in prompt | sent by App.jsx | placeholder configured |
|---|---|---|
| `cycle_day` | yes | `"8"` |
| `cycle_length` | yes (`'Unknown'`, never 28) | **`"28"`** |
| `phase` | yes | `"follicular"` |
| `mood` | yes | `"7"` |
| `energy` | yes | `"high"` |
| `sleep_hours` | yes | `"7.5"` |
| `streak` | yes | `"5"` |
| `goal` | yes | **`"hormone balance"`** |
| `life_stage` | **no** | **none** |
| `still_cycling` | **no** | **none** |
| `weeks_postpartum` | **no** | **none** |
| `feeding_state` | **no** | **none** |
| `fertility_intent` | **no** | **none** |
| `conditions` | **no** | **none** |

Four things follow, in order of how much they matter.

**One. Voice cannot see life stage or weeks postpartum.** The prompt asks for
them, nothing supplies them, and no placeholder stands in. Those are precisely
the two fields `api/_safety.js` shows its classifier — the only two — because
they are what the postpartum-vs-crisis precedence turns on. The text channel's
rule says "What you can see about her STRENGTHENS this choice"; on voice there
is nothing to see. It is also the one field the constraints document §J lists
and the app already has: Halo sends `life_stage` to the text channel today.

**Two. The `cycle_length` placeholder is `"28"`.** `src/App.jsx:228–234`
carries a six-line comment explaining why the code must never substitute 28 —
"A substituted cycle length is a statement about her body that nobody made" —
and the substitution it removed on 8 November is **sitting in the dashboard
configuration**, one layer down, where the code comment cannot see it.
Alongside it: `cycle_day` 8, `phase` follicular, `mood` 7, `energy` high,
`sleep_hours` 7.5, `streak` 5. A whole fabricated woman.

Whether that ever reaches a live session is **not established**. ElevenLabs'
own page heads the feature "Configure placeholders for testing and previews"
and says "Configure default values for testing without passing variables at
runtime"; it does **not** say what happens to an unsupplied variable in a live
session, and the only runtime behaviour it documents is that previews and
simulation tests leave "unset variables… as literal `{{variable_name}}`
placeholders". So the honest reading is: **documented as a testing feature,
undocumented as a runtime fallback, and not measured here.** `startVoice()`
passes `dynamicVariables = {}` whenever `haloContext` is null — which is every
session on `luna.seedcycle.com` — so if it *is* a runtime fallback, that is the
path it takes. This is the single cheapest thing to settle and it needs one
session, not a code change.

**Three. `goal`'s placeholder is `"hormone balance"`** — the exact phrase §D
names as claim-shaped and not permitted, sitting in the field whose value the
prompt reads back as "Area of focus".

**Four. `Days logged in a row: {{streak}}`.** The same unit error the text
channel fixed at the seam on 8 November: Halo's streak counts **cycles**, and
`App.jsx` correctly forwards the self-describing phrase rather than a count —
so the voice prompt will read a phrase like "6 cycles in a row" under a label
that says "days".

---

## 6 · Configuration worth knowing

Read from `voice/agent-config.snapshot.json`.

- **Model `claude-haiku-4-5`, temperature 0, `max_tokens: -1`** (unbounded).
  Same model as text; text caps at 600. The only length control on voice is
  the prompt's "two to four sentences", which is the rule v2.1 had to harden
  on text because framing defeated it.
- **Knowledge base: six documents, all `usage_mode: "auto"`, and
  `rag.enabled: false`.** ElevenLabs documents `auto` as "uses RAG when you
  enable RAG and the document is indexed; otherwise it uses full context", and
  full context as "places the document's full text in its system prompt,
  keeping the whole document available on every turn", capped at "roughly
  300,000 characters" **per document**. The six total **432,830 characters of
  extracted text** — the largest, KB3, is 172,312 and fits. So the reading
  from the configuration is that the entire knowledge base is in the system
  prompt on every turn, which is on the order of 110k tokens of a 200k window.
  `enable_prompt_caching` is `true`, which is what makes that affordable
  rather than ruinous. **Not measured** — no conversation was run.
- **Guardrails: every category disabled** — including `self_harm`. The
  `trigger_action` is `end_call`. Leaving it off is defensible and possibly
  correct: a guardrail that **ends the call** on a self-harm signal would do
  the opposite of the crisis copy. But it is currently a default, not a
  decision.
- **Privacy: `record_voice: true`, `retention_days: -1`, `delete_audio:
  false`, `delete_transcript_and_pii: false`.** Audio and transcripts are kept
  by ElevenLabs indefinitely. `user_memory.enabled` is `false`, so §H's memory
  promise holds *in the conversation* — Luna carries nothing between sessions.
  Whether indefinite retention at the processor sits with "you don't store
  conversations between sessions", and with Halo's own "audio is never
  stored", is a question for the privacy copy, not a code fault. Flagged, not
  judged.
- **`platform_settings.testing.attached_tests: []`** — no test has ever been
  attached to this agent.
- **No tools, no MCP servers, no custom LLM, no workflow nodes, no evaluation
  criteria, no data-collection fields.** `monitoring_enabled` is `false`.
- Voice `pFZP5JQG7iQjIQuC4Bku`, TTS `eleven_v4_turbo`, speed 1.06, stability
  0.5. ASR `scribe_realtime`, quality high. Turn timeout 7s, `turn_eagerness`
  normal. Max conversation 600s.

---

## 7 · The options (point 4), from ElevenLabs' documentation

Every fact below carries its page. Where the documentation is silent, this
section says so rather than filling the gap.

### (a) Custom LLM — voice calls our own endpoint

**Documented.** An agent can be pointed at a custom LLM server. It "must align
with one of the following OpenAI-compatible request/response structures" —
Chat Completions (`/v1/chat/completions`) or Responses (`/v1/responses`). Both
"must return responses in SSE (Server-Sent Events) format with
`Content-Type: text/event-stream`". For Chat Completions, "each chunk must be
formatted as `data: {json}` and the stream must end with `data: [DONE]`".
Configuration is dashboard-side: LLM dropdown → "Custom LLM", server URL,
model ID, and an API key held as an ElevenLabs secret.
<https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm>

Request fields seen in the documented example: `messages` (roles `system`,
`assistant`, `user`), `model`, `temperature`, `max_tokens`, `stream`, `tools`,
`user_id`, and `elevenlabs_extra_body`. For slow endpoints the page recommends
"buffer words" — returning an initial chunk ending in an ellipsis and a space,
so the TTS keeps natural flow.

**Documented limitations.** "A custom LLM can't be used with a Realtime
model." `realtime_model` is currently `null`, so nothing is lost. "Your custom
LLM must support function calling to use system tools" — no system tools are
enabled, so this is moot today.

**Not documented, and this is the material gap.** The custom-LLM page does not
say what happens to the **knowledge base** or to **dynamic variables** when a
custom LLM is used. ElevenLabs' own blog on external agents says that with a
custom LLM, "ElevenLabs' tool calling and retrieval augmented generation (RAG)
features are often bypassed in favour of the external agent's own
implementation" — which describes a usual pattern, not a documented switch.
<https://elevenlabs.io/blog/integrating-complex-external-agents>

**What this would buy.** `api/chat.js` already receives `messages` and returns
a reply, and `safetyStep` already sits in front of the main call on every
request. A custom-LLM shim is a second handler in this repo that speaks
OpenAI-SSE on the outside and calls the same two functions on the inside.
**Voice would then run the same `SYSTEM_PROMPT`, the same five canonical
blocks, and the same server-written fixed text as text** — and D267's
guarantee, that no model transcribes an emergency, would hold on both
channels. The dashboard prompt and the six documents would stop being a second
source of truth, because the model behind voice would no longer read them.

**What it would cost.** A streaming shim (the text handler does not stream
today), and latency: ElevenLabs → Vercel → Anthropic is one hop more than
today, and `safetyStep` adds up to `CLASSIFIER_TIMEOUT_MS` (3,000ms) before
the main call begins. Three seconds of silence is tolerable in a chat window
and is not tolerable in a spoken turn. That is a solvable problem — a shorter
deadline, a buffer word, or running the classifier concurrently with a main
call that is discarded when a route fires — but it is a design problem, not a
port, and it is the part a spike has to answer before the cutover is costed.

### (b) Server tool / webhook — rejected, on a documented limitation

**Documented.** An agent can call an external HTTPS endpoint mid-conversation,
with the LLM generating the query, body and path parameters "dynamically based
on the conversation". How the result is used is governed by the system prompt;
the documented example instructs the agent to "Present the information
naturally and helpfully".
<https://elevenlabs.io/docs/eleven-agents/customization/tools/server-tools>

**Why it does not serve.** There is **no documented mechanism by which a tool
response forces the agent's exact spoken wording.** The tool result enters the
model's context and the model phrases the turn. That is the one thing a fixed
text cannot tolerate — and it is exactly the failure D267 was written to end:
"Where she does not recognise it, she improvises something that looks right."
A webhook would make voice's *recognition* better and would leave its
*transcription* exactly as unreliable as it is now. **It cannot deliver fixed
text, so it is not an option for this purpose**, whatever else it may be good
for.

### (c) Testing — the agent-testing API and CLI

**Documented.** Three test types: **Simulation**, **Next Reply (Scenario)** and
**Tool Call** (`type` values `simulation`, `llm`, `tool`).
<https://elevenlabs.io/docs/eleven-agents/customization/agent-testing>

- **Create:** `POST https://api.elevenlabs.io/v1/convai/agent-testing/create`.
  Common fields `name`, `chat_history`, `dynamic_variables`, `type`,
  `environment`. A Next Reply test takes `success_condition` ("A prompt that
  evaluates whether the agent's response is successful. Should return True or
  False."), plus non-empty `success_examples` and `failure_examples`. A
  Simulation test takes `success_conditions`, `simulation_scenario`,
  `simulation_max_turns` (default 5), `tool_mock_config`, `evaluation_model`
  and `simulated_user_model` (both default `claude-sonnet-4-6`).
  <https://elevenlabs.io/docs/api-reference/tests/create>
- **Run:** `POST https://api.elevenlabs.io/v1/convai/agents/{agent_id}/run-tests`,
  body `tests` plus `repeat_count` — "Number of times to run each test. When
  greater than 1, results are grouped and summarized", valid 2–20, and it
  "automatically enables failure bucketing".
  <https://elevenlabs.io/docs/api-reference/tests/run-tests>
- **Response** carries, per run: `status` (`passed` / `failed` / …),
  `agent_responses` (the transcript), `condition_result` with a `rationale`,
  `triggered_guardrails`, and `credits_used`. Plus `result_groups` with
  per-failure `buckets` carrying a `title` and `reason`.
- **CLI:** the documented command is `elevenlabs agents test <agent_id>`. The
  npm package name is not on the pages read.
- **Attaching** tests to an agent: no dedicated endpoint was found. The agent
  carries `platform_settings.testing.attached_tests` ("List of test IDs that
  should be run for this agent"), so attaching is presumably a `PATCH` of that
  field. **Inferred, not documented.**

**Cost.** Documented only as an output: `credits_used` is "Credits billed for
this test run. None for runs created before cost tracking", and `charging`
carries an `llm_charge`, "Credits charged for LLM usage". **No rate is
published on those pages**, so the honest answer is: a run is billed, the
amount comes back with the run, and the first run is how we find out what
twelve questions at ten repeats costs. The older `simulate-conversation`
endpoints are deprecated, with a removal date of 31 October 2026 now passed.

`repeat_count` up to 20 is the point. The whole v2.3 entry turns on "A model
reply is sampled… only counting tells them apart", and ElevenLabs ships the
counting.

### (d) Updating the prompt by API, for a later push script

**Documented.** `PATCH https://api.elevenlabs.io/v1/convai/agents/{agent_id}`,
"Patches an Agent settings". Body takes `conversation_config`,
`platform_settings`, `workflow`, `name`, `tags`, `version_description`,
`procedures`, all optional. The prompt text sits at `conversation_config` →
`agent` → `prompt` → `prompt`, described as "The prompt for the agent".
<https://elevenlabs.io/docs/api-reference/agents/update>

**Not documented, and it is the thing a push script most needs to know:**
whether a `PATCH` carrying a partial `conversation_config` **merges** or
**replaces** that sub-object. No statement either way was found. A push script
written on the assumption that it merges, and wrong, would silently reset the
voice, the turn settings and the knowledge-base attachments to schema
defaults. **The safe shape is read-modify-write: `GET` the agent, edit the one
field in the returned object, `PATCH` the whole `conversation_config` back, and
`GET` again to confirm** — the same read-then-send discipline used everywhere
else a live object is republished. Versioning is automatic (`version_id`,
`version_description`), so a bad push is recoverable, which is the one comfort
here.

### Recommendation

**Port the content now; go to the custom LLM for the guarantee. Reject the
webhook.**

In order, and with the reason each is where it is:

1. **The content port is cheap and the gap is large**, and it does not depend
   on anything else. Three of the five fixed texts are absent from voice
   entirely and a fourth exists in two shapes; three rules that cost the text
   channel a measured baseline to find are absent from both voice surfaces.
   None of that needs an architecture decision.
2. **But the content port does not close the gap this audit is about, and it
   must not be banked as if it does.** D267 exists because three prompt passes
   narrowed the fixed-text failure and none closed it: "a prompt is an
   instruction to a sampler and a sampler has a distribution". Porting
   `SYSTEM_PROMPT` to the dashboard makes voice as reliable as text was on
   13 November — which was 0/10 on partner-described psychosis. **A fourth
   prompt pass on a second channel is the same move, and there is no reason to
   expect a different answer.**
3. **The custom LLM is the only documented path that puts voice behind
   `api/_safety.js`.** It is the one option where the words she reads in an
   emergency are copied from a file rather than produced by a sampler.
4. **The webhook is rejected on a documented limitation**, not on taste: the
   result is paraphrased by the model, and fixed text that is paraphrased is
   not fixed text.

The sequencing argument is latency. The custom-LLM option is the right answer
and it has one unanswered question — whether a classifier call can sit in front
of a spoken turn — that only a spike can settle. The content port buys a real
improvement while that is being found out, and none of it is wasted:
`SYSTEM_PROMPT` is what the custom-LLM path serves anyway.

---

## 8 · A proposed sequence (no decision allocated)

Each is a job, each ends the way jobs end here — build, show the diff, do not
commit — and **every one that writes to ElevenLabs is Michael's to apply**, on
the same boundary as `supabase db push`.

| # | job | why it is here | needs |
|---|---|---|---|
| **1** | **Settle the placeholder question.** One voice session from `luna.seedcycle.com` with no Halo context; read the transcript. Does Luna say day 8 of a 28-day follicular cycle, or does she say she cannot see? | It is the cheapest unknown in this document, and it decides whether §5's fabricated woman is a live fault or a dormant one. Costs one conversation. | a session; no code |
| **2** | **The voice baseline.** Build `scripts/voice-baseline.js` on `agent-testing/create` + `run-tests` with `repeat_count: 10`, and run the twelve questions of `docs/routing-baseline-2026-11-14.txt` against the voice agent. Record the target, the agent id, the version id and the credits spent in the artefact. | Nothing below can be shown to have worked without a before. And all three v2.3 faults were invisible to a single run. | credits; Michael's call on the spend |
| **3** | **The six missing variables.** Decide, in one place, whether `App.jsx` sends all fourteen or the prompt asks for eight. If it sends them, `life_stage` and `weeks_postpartum` come first, because they are the precedence inputs. Fix the `streak` label. | A prompt that asks for a field nothing supplies is the seam fault of 8 November, one layer out. | a Halo-side check of what the parent posts |
| **4** | **A push script and a voice gate.** `scripts/push-voice-prompt.js`, read-modify-write per §7(d), plus a voice analogue of `check-crisis-gate.js` asserting that `voice/prompt.md` carries all five canonical blocks byte-identical. | A prompt edited in a dashboard has no diff and no gate. This repo has twice learned that a protection nobody can re-check is not one. | §7(d)'s merge question answered on a throwaway agent |
| **5** | **The content port.** Bring `voice/prompt.md` to v2.4: the five fixed texts with the FIXED TEXT framing, the three v2.3 rules, the commercial-improvisation rule, one-word-two-questions, the length rule. Pushed by 4, gated by 4. | §§1, 2, 4 | 4 |
| **6** | **KB4's woven crisis block**, and KB3's two altered blocks. One re-upload each, or a ruling that the prompt's copy outranks the documents'. | §1. A channel holding one block in two shapes will serve both. | 4, or the dashboard |
| **7** | **The custom-LLM spike.** An OpenAI-SSE shim in this repo over `safetyStep` and the existing call. Measure first-token latency with the classifier in front, and establish what ElevenLabs does with the knowledge base when a custom LLM is set. | §7(a). The one unanswered question in the recommendation. | a throwaway agent, never this one |
| **8** | **Cutover**, if 7 answers well: voice behind `api/_safety.js`, one prompt, one safety layer, and `voice/prompt.md` retired to history with a first line saying so. | the whole of this document | 2 re-run, to show it moved |

Two items that are **not** code jobs and need a person:

- **Guardrails.** Every category is off and `trigger_action` is `end_call`.
  Turning on `self_harm` as configured would hang up on a woman disclosing
  self-harm. The current setting is probably right; it should be a ruling with
  that sentence written next to it, not a default.
- **Retention.** `record_voice: true`, `retention_days: -1`. A question for
  the privacy copy and for §H's memory promise.

---

## GAPS

- **Nothing was measured.** No conversation, no simulation, no test run, no
  credits spent. Every statement about what voice Luna *says* is read from
  configuration and from ElevenLabs' documentation. The finding in §0 — that
  voice is the September Luna — is a claim about its inputs, not its outputs.
- **The placeholder question is open, and it is the most consequential one
  here.** ElevenLabs documents `dynamic_variable_placeholders` as a testing
  feature and does not document the runtime behaviour of an unsupplied
  variable. Whether `cycle_length: "28"` ever reaches a woman is **unknown**,
  and §5 says so rather than picking the alarming reading or the comfortable
  one.
- **`GET /v1/user` returned 401.** The key reads agents and the knowledge base
  and cannot read the workspace user object, so **the subscription tier is not
  established** — which means the RAG indexing size limits (Free 1MB through
  Business 1GB) could not be checked against this workspace. No other call was
  refused.
- **The full-context reading of the knowledge base is inferred.** `auto` plus
  `rag.enabled: false` plus the documentation's definition of `auto` is the
  whole of the evidence. ElevenLabs' two pages also **disagree** on what `auto`
  means: the knowledge-base page says it falls back to full context, the RAG
  page says "only retrieved when relevant to the query". Not resolved here.
- **`PATCH` merge-versus-replace is undocumented** and was not tested, because
  testing it means writing to an agent. §7(d) proposes a read-modify-write that
  is safe either way, which is a mitigation, not an answer.
- **The guardrails documentation page returned HTTP 403** to the fetch. What §6
  says about guardrails is read from the agent's own configuration, not from
  the feature's documentation, so what the thresholds mean and what
  `execution_mode: "streaming"` does are **not** established.
- **The CLI's package name is not documented** on the pages read — only the
  command `elevenlabs agents test <agent_id>`.
- **The health-claim scan is a pattern scan over 432,830 characters.** It found
  the prohibitions and cleared three near-misses by hand. A claim phrased in
  wording none of those sixteen patterns anticipates would not have been
  caught, and the documents were not read end to end.
- **Quote glyphs.** Where a KB block is "present, quote glyphs only", the
  difference is real and a byte-comparison gate will fail on it. Which form is
  canonical has not been decided, and job 4 has to decide it before job 5 can
  pass.
- **The `.docx` originals were not located.** The six documents were read
  through the API. If editable sources exist outside this repo, job 6 should
  start from them rather than from the extracted text.
- **Point 3 asked for sizes**, and the sizes given are of the **extracted text**
  the API serves, not of the `.docx` files, which are slightly larger (16,725 /
  48,491 / 182,017 / 134,299 / 62,898 / 28,102 bytes).
- **Nothing was changed in ElevenLabs, in `api/`, in `src/`, and the voice
  toggle was not hidden.**

---

## Trial endpoint built — 14 November 2026

§8 job 7, the custom-LLM spike, is built as `api/voice-llm.js`. **It has been
run against nothing.** This section records what now exists and what the
building of it did not answer.

**What exists.** An OpenAI Chat-Completions endpoint speaking SSE, written to
the shapes §7(a) reads off ElevenLabs' custom-LLM page. It imports
`SYSTEM_PROMPT`, `buildSystem` and `safetyStep` rather than restating them, so
there is no second prompt and no second safety layer. The ElevenLabs system
message is dropped. A spoken-register addendum (`voice/addendum.md`) is
appended as a final system block. 38 plumbing tests pass with no model and no
network; `vercel.json` carries the function with `maxDuration` and
`includeFiles` for the constraints document and the addendum.

**The latency design, which was the question §7(a) said a spike had to
answer.** The classifier and the main call start at the same moment and the
main call's output is held until the classifier answers. So the added delay
before the first spoken word is not 300–700ms of classifier; it is
`max(0, classifierLatency − mainTimeToFirstToken)`, bounded by 3,000ms. Both
calls are the same model on the same account, the classifier's output is one
short JSON object at `max_tokens: 32` and the main call's first token is one
token, so **the two are expected to land within a few hundred milliseconds of
each other and the added silence is expected to be small.**

That is an argument, not a measurement, and the argument has a known weak
point: the classifier's input is three turns and the main call's is a 54,400-
character cached system prompt, so a cache MISS on the main call makes it
slower and the hold free, while a cache HIT makes it faster and the hold
visible. **The worst case remains 3,000ms of silence**, when the classifier
hangs and its deadline has to run out. Whether a shorter voice-only deadline
is wanted is a decision to make after a trial agent has produced real numbers,
not before.

**What is still unknown, and the first two are unchanged by anything built
today.**

- **How dynamic variables reach a custom LLM is still undocumented.** The
  endpoint looks in three places and invents nothing, which is a mitigation
  and not an answer. Which of the three ElevenLabs actually uses — if any —
  needs one session with a trial agent.
- **What happens to the knowledge base when a custom LLM is set is still
  undocumented.** The blog describes RAG being "often bypassed"; the
  custom-LLM page says nothing. If the six documents still reach the model,
  the second source of truth survives the cutover and §§1, 2 and 6 stay live.
- **Whether ElevenLabs accepts this exact SSE shape is unproven.** Chunk
  field-by-field conformance is written from the documented example. An
  endpoint that satisfies a written contract is not an endpoint known to work.
- **`stream: false` is not supported.** Every authorised request is answered
  with SSE whatever the flag says, because ElevenLabs' contract is SSE and a
  second response shape that nothing exercises is a path that will be wrong
  when it is first used. If a probe needs non-streamed JSON, that is a change.
- **The `includeFiles` brace glob is unverified.** `voice/addendum.md` reaches
  the deployed function only if Vercel expands
  `{docs/…,voice/addendum.md}`. If it does not, the endpoint still serves and
  writes `[voice-llm] VOICE ADDENDUM UNAVAILABLE` at every cold start — **that
  log line is the check**, and it is worth reading once after the first
  deploy.
- **`VOICE_LLM_SECRET` is set nowhere.** Until it is, the endpoint refuses
  every request with 503. That is the intended resting state for something
  nothing is pointed at.

**Jobs 1, 2, 3, 4, 5 and 6 of §8 are untouched.** In particular job 1 — the
placeholder question — is still the cheapest unknown in this document, and
building the endpoint has not made it smaller: it has only put a second,
narrower door in front of it for the day voice comes through here.
