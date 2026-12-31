# Dragoriano Workout Tracker

## Orchestration

- Use GPT-6.3 Astra (`gpt-6.3-astra`, high reasoning) as the main agent for planning, architecture, integration, and final review.
- Handle small, self-contained tasks directly. For larger tasks, proactively delegate independent implementation, investigation, and testing to worker subagents. Run independent assignments in parallel.
- Start each worker with `model="gpt-6.2-sol"` and `reasoning_effort="medium"`. Use a fresh context (`fork_turns="none"` where supported) so the worker can use its own model. Include the relevant user requirements, file paths, constraints, and acceptance checks in the assignment.
- Give each file a single editor at a time. Agree on shared types and store interfaces before splitting work. Check `git status --short` first and preserve unrelated changes.
- Workers should report changed files, checks run, and unresolved issues. The main agent reviews the combined diff, resolves integration issues, and verifies the result. If workers are unavailable, continue locally and mention the fallback.

## Project conventions

- This is an offline-first React and TypeScript app built with Vite, packaged as a PWA and a Capacitor Android app. Keep core workout logging usable without Supabase or a network connection.
- Follow existing patterns in `src/features` and `src/components`. Keep reusable workout calculations in `src/utils` with nearby `*.test.ts` tests.
- For changes to persisted data, check `src/types`, the Zustand store in `src/store`, and IndexedDB and sync logic in `src/storage` together. Preserve existing workout history, draft sessions, and backup compatibility.
- For shared UI changes, check mobile layouts in Beginner and Pro modes and both light and dark themes.

## Verification

- For code changes, run `npm run lint` (TypeScript) and `npm test`. Add focused regression coverage for changed behavior.
- For UI or workflow changes, run `npm run build` before `npm run test:e2e`. The smoke suite uses Chrome or Chromium against the built `dist/` directory.
- For Android packaging changes, run `npm run build:android` separately after web checks. It rebuilds the web assets and runs Capacitor sync.
- Report which checks passed, failed, or could not run.
