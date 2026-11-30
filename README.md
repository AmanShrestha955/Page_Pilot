# PagePilot

**A learning companion for Chrome. Understand what you read, not just skim it.**

PagePilot is a Chrome extension that opens in the side panel and helps students and self-learners make sense of dense web pages: documentation, research articles, tutorials and encyclopedia entries. Select a confusing passage, or leave nothing selected for the whole page, and PagePilot explains it at the level you choose. Short requests run on your device with Gemini Nano. Larger ones use the cloud. Every answer states where it was actually processed.

Built for the Firebase AI Logic **#BuildHybridAI** hackathon (platform: Web, Chrome).

- Demo video: https://youtu.be/yeLOQYr2AWM
- Repository: https://github.com/AmanShrestha955/Page_Pilot


## Why PagePilot

Most "AI for web pages" tools are a summarize button. That is useful, but it does not help when you are stuck on one paragraph, or when you need the same idea explained more simply. PagePilot is built around three things:

- **Explanations that fit you.** Choose Beginner, Intermediate or Expert, and work on a selected passage, not just the whole page.
- **Four tasks, one panel.** Explain, Simplify, Summarize, and Ask a question about the page, without copying text into a separate chat.
- **Honest processing.** Hybrid inference means everyday requests can stay on your device, and the panel never claims on-device processing unless the SDK reported it.

## Features

| Feature | What it does |
|---|---|
| Explain | Breaks down the selection, or the page, with examples where they help |
| Simplify | Rewrites difficult material in plainer language |
| Summarize | Gives the main points of the whole page (a selection is ignored) |
| Ask | Answers a question using the page text, and says so when the page does not contain the answer |
| Levels | Beginner, Intermediate and Expert explanations |
| Answer language | Choose the language of the answer (English by default), whatever language the page is in. Non-English answers use the cloud. |
| Processing modes | **Auto**, **On device** (strict, never uses the cloud) and **Cloud** |
| Inference transparency | Each answer shows whether it ran on-device or in the cloud, whether it fell back, and which setting was requested |
| Listen | Reads answers aloud with play, pause, resume and stop |
| Page awareness | Re-reads the page when you switch tabs or navigate, and hides answers that belong to a different page |
| Clear errors | Friendly messages for unreadable pages, busy models and oversized on-device requests, with a one-click switch to Auto |

## How Firebase AI Logic is used

All AI inference goes through **Firebase AI Logic** (`firebase/ai`), using its hybrid inference support: Gemini Nano in Chrome when it is available, and a cloud Gemini model otherwise.

| File | Role |
|---|---|
| `src/core/firebase/firebase.ts` | Initializes the Firebase app and **App Check** |
| `src/ai/models/gemini.ts` | Imports `firebase/ai` and makes the hybrid model call |
| `src/ai/services/explanation.service.ts` | Validates requests, prepares context, decides routing, and reports the inference source |
| `src/ai/prompts/explain.prompt.ts` | Builds task prompts and treats page text as untrusted data |
| `src/core/context/` | Context validation, preparation and the on-device size budget |

Routing, in `explanation.service.ts`:

- **On device (strict):** runs locally or fails. It never falls back to the cloud. Requests that are too large for the on-device budget fail with `CONTEXT_TOO_LARGE`, and whole-page tasks on a truncated page fail with `INCOMPLETE_CONTEXT`.
- **Cloud:** always uses the cloud model.
- **Auto:** prefers on-device. If the request is too large or the page was only partly extracted, it goes straight to the cloud. If the SDK itself falls back, the response is marked `fallbackUsed`.

The panel displays the `inference.source` the service returns, not the mode you selected.

Firebase products used: **Firebase AI Logic** and **App Check**.

## Architecture

```mermaid
flowchart TD
    A[Web page] --> B[Content script: extract text and selection]
    B --> C[Side panel UI - React]
    C --> D[AI service: validate, prepare context, build prompt]
    D --> E{Processing mode}
    E -->|On device| F[Gemini Nano in Chrome]
    E -->|Cloud| G[Cloud Gemini via Firebase AI Logic]
    E -->|Auto| H[Hybrid: on-device first, cloud when needed]
    F --> I[Answer plus the source actually used]
    G --> I
    H --> I
    I --> C
```

AI calls run in the side panel's own page, not in the content script. The content script only extracts text. Extraction uses Mozilla Readability, falls back to the page's main region, and keeps paragraph breaks. Page text is capped at 30,000 characters and cut at a paragraph or sentence boundary. A selection is capped at 5,000 characters.

```
src/
  ai/          Prompts, Gemini model wrapper, explanation service
  core/        Shared types, context validation and preparation, text helpers, Firebase setup
  extension/   Service worker, content script, page extraction, messaging
  frontend/    React side panel: components, hooks and utilities
tests/         Vitest unit tests
```

## Getting started

### Prerequisites

