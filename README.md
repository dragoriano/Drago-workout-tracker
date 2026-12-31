# Dragoriano Workout Tracker (`v3.3.1`)

Offline-first gym workout tracker built with React 19, TypeScript, Vite 6, Tailwind CSS v4, Three.js, Framer Motion, Zustand, and IndexedDB v10 (`idb`), with optional Supabase cloud backup and installation as a PWA.

## Features

- **Smart Program Generator (`v3.3.0`)** — Choose **Workouts → Build a program**. Pick a goal, equipment, experience, 1–6 days per week and 15–90 minutes per workout. Review the exercises, estimated times, joint flags and weekday schedule before saving. The new program starts paused. Turn it on in Workouts when ready and enter your working weights when you train.

- **Lift progress (`v3.2.0`)** — Open **Home → Training coach** to review recent targets and any repeated stalls. Stats watches for flat estimated strength across three distinct workouts. Smart Coach checks for the same working weight, set count and total reps across at least four comparable workouts over ten or more days before adapting for a plateau. Lower effort at the same workload counts as progress.

- **Coach feedback (`v3.1.0`)** — On a workout summary, rate a completed weighted target **Too easy**, **Helpful** or **Too hard**. Tap again to clear it. Each exercise gets one rating per workout. Smart Coach considers the rating alongside actual results, recovery and available weights. A rating can change the next rep target. Your completed sets stay unchanged.

- **Training coach (`v3.0.0`)** — Open **Training coach** on Home to review today’s choice, effort, goals and the next two days of estimated recovery. The weekly review compares the last seven calendar dates with the previous seven. The forecast assumes rest and uses a conservative extra 6 or 12 hours when readiness after training averages at least 10 or 20 points lower across six weeks. It needs at least three check-ins in each group. These are estimates to help you plan. All calculations run offline.

- **Adaptive Program Builder** — From the coach or a program, select **Preview adaptive plan**. Check the reasons for proposed set changes, familiar exercise substitutions or a rest day in place of a repeatedly missed duplicate slot. **Save paused copy** creates a separate routine. Activate it from Programs when ready. The original and your history stay intact.

- **Training trends** — In Stats, compare 7, 28 or 84 days of lifting volume, muscle training, estimated strength and body measurements. Muscle training counts completed working sets, with half credit for secondary muscles.

- **Adaptive workout days (`v2.14.0`)** — With Smart Suggestions enabled, Home can offer another day when a planned muscle is marked fatigued and two or more working sets in the last 72 hours were high effort or below target. Choose **Compare** to see eligible days ranked by estimated recovery. Check exercises, working sets and duration, then preview any option, restore the original choice or start the workout. Finishing it advances the normal rotation from the day you completed. Your saved program and weekday pins stay intact. All calculations run locally.

- **Report a bug (`v2.13.1`)** — Tap the bug icon in Settings, an active workout or a workout summary. Hold the Settings tab or use Alt + Shift + B to capture the current screen. Review, replace or remove the attachment. Sign in with Google and confirm before sending. The text and app details appear publicly in GitHub Issues. Only the designated owner can open the screenshot. Copy text works offline.

- **Smart Coach v4 (`v2.13.0`)** — With Smart Suggestions enabled, weighted lifts use up to eight recent comparable sessions. After three sessions, the coach can explain when to increase weight, add reps or maintain. Open **Why this target?** for the evidence. Edit a pending set to override the suggestion or choose **Use coach target** to restore it. The coach compares completed working sets with their original targets offline.

- **Floating rest timer (`v2.12.1`)** — During a rest, tap **Float timer over other apps** in a browser with video picture-in-picture. The window shows the countdown and next set, and stays available between rests. Use **Close floating timer** to dismiss it.

- **Workout performance (`v2.11.0`)** — Home and active workouts start without loading the photo and video libraries. Summaries fetch reviews for the selected session. The rest timer updates independently of the workout form.

- **Local backups (`v2.10.1`)** — Settings → Export Data saves a JSON file with saved workouts, programs, goals, settings, check-ins, logs, photos and form reviews including video. Keep this file private. Active drafts stay on the device. Settings → Data Transfer → Import Backup validates the file before asking to overwrite matching records. The whole import succeeds or rolls back together. Cloud sync excludes photos and form reviews.

- **Gym equipment and weight units (`v2.10.0`)** — Set up bars, paired plate sizes, dumbbell racks and cable or machine stacks in Settings. Each gym remembers separate kg and lb setups. During a workout, use **Gear** to switch gyms and **Snap Loads** to adjust pending working sets. **Adapt All** swaps unstarted exercises that need unavailable equipment. Both actions support undo.
- **Workout history** — Changing the weight unit converts the display while preserving saved loads. Older sessions, programs and drafts without a unit use the profile preference at upgrade time, or kg if none was set. Check older entries if you previously logged in both units.

