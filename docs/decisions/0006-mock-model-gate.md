---
id: 0006
title: Scripted mock model only under test, never in production
status: accepted
date: 2026-12-16
---

# Scripted mock model only under test, never in production

## Context

CI and the end-to-end tests must exercise the chat without a key and without a network, with answers that never change. But a switch that replaces the real model with a script must not be something an operator can turn on by mistake, because users would then talk to a fake assistant.

## Options

| Option | Good | Bad |
|---|---|---|
| Call a real model in end-to-end tests | Most real | A key in CI of a public repo, cost, flaky answers |
| Mock only at unit level, skip chat in end-to-end | Simple | The streaming, approval and live-update path would never run in a browser |
| Mock at unit level with `MockLanguageModelV4`, and a scripted model for Playwright behind an environment gate (chosen) | Whole path covered, deterministic | One gate to keep honest |

## Decision

- Unit and integration tests inject a model through a `getModel()` factory and build it with `MockLanguageModelV4` and the stream helpers from `ai/test`.
- For Playwright only, `AI_PROVIDER=mock` loads the scripted model in `src/server/ai/mock-model.ts`. The factory accepts it only when `NODE_ENV` is `test`, and the server refuses to start with `AI_PROVIDER=mock` when `NODE_ENV` is `production`. In any other case the value is ignored with a warning. `AI_PROVIDER` has no other value.
- Real-model tests live in `tests/live/*.live.test.ts`, run only when `AI_API_KEY` is set (`describe.skipIf`), and CI never sets it.

## Consequences

The mock script must cover the end-to-end journeys (create, multi-step, delete with approval, a model error). A unit test starts the server with each of the three environment combinations and checks the refusal. If the gate were removed, the unit test fails.