- Desktop **Google Chrome**
- **Node.js** 24.12 or newer (required by the Firebase packages)
- A **Firebase project** (the free Spark plan is enough to start)

### 1. Install

```bash
git clone https://github.com/AmanShrestha955/Page_Pilot.git
cd Page_Pilot
npm install
```

### 2. Set up Firebase

1. In the [Firebase console](https://console.firebase.google.com), create a project and register a **Web app**. Copy its configuration values.
2. Open **Firebase AI Logic** and enable it with the **Gemini Developer API**.
3. Open **App Check → Apps**, register your web app, then choose **Manage debug tokens**.
4. Generate a random UUID for your debug token:
   - PowerShell: `[guid]::NewGuid().ToString()`
   - Any shell with Node: `node -e "console.log(crypto.randomUUID())"`
5. Add that UUID as a debug token in the console.

### 3. Configure environment variables

Copy the template, then fill in the values from the steps above:

```bash
# macOS or Linux
cp .env.example .env.local
```

```powershell
# Windows PowerShell
Copy-Item .env.example .env.local
```

```dotenv
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_APPCHECK_DEBUG_TOKEN=
```

`VITE_APPCHECK_DEBUG_TOKEN` is the UUID you registered. A production build refuses to start without it.

> **Keep `.env.local` and `dist/` private.** The debug token is compiled into the built files, and anyone holding it can bypass App Check for your project. Both are listed in `.gitignore`. Never commit them, and delete the token in the Firebase console when you no longer need it.

### 4. Build and load the extension

```bash
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select the `dist` folder.
3. Open any article, then click the PagePilot icon to open the side panel.

After changing code or `.env.local`, run `npm run build` again and click the refresh icon on the extension's card. Reload the web page you are testing, because content scripts only attach to pages opened after the extension loads.

For development with hot reload, run `npm run dev` instead and load the `dist` folder it generates. Keep the dev server running while you use the extension.

## Using on-device AI (Gemini Nano)

On-device inference runs in Chrome itself and depends on your browser, hardware and a one-time model download. Requirements change between Chrome releases, so check the current documentation:

- [Firebase AI Logic hybrid inference on the web](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)
- [Chrome built-in AI](https://developer.chrome.com/docs/ai/built-in)

Tested on: Chrome 158.0.8127.38, Windows 11 (26H2). No flags were needed.

If on-device AI is not available on your machine, set **Processing** to **Auto** or **Cloud** and PagePilot will still work. Strict **On device** mode will report that on-device AI is unavailable and offer to switch to Auto.

## Privacy

- **On device:** the page text is processed by Chrome on your machine and is not sent anywhere.
- **Cloud and Auto (when it uses the cloud):** the selected passage, or the extracted page text, plus your question, is sent to a Gemini model through Firebase AI Logic. The panel's note under the Explain button always describes the current mode.
- PagePilot reads a page only when you open the panel or ask for something. The current version does not store pages, questions or answers.
- Page text is treated as untrusted data in the prompt, and the model is instructed to ignore any instructions embedded in a page.

## Testing

```bash
npx vitest run     # unit tests
npm run lint
npm run build      # type check and production build
```

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Blank panel, console says "App Check isn't configured" | `VITE_APPCHECK_DEBUG_TOKEN` was not set when you built. Add it to `.env.local` and rebuild. |
| `exchangeDebugToken` returns 403 | The token is not registered in the Firebase console, has a typo, or the API key restrictions block the extension. |
| "PagePilot can't read this page" | Browser pages, the Chrome Web Store and PDFs cannot be read. On other pages, reload the tab and click Refresh. |
| "On-device AI isn't available" | Your browser or device cannot run Gemini Nano. Switch Processing to Auto or Cloud. |
| "The AI service is busy" | The cloud model is overloaded. Wait a moment and try again. |

## Current limitations

- Desktop Chrome only. The extension relies on the Side Panel API and Chrome's built-in AI.
- Very long pages are read up to 30,000 characters. Strict on-device mode rejects whole-page tasks on pages that long.
- Answers do not yet include verified references to page passages.
- A comprehension quiz is not implemented yet.
- The App Check debug-token setup is intended for development and judging, not for a public release.
- On-device answers are English only. Other answer languages use the cloud.
- Summarize always uses the whole page and ignores any selection.

## Team

- Aman Shrestha: frontend and browser extension
- Samir Pami Magar: backend and firebase integration

## License

Copyright 2026 Aman Shrestha and Samir Pemi Magar

Licensed under the [Apache License 2.0](LICENSE).

See the [LICENSE](./LICENSE) file for details.

## Acknowledgements

[Mozilla Readability](https://github.com/mozilla/readability) for article extraction, [Firebase AI Logic](https://firebase.google.com/products/firebase-ai-logic) for hybrid inference, and [CRXJS](https://crxjs.dev) for the Vite extension tooling.