- **Account profiles and cloud sync (`v2.9.2`)** — On first sign-in, choose whether to link existing offline data to that account or keep it separate. Each profile has its own workouts, drafts, and sync status. Sync uses edit timestamps, retries concurrent updates, and retains deletion records so an older device can catch up.

- **Workout recovery and safe saving (`v2.9.1`)** — Active workouts restore saved sets before autosave starts. Finishing saves the session, program changes, and linked form reviews together on the device. If saving fails, you can retry with your sets intact.

- **In-Session Ergonomics, 1RM Calculator & Undo Safety (`v2.8.0`)**: Automatic **Resume Active Workout** banner on Home with set/elapsed progress & undoable draft discard, 1-tap **Gear Profile Adapter** mid-workout (`Full Gym`, `Dumbbells`, `Home Gym`, `Bodyweight`), integrated **1RM & Training %** (`95%–65%`) calculator tab inside Plate Calculator & Exercise Library, and 5-second **Undo** toasts for deleted sets and cardio entries.
- **Session performance (`v2.8.0`)** — An isolated one-second workout clock and memoized exercise cards prevent full-page timer re-renders.
- **Tempo Prescriptions, Form Coach Coverage & CI E2E (`v2.8.0`)**: In-card **Tempo** selector (`3-1-1-0`, `3-2-1-0`, `2-1-1-0`, `2-0-X-0`) with live Web Audio metronome beats, expanded MediaPipe pose classification for `v2.7.0` staples, `aria-pressed` & `:focus-visible` accessibility polish, and permanent `npm run test:e2e` headless Chrome checks in CI.

- **Exercise Library, Suggestions & 560-Exercise Catalog (`v2.7.0`)**: Searchable `/exercises` encyclopedia expanded with **65 new weight-training & bodyweight exercises** (Trap Bar Deadlift, Zercher/Safety Bar/Shrimp/Skater Squats, Meadows & Helms Rows, Kettlebell flows, Skin the Cat, Front/Back Lever, Copenhagen Plank, Ab Wheel Rollout, etc.), personalized **"Suggested For You"** recommendations matched to muscle recovery, equipment profile & joint safety, anatomical previews, personal e1RM badges, and 1-tap YouTube form tutorials across all exercise pickers and warm-up drills.
- **Interval / Tabata / EMOM Timer & Repeat Past Session (`v2.7.0`)**: Interactive interval conditioning timer inside **Cardio / HIIT** (`Tabata 20/10`, `HIIT 40/20`, `EMOM 60s`, `Sprint 30/30` + custom intervals) with Web Audio/haptic phase cues and 1-tap Cardio Log saving, plus 1-tap **Repeat** buttons on History cards to re-run past workouts with fresh sets and preserved supersets.
- **Joint & Soreness Guard (`v2.7.0`)**: Toggle tender joints (*Shoulder, Lower Back, Knee, Elbow, Wrist*) in Home Readiness or Settings to highlight stressful movements mid-session and offer 1-tap catalog-backed joint-safe swaps.
- **Strong / Hevy CSV Importer, Printable Monthly Report & Cloud Sync Parity (`v2.7.0`)**: Import historical logs directly from Strong, Hevy, or CSV files with duplicate protection, generate printable 30-day HTML/PDF progress reports, and sync readiness, daily fuel, and cardio stores via Supabase.

