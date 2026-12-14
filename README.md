# HoneyOS

[![CI](https://github.com/Exalt24/HoneyOS/actions/workflows/ci.yml/badge.svg)](https://github.com/Exalt24/HoneyOS/actions/workflows/ci.yml)

A voice-driven desktop operating-system simulation in Flutter: boot, pick a user, log in, and manage files by talking to it.

![HoneyOS running against local Firebase emulators: register a user, log in, ask Honey for the date by voice, then create a folder and a text file and reopen it](docs/demo.gif)

*A Flutter web build against the Firebase emulators on one machine: register, log in, the date by voice, then a folder and a file that persist. The microphone is stubbed in the recording (two spoken commands are injected); everything else is real clicks and typing. [Full quality mp4](docs/demo.mp4).*

12 unit and widget tests pass, and `flutter analyze` reports no issues. 24 security-rule checks pass against both the emulator and a real Firebase project on the free Spark plan.

Added on 2026-12-05: a React operations console, three Cloud Functions and a Hosting setup on the same Firebase project, all run against the local emulators. 33 end to end checks pass on the functions and the new rules, 14 unit tests and 12 of 12 deliberate breaks are caught, and the console has 10 component tests plus one run of its real client against the emulators ([section](#operations-console-cloud-functions-and-hosting)).

## What it is

HoneyOS started as a university project about modelling an operating-system interface with voice as the main input. It boots into a hexagon user picker, logs users in, and gives each of them a small file system. You say "Honey, tell me the date, please" and the assistant answers. A command has to start with "honey" and end with "please".

- **Users.** A honeycomb of up to 10 slots. An empty slot is a "+" that opens registration. You enter a username (10 characters at most), a password (6 to 10) and an optional profile picture.
- **Home screen.** A clock and six tiles: Tell me about Honey, Open a File, Create a File, Tell me the Date, View Files and Buzz Out. Speech recognition (`speech_to_text`) drives the same actions. Spoken replies (`flutter_tts`) answer them.
- **Files.** View Files shows the disk ("Local Disk C"). Inside it you create folders and text files and open them. A small editor has Save, Save As, Undo and Redo. Everything is stored in Cloud Firestore and belongs to the user who made it.

## What changed in the October 2026 rebuild

The original app was written against Firebase packages from early 2024. It used an old Firebase project whose API key had been committed. I rebuilt it so a fresh clone runs on a new project and nothing project-specific is in git.

| Before | Now |
| --- | --- |
| Firebase key and `google-services.json` in the repo | Config comes from a git-ignored `config/firebase.json` passed with `--dart-define-from-file`; the repo holds only `config/firebase.example.json` |
| Users were Firestore documents with the password stored as plain text | Firebase Authentication (email and password). The username is mapped to a fixed address of the form `<hex of the username>@honeyos.invalid`; no password is stored anywhere in Firestore |
| Rules were wide open because there was no identity to check | `firebase/firestore.rules`: a user can only read, create, rename and delete their own folders and files; the profile list is public because the picker needs it before anyone signs in |
| Profile pictures in Cloud Storage | A 128 px PNG inside the user document. Cloud Storage now requires a paid plan on new projects, and this keeps the whole app on the free Spark plan |
| `firebase_core` 2, `cloud_firestore` 4, `file_picker` 8, `speech_to_text` 6 and the rest | Current majors: `firebase_core` 5, `cloud_firestore` 7, `firebase_auth` 7, `file_picker` 13, `speech_to_text` 7, `open_file` 4, `flutter_lints` 6 (Flutter 3.47, Dart 3.13) |
| `dart:js` to close the tab, 163 analyzer findings | `package:web` behind a conditional import (so tests run on the Dart VM), no analyzer findings |
| The default Flutter counter test | 12 tests: voice-command parsing, account rules and the boot and setup screens |

The first sign-in on a brand-new project creates the shared disk document by itself. The rules allow exactly that one document, so there is no seed script any more.

## Operations console, Cloud Functions and Hosting

*Built and tested against the Firebase emulators (Auth, Firestore, Functions, Hosting) on one machine. Deploying the Cloud Functions needs the Blaze plan, and deploying Hosting needs a Firebase CLI sign in.*

The Flutter app is the end user side. The same Firebase project now also has an administrator side:

- **`admin/`** is a React 19 and TypeScript console built with Vite. A person signs in with the same username and password as the Flutter app (the username maps to the same address, see `admin/src/accounts.ts`). An administrator sees every person, their files, folders and size, and can make someone else an administrator or a member. A person who is not an administrator sees a message and one button that works once.
- **`firebase/functions/`** holds three Cloud Functions (Node 22, TypeScript, firebase-functions 7). `fileStats` is a Firestore trigger that keeps per person counters in `userStats`, and it records each event id in the same transaction so a repeated delivery changes nothing. `setUserRole` is a callable that sets a `role` custom claim; only an administrator can call it, and nobody can change their own role, so the last administrator cannot lock the console out. `claimFirstAdmin` makes the first signed in caller an administrator once, and two callers at the same moment cannot both win. `adminSummary` returns the rows for the console and refuses anyone who is not an administrator.
- **`firebase/firestore.rules`** gained `userStats/{uid}`: a person reads their own counters, an administrator reads anyone's, and only the Cloud Functions write them. Everything the functions write on their own (`statEvents`, `roleChanges`, `meta`) stays closed to clients.
- **Hosting** is set up in `firebase/firebase.json`: the built console is served, any other path falls back to `index.html`, built assets get a year of caching and every response gets nosniff, no referrer and no framing headers.

```bash
cd firebase/functions && npm ci && npm test       # 14 unit tests, then 33 checks against the auth, firestore and functions emulators
cd admin && npm ci && npm run check               # type check, build and 10 component tests
cd admin && npm run test:emulator                 # the real client code: sign in by username, claim the first administrator, list people
node firebase/hosting_check.mjs                   # needs the Hosting emulator, see the file's first lines
python firebase/functions/scripts/mutation_check.py all   # 12 guards removed one at a time, each must fail a test
```

The runs are saved in [`docs/test-runs/`](docs/test-runs/). While it was written the mutation check refused two of its own mutants because they did not compile (a red run on a build error proves nothing), and both were changed to edits that compile.

What the emulators could not show: the Hosting emulator in firebase-tools 15.34 serves files and rewrites but does not apply the `headers` block (a one rule config fails the same way), so the header rules are checked in `firebase.json` only and the check prints a SKIP line. The Spark plan has no Cloud Functions deploy, so the functions are written and tested against the Functions emulator. The browser console was type checked, built and tested with a component library, and its real client was run against the emulators, but it was not clicked through in a browser.

## Architecture

```mermaid
flowchart LR
  A[Flutter web app] -- email and password --> B[Firebase Authentication]
  A -- users, FileSystem --> C[Cloud Firestore]
  D[firestore.rules] -- checks every request against the uid --> C
  E[Browser speech APIs] -- recognized text --> A
  A -- spoken replies --> E
```

`lib/core/` holds the pure Dart logic: voice-command parsing, username and password rules, avatar encoding. `lib/services/accounts.dart` is the only code that touches Authentication. `lib/UI/` has one file per screen.

## Run it locally with the emulators

You need the Flutter SDK, Node 18 or newer, JDK 21 or newer and Chrome or Edge. No Firebase account is involved.

```bash
npx firebase-tools emulators:start --only auth,firestore --project demo-honeyos --config firebase/firebase.json
```

In a second terminal:

```bash
flutter pub get
flutter build web --release --no-web-resources-cdn --dart-define=FIREBASE_EMULATOR_HOST=127.0.0.1
python -m http.server 8000 --directory build/web
```

Open http://localhost:8000 and allow the microphone when asked. The default ports are 8080 for Firestore and 9099 for Auth. If they are taken, change them in `firebase/firebase.json`. Then add `--dart-define=FIRESTORE_EMULATOR_PORT=<port> --dart-define=AUTH_EMULATOR_PORT=<port>` to the build.

## Run it against your own Firebase project

The free Spark plan is enough, and no payment method is needed.

1. Create a Firebase project and register a Web app.
2. Authentication: turn on the Email/Password provider.
3. Firestore: create a database, then publish `firebase/firestore.rules` (paste it in the Rules tab, or run `npx firebase-tools deploy --only firestore:rules --config firebase/firebase.json` with `--project` set to your project id).
4. Copy `config/firebase.example.json` to `config/firebase.json` and fill in the values from Project settings. The file is git-ignored.
5. Run it:

```bash
flutter run -d chrome --dart-define-from-file=config/firebase.json
```

A web API key identifies your project to the browser and is not a secret. Restrict it to your own site anyway (Google Cloud console, Credentials, HTTP referrers). Without any config the app shows a short setup message instead of crashing.

Cloud Storage stays off, since the app does not need it.

## Tests

```bash
flutter analyze
flutter test
```

`test/core_test.dart` covers the voice-command parsing and the account rules. `test/widget_test.dart` checks the boot screen and the no-project setup screen. The security rules have their own end-to-end check. It signs up two throwaway users and sends real requests (24 checks: who may read, create, rename and delete what):

```bash
node firebase/rules_check.mjs --emulator
node firebase/rules_check.mjs --config config/firebase.json
```

The second form runs against your hosted project and deletes everything it created. Add `REFERER=http://localhost:8000/` if you restricted the API key by referrer.

## Notes worth knowing

- **Web only.** The voice features use the browser's speech APIs. The platform folders (`android`, `ios`, `windows` and so on) are the unmodified Flutter scaffold. Only the web target is built and tested.
- **FlutLab's online IDE imports the repo but cannot build it.** I cloned it into FlutLab from the public URL on 2026-12-15 and it opened with the full file tree. FlutLab ships Flutter 3.41 with Dart 3.11.5, so `pub get` stopped on the project's Dart 3.13 requirement and nothing was run there.
- **The microphone path is checked with injected phrases.** Headless Chromium has no speech engine, so the recording and my checks inject recognized phrases. Live speech uses the recognizer that Chrome and Edge provide.
- **The profile list is public.** Names and small pictures are readable by anyone, because the user picker shows them before login. Passwords are never in Firestore.
- **A username is not a mailbox.** The generated address is never mailed, so there is no password reset.
- **Voice right after a screen change can be dropped.** The recognizer is shared between screens and needs a moment to hand over. A command spoken in the first second on a new screen may be missed. Typing always works.
- **Free-tier ceilings apply.** Spark has a daily Firestore read and write quota. Documents are limited to 1 MiB, and the rules cap text files at 200,000 characters.

## Security note

Earlier versions of this repo committed the Firebase client config of my original project (id `honeyos`). That config is still in the git history. The app no longer uses it. It now runs on a different project whose config is never committed. I have not deleted the original project, and I cannot tell from outside whether it still exists. Treat its old key as public and its old data as readable. Firebase client keys identify a project rather than grant access to it. What protects data in a project is its rules. The rules for the current setup are in `firebase/firestore.rules`.

## Stack

Flutter and Dart, `firebase_auth`, `cloud_firestore`, `firebase_core`, `speech_to_text`, `flutter_tts`, `file_picker`, `open_file`, `hexagon`, `package:web`. The console and functions: React 19, Vite, TypeScript, the Firebase JS SDK, firebase-admin and firebase-functions on Node 22, the Firebase Emulator Suite, Vitest and Testing Library.

## License

MIT, see [LICENSE](LICENSE).
