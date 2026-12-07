# TeamPulse Windows Monitoring Agent (Phase 3)

A transparent, consent-based work-monitoring agent for Windows. It fetches policy from the
TeamPulse backend and obeys it, captures only what policy allows during an authorised work
session, queues everything locally (encrypted), and syncs reliably. It is **not** covert
software: a tray icon is always visible and the employee controls a privacy pause.

> **Status:** source-complete MVP, implementing `docs/prompts/agent-api-contract.md`. It has
> **not been compiled or run on Windows yet** — that is your step (see “Build”). The spec
> rightly requires *real* screenshot capture to be verified on a Windows desktop. A few
> pieces are intentionally deferred — see **Known limitations**.

---

## What it collects (TeamPulse Lite policy)

Only during scheduled hours (default **07:00–19:00 Asia/Kathmandu, Sun–Fri**), inside an
active work session that is not paused or on break, for an employee who has **consented**:

- **Screenshots** every ~10 min (resized JPEG).
- **Active application** — process image name only (e.g. `Code.exe`). *No window titles.*
- **Keyboard / mouse** — **counts only** over a 60 s window. *Never what you type.*
- **Idle** stretches past the threshold.

Never collected, enforced on both sides: typed text, clipboard, messages, camera, microphone,
window titles, full URLs, file activity, or anything outside the window. The database also
refuses any evidence for a person who has not consented.

---

## Prerequisites (on one Windows build machine)

- **.NET 10 SDK (LTS)** + the **.NET 10 Windows Desktop Runtime** (both installed by the SDK installer).
- Optional: **Visual Studio 2022** with the *.NET desktop development* workload (bundles the above).
- For the installer (later): **WiX Toolset v4**.
- **An Authenticode code-signing certificate** — strongly recommended. An unsigned app that
  screenshots and hooks input *will* be flagged by SmartScreen / Microsoft Defender.

Target PCs need **nothing** if you publish self-contained (below) — the .NET runtime is bundled.

---

## Build & test (dev loop)

```powershell
cd agent
dotnet build TeamPulse.Agent.sln -c Debug
# run it interactively (an enrollment dialog appears on first launch):
dotnet run --project src/Agent.App
```

On first launch, enter the **TeamPulse address** (`https://teampulse.medtec24.eu`) and the
**enrollment code** (generate one in the web app: **Devices → Enroll a device**, pick the
employee). The agent then follows policy; watch the admin **Activity** page fill in.

## Publish (self-contained, for the team’s PCs)

```powershell
dotnet publish src/Agent.App -c Release -r win-x64 --self-contained true `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o publish
```

That produces `publish\TeamPulseAgent.exe` plus a few native files. **Sign it:**

```powershell
signtool sign /fd SHA256 /a /tr http://timestamp.digicert.com /td SHA256 publish\TeamPulseAgent.exe
```

## Install (MVP, until the MSI is built)

1. Copy the `publish` folder to e.g. `C:\Program Files\TeamPulse\`.
2. Create `C:\ProgramData\TeamPulse` and grant the logged-in users **Modify** on it (the
   agent stores its encrypted token + queue there).
3. Make it start at logon — simplest is a **Task Scheduler** task (trigger *At log on*, run
   `TeamPulseAgent.exe`, run only when the user is logged in). Do this per machine (or by GPO).
4. First launch shows the enrollment dialog; after that it is silent except for the tray icon.

A signed **WiX MSI** with silent/MDM install (`msiexec /i TeamPulseAgent.msi /qn`) and clean
uninstall is the next packaging step (see **Known limitations**).

---

## Capability matrix

| Feature | Windows API used | Needs | Failure mode (reported honestly, collects nothing) |
|---|---|---|---|
| Screenshots | `Graphics.CopyFromScreen` (GDI) | Interactive session | `error` on a locked/secure desktop |
| Active app | `GetForegroundWindow` + `Process` | — | `permission_denied` if the foreground app is higher-integrity |
| Input counts | `WH_KEYBOARD_LL` / `WH_MOUSE_LL` hooks | Interactive session | `permission_denied` if hooks can’t install |
| Idle | `GetLastInputInfo` | — | `error` only if the call fails |
| Website domain | UI Automation (`ValuePattern` on the browser address bar) | Browser in foreground, in-session | `permission_denied` if the UIA tree can't be read; domain only, never the URL |
| File activity | — | — | `disabled_by_policy` (off in Lite) |

Statuses flow to the tray (“What’s being collected…”) and to the admin dashboard via `/heartbeat` and `/diagnostics`.

---

## How it’s put together (`src/Agent.Core`)

- **Secure/SecureStore** — device token + identity, DPAPI machine-scope, atomic writes, wiped on revoke.
- **Net/ApiClient** — every endpoint; opaque bearer tokens; refresh + device-token rotation; `device_revoked` → stop & wipe; idempotency keys; typed error envelope.
- **Policy/PolicyGate** — the single “is X allowed right now?” authority (schedule window, feature toggles, exclusions).
- **Storage/LocalQueue** — encrypted SQLite outbox; items leave only after a confirmed accept.
- **Collectors/** — screenshot, foreground-app, input (counts only), idle. Each checks the gate before every capture; exclusions applied before queueing.
- **Runtime/SessionManager** — schedule-driven + manual sessions, breaks, privacy pause (capped).
- **Runtime/SyncEngine** — sessions → events (batched) → screenshots (3-step) → heartbeat, with exponential backoff + jitter.
- **Runtime/AgentRuntime** — wires it all; starts with everything **off** until policy loads.

`src/Agent.App` is the user-session **tray host** (`TeamPulseAgent.exe`): enrollment dialog, the always-visible tray indicator with the controls, and it runs the runtime.

---

## Security & privacy guarantees

- Ships with **every feature off**; only fetched policy turns anything on.
- **Counts only** for input — the hook reads the message *type*, never key codes or content.
- **No window titles, no full URLs** (policy-gated; off in Lite).
- Local queue and device token **encrypted at rest** (DPAPI machine scope).
- **Non-covert**: the tray icon and status cannot be hidden by the agent.
- Consent is enforced **server-side** — evidence for a non-consented person is rejected by the database, not just the UI.
- **Revoke** (admin → Devices → Revoke) makes the next check-in stop collection, wipe the local queue and token, and exit.

---

## Known limitations / next steps

1. **Verify capture on Windows** — screenshot/input/website capture should be confirmed on a real desktop (and the UIA domain read across the browsers your team actually uses).
2. **MSI installer (WiX)** — currently manual copy + Task Scheduler. Build a signed MSI with silent/MDM switches and clean uninstall.
4. **Windows Service split** — this MVP runs as one user-session app (which is where screenshots/input *must* run anyway). A Service + tray split over a named pipe adds auto-start robustness.
5. **Whole-file DB encryption** — payloads are DPAPI-encrypted inside SQLite; swap in SQLCipher for full-file encryption if required.
6. **Automated tests + mock backend** — add xUnit tests (policy gate produces zero output when disabled/out-of-window; exclusions drop before queue; input stores counts only; offline→online sync once; revoke wipes) and a minimal mock server for CI.
7. **Branded tray icon** — currently the system shield icon; drop in a TeamPulse `.ico`.