- **Weekly Schedule Planner & Smart Reminders** — Pin workouts to weekdays. A scheduled workout counts once when you log that program’s matching workout on the scheduled local date. Home keeps **Scheduled Today** available if you train something else. Turn on **Workout Reminders** to get a reminder at your chosen time.
- **Interactive Fuel, Hydration & Supplement Tracker (`v2.6.0`)**: 1-tap `+250ml / +500ml` hydration logging with daily goal progress & streaks in both UI modes, plus Protein/Calories progress bars and 1-tap **Creatine 5g** streak logging in Pro UI.
- **Hands-Free Gym Companion (`v2.6.0`)**: On-device Web Speech **Voice Set Logging** (*"80 kg for 8 reps, RPE 8"*, *"rest 90"*, *"done"*) with Beginner/Pro effort awareness, paired with a collapsible **Mini-Pill Rest Timer** overlay.
- **Cardio, Conditioning & 5-Min Guided Mobility Warm-Up (`v2.6.0`)**: Dedicated **Cardio / HIIT** session logging (`Run`, `Walk`, `Cycle`, `Row`, `HIIT`, `Stair Climber`, `Mobility`) with 7-day Analytics summaries, plus an interactive **5-Min Mobility Warm-Up** countdown modal inside active workouts.
- **Crystal Refractive Liquid Glass UI (`v2.5.2`)**: High-saturation (`220–240%`) refractive glass cards, floating capsule bottom dock with spring-animated active frosted pill (`layoutId`), SVG `<feDisplacementMap>` liquid-lens curved edge refraction on Chromium/Android WebView (with CSS GPU blur fallback on Safari), and crisp Dark & Light mode contrast.
- **Beginner UI vs. Pro UI Mode (`v2.5.0`)**: Instant interface selector in **Settings** and **Onboarding** letting lifters toggle between a clean, guided **Beginner UI** (3-column Weight/Reps/✓ logger, core streaks, recovery body map, and Form Cam/Plate Calc access) and full-power **Pro UI** (RPE/RIR, W/D/F sets, MEV/MAV/MRV landmarks, mesocycle planning, Readiness Auto-Tune, and pro telemetry) — zero data loss and independent of Training Experience.
- **Experience-Calibrated Programs, Curated Blueprints & Equipment Profiles (`v2.4.0`)**: New **Beginner | Intermediate | Pro** training-level calibration & **Gym Equipment Filter** (`Full Gym`, `Dumbbells + Bench`, `Home Gym`, `Calisthenics`) across both the AI-Guided Setup Wizard and 8 periodized **Curated Blueprints** (`PPL 6-Day`, `Upper/Lower 4-Day`, `Full Body 3-Day`, `5/3/1 Strength Wave`, `GZCLP Tiered Linear`, `Powerbuilding 5-Day`, `Dumbbell-Only Hypertrophy`, `Weighted Calisthenics & Dips`).
- **Weekly Volume Landmarks (`MEV / MAV / MRV`) (`v2.4.0`)**: Track 7-day effective hard working sets (`+1.0` primary, `+0.5` secondary) calibrated to your experience level in Analytics & Home, with 1-tap **Train Under-MEV** Quick Freestyle launches and MRV overreach alerts.
- **Form Coach Pro — Gallery Video Analyzer & Side-by-Side Compare (`v2.4.0`)**: Upload saved `.mp4`/`.webm`/`.mov` gym videos for offline on-device MediaPipe analysis, chart Form Score & ROM % trends over time, and scrub two clips side-by-side (`Clip A` vs `Clip B`) with synchronized dual-skeleton replay.

- **Real-Time Camera Form Coach & Post-Exercise Review (`v2.3.0`)**: On-device **MediaPipe Pose Landmarker** (`@mediapipe/tasks-vision`, lazy-loaded & cached offline via Workbox) analyzing **Weighted Dips, Squat, Bench/Push-Up, Deadlift/RDL, OHP, Pull-Up/Row, Curl/Extension, Lateral Raise**, plus a generic rep/tempo tracker. Features live color-coded skeleton & bar-path overlays, hands-free voice cues, compressed local video + skeleton slow-motion replay (`0.25× / 0.5× / 1×`, auto-pruned to the latest 15 local clips), tap-to-seek rep timelines, velocity-loss RPE estimation, and post-workout review strips.

- **Device Features**: Active-workout Screen Wake Lock (**Keep Screen Awake**), rest timer and workout reminder **notifications** while the app is open or in the background, vibration, and Web Audio cues where the browser supports them.
- **Daily Readiness Check-In & Auto-Regulated Coaching**: 5-second Home readiness check-in (Sleep, Energy, Freshness, Calmness → `0–100` score + 7-day average) paired with 1-tap **Auto-Tune Sets** inside active sessions to scale working loads (`+2.5%` on peak days, `-5%/-10%` & set trimming on fatigue days).
- **Body Composition, Progress Photos & Daily Fuel Targets**: U.S. Navy tape **Body Fat %**, **Lean Mass**, and normalized **FFMI** calculator, client-compressed Front/Side/Back **Progress Photo Timeline** with an interactive **Before/After slider** in IndexedDB, and Home **Daily Fuel Targets** (kcal, protein, carbs, fats) synced to body weight & active Mesocycle focus.
- **Plateau Detector, Strength ETAs & GitHub Pages PWA**: Automatic **Plateau Watch** flagging stalled lifts (`3+` flat sessions with rep-range/deload/swap fixes), linear-regression **Strength Goal & Tier ETAs**, plus automated live PWA deployment via GitHub Pages.
- **Mesocycle & Periodization Planner**: Structure any program into 4–8 week training blocks (`Accumulation → Intensification → Peak → Deload`) with automatic weekly target RPE ranges, interactive week-by-week timeline & volume recap, Home progress banner, and live active-session phase indicators.
- **Smart Equipment Swaps & Exercise Technique Hub**: Mid-workout equipment-aware exercise substitutions (`All | Dumbbell | Machine | Cable | Barbell | Bodyweight`) ranked by primary muscle + movement pattern + prior logged performance, paired with an interactive **Form & Cues** modal featuring an anatomical target preview and pinned seat/setup notes.
- **Shareable Weekly Training Digest**: Generate `4:5` or `9:16` studio-grade PNG weekly recap cards combining 7-day volume/workout deltas, PRs, streak, unlocked milestones, and an anatomical volume heatmap.
- **Three.js 3D Studio Splash Screen**: Real-time extruded 3D title with studio PBR lighting, bloom, theme-synced accents from Settings, responsive mobile/desktop framing, 5-second auto-dismiss with tap-anywhere-to-skip, and automatic fallback when WebGL is unavailable or `prefers-reduced-motion` is enabled.
- **Interactive Anatomical Muscle Recovery Map**: Interactive front/back body silhouette across Home, Analytics, and Quick-Add with a **Readiness** vs. **Weekly Volume Heatmap** toggle, tap-to-inspect muscle recovery countdown & recent exercises drawer, and one-tap **Start Recommended Freestyle**.
- **Live In-Session PR Celebrations & History Peek**: Instant mid-session Weight, Est. 1RM, and Duration PR detection with animated celebration banners, confetti bursts, sound/haptics, and a collapsible **Last-3-Sessions History Peek** inside every exercise card.
- **Pro Rest Timer & Web Audio / Haptic Engine**: Timestamp-accurate background countdown with Web Audio `3-2-1` chimes and PR fanfares, haptic feedback, optional speech countdown, `-15s / +15s / +30s` and preset adjustments, pause/resume, and a docked mini-pill mode.
- **Strength Standards, Training Balance & Milestones Trophy Case**: Big 5 bodyweight-relative classifications (`Untrained → Novice → Intermediate → Advanced → Elite`) with automatic `kg`/`lbs` unit normalization, **SBD Total**, inline bodyweight quick-logging, 30-day **Push vs Pull** and **Upper vs Lower** symmetry ratios, and 12 local-first Consistency, Volume, and Strength achievement badges in Goals.
- **Offline-first IndexedDB v10 storage**: Programs, sessions, PRs, custom exercises, goals, and body measurements persisted locally with JSON backup import/export, RFC-4180 CSV history export, gzipped QR/share-code program sharing, and optional Supabase cloud sync.
- **Supersets & Giant Sets (`A1` / `A2` / `A3`)**: Link 2+ exercises into contiguous Superset or Giant Set blocks with round progress counters, automatic advance across exercises without prematurely starting rest, and a shared round rest timer (`45s–180s`).
- **Timed, Bodyweight & Assisted Set Modes**: Track Timed Holds (`45s` targets with an in-card stopwatch + `-5s/+5s` steppers and duration PRs), Bodyweight reps (with optional `+added` weight and `+1 rep` progression), and Assisted machine/band lifts (less assistance = overload), alongside standard Weighted exercises.
- **Smart Coach v2 (Autoregulated Double Progression & Debrief)**: Equipment-aware double progression (`+5kg/+10lbs` lower compounds, `+2.5kg/+5lbs` upper compounds, rep-climbing `+1/+2kg` dumbbell/isolation), live set-by-set autoregulation nudges (`-5%`/`+5%` on high/low RPE), detraining layoff ramps (`21–42+` days away), fatigued-muscle & mesocycle guards, easy-RPE fast-tracking, transparent 1-line rationales inside active exercise banners, scheduled deloads (`60%`), volume-spike warnings (`>20%`), and a **Post-Workout Smart Coach Debrief** card projecting next-session targets.
- **Set types & effort logging**: Tag sets as Working, Warmup (`W`), Drop (`D`), or Failure (`F`) with per-set RPE (`6–10`) or RIR (`0–4`) logging; warmups automatically exclude from PRs, estimated 1RM, and progressive overload.
- **Strength tools & one-handed gym controls**: Live Epley Estimated 1RM tracking, training percentage tables, customizable barbell plate calculator, one-tap plate-rounded Warm-Up Set Ramp Generator, `±` weight/rep/duration steppers, and live per-exercise rest timer presets (`45s–180s`).
- **560-exercise database, Custom Library & Quick Freestyle**: Built-in catalog + custom exercise creator/editor synced to IndexedDB/backups, AI-guided split wizard, drag-and-drop reordering, mid-session swaps, and ad-hoc `/quick-workout` mode with one-tap "Save as Program".
- **Program Sharing & Summary Cards**: Share or import individual programs via gzipped `DRG2:` QR codes, copyable share codes, or `.json` files (with live preview and safe UUID remapping), and export PNG workout summary cards in `9:16`, `4:5`, or `1:1` ratios with studio theme presets (`Obsidian`, `Ember`, `Emerald`, `Steel`).
- **Smart auto-syncing goals & body trends**: Link goals directly to exercise e1RM, max weight, monthly workouts, 7-day volume, streaks, or body weight (gain & loss) alongside trailing 7-day moving averages and weekly body-weight rates.
- **Analytics, session comparison & history editing**: Activity heatmap, streaks, side-by-side Session Comparison diffs, chronological PR Progression Timeline, and full past-session editing with automatic volume and PR recalculation.

## Setup

**Prerequisites:** Node.js 18+

1. Install dependencies:
   ```bash
   npm install
   ```
2. Optional for Cloud Sync — copy `.env.example` to `.env` and fill in your Supabase credentials (local offline IndexedDB mode works even when omitted):
   ```env
   VITE_BASE_PATH="/"
   VITE_SUPABASE_URL="https://your-project-ref.supabase.co"
   VITE_SUPABASE_ANON_KEY="your-supabase-anon-key"
   ```
   > **Supabase Security Note:** Ensure Row-Level Security (RLS) is enabled on the `user_backups` table so authenticated users can only read and write rows where `auth.uid() = user_id`.

## Bug reporting setup

Upload the whole PWA build to the HTTPS site at `/dragotracker/`, including `.htaccess` and `bug-reports.php`. The endpoint requires PHP 8+, cURL, fileinfo, PDO SQLite and permission to create `.dragotracker-reports/queue.sqlite3` one level **above** the document root. Keep this database private and outside the upload directory. The app's Supabase project verifies Google sessions. The endpoint does not persist credentials.

- Each submission includes the title, description, screen name, version, UI mode, theme and viewport. The server accepts up to five reports per account and 100 total per rolling day. The queue caps pending reports at 100 and SQLite storage at 128 MiB.
- Screenshots are optional JPEGs up to 1 MiB. The automatic preview omits photos, videos, external resources and marked private areas. Use a manual screenshot for overlays or if the capture looks wrong. Access expires after 90 days. The queue clears expired images on subsequent activity and removes text and diagnostics once GitHub acknowledges delivery.
- The issue link opens a viewer that requires a verified owner session. To change owners, set `REPORT_OWNER_DIGEST` in the PHP file to the SHA-256 hex digest of the lowercase Supabase user UUID or confirmed Google email without a trailing newline. Rebuild and upload. Never include the plaintext email or a private token in the bundle.
- For a new deployment, generate a random 32-byte secret encoded as hex. Set the repository Actions secret `BUG_REPORT_QUEUE_KEY` to that string and `REPORT_WORKER_KEY_DIGEST` to its SHA-256 hex digest with no trailing newline. Keep the raw secret out of Git and Vite. The workflow uses the built-in GitHub token to create issues. The queue key cannot retrieve images.
- Run `php scripts/test-bug-reports.php` and `node --test scripts/publish-bug-reports.test.mjs` for isolated checks. After deployment, run **Publish app bug reports** on main and check the log for the acknowledged count. A missing endpoint or secret is reported separately.

## GitHub Actions

- **CI Verification (`.github/workflows/ci.yml`)**: Runs `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e` (mobile `390×844` Dark & Light Chrome CDP smoke suite) on pushes/PRs to `main`.
- **Publish app bug reports** polls the queue every 15 minutes on main or on manual dispatch, up to five reports per run. Scheduling can be delayed. The publisher checks recent bot issues before retrying a lost acknowledgement.
- **Live PWA Deploy** targets GitHub Pages. The production Hostinger site requires a separate upload with PHP support.

## Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Vite dev server on port `3000` |
| `npm run lint` | Check TypeScript and the React Rules of Hooks |
| `npm test` | Run unit tests via `tsx --test` |
| `npm run test:e2e` | Run mobile Chrome CDP E2E smoke test suite against built `dist/` |
| `npm run build` | Build production web PWA bundle into `dist/` |
| `npm run preview` | Preview the built `dist/` bundle locally |
