# Cadence

A private, on-device writing consultant for dating conversations. Static web app (installable PWA). No server, no accounts in the cloud, no API keys, no per-message cost.

## How it works

- **Optional cloud model:** gpt-oss-120b (OpenAI, open-weight, Apache 2.0) served by Groq (`js/cloud.js`), used only when the user selects it and adds their own free Groq API key. When selected, the text of each generation request is sent to `api.groq.com`; nothing else is. The key is stored encrypted and excluded from exports.

- **AI runs in the browser** on WebGPU through the vendored [WebLLM](https://github.com/mlc-ai/web-llm) runtime (`vendor/web-llm`). The user picks one model in Settings; Cadence never switches model and has no cloud or template fallback.
- **Approved models** (`js/models.js`): OLMo 2 1B Instruct and OLMo 2 7B Instruct (Allen Institute for AI, Seattle; Apache 2.0), Phi-4 mini Instruct (Microsoft, Redmond; MIT) and Llama 3.2 1B Instruct (Meta, Menlo Park; Llama 3.2 Community License, which is free to use but not OSI open source; included because it is the only qualifying-origin model small enough for Safari's per-page memory cap on iPhone). The compiled runtime file for each is pinned by SHA-384 hash.
- **Screenshots are read on-device** with Tesseract compiled to WebAssembly (`vendor/tesseract`, English data included).
- **Storage** is IndexedDB, encrypted per account with AES-256-GCM. The data key is wrapped by a PBKDF2-SHA-256 (600,000 rounds) key from the passphrase and, separately, from a recovery key (`js/crypto.js`, `js/store.js`).
- **Network**: the Content-Security-Policy in `index.html` allows connections only to this site, `huggingface.co`/`hf.co` (model weights) and `raw.githubusercontent.com` (model runtime). No analytics, no third-party scripts or fonts.
- **Quality control** (`js/generate.js`, `js/text.js`): every draft is checked for specificity, generic stock questions, repetition (wording, meaning and underlying question), borrowed facts, the user's "never" rules, length and sensitivity before it is shown; failures are rewritten or discarded. An optional second pass has the model review its own drafts.

## Deploy on GitHub Pages

1. Push the contents of this folder to the repository's `main` branch (keep `.nojekyll`).
2. Repository **Settings → Pages → Deploy from a branch → `main`, `/ (root)` → Save**.
3. Open `https://<user>.github.io/<repo>/`. HTTPS is required (encryption and WebGPU need a secure context).

Any static host works. There is no build step.

## Develop and test

```
npm install            # test tools only (fake-indexeddb, puppeteer-core)
npm test               # logic: text analysis, parsing, encryption, account isolation, generation pipeline
npm run serve          # http://localhost:8080
CADENCE_URL=http://localhost:8080/ npm run test:browser   # end-to-end in headless Chrome
```

The automated tests replace the language model with a scripted stand-in, because the test machine has no GPU. Everything else in the tests is real (interface, encryption, storage, OCR, quality checks). Real model output must be judged on a WebGPU device.

## Device requirements

| Model | Graphics memory | Realistic devices |
|---|---|---|
| Llama 3.2 1B Instruct | ~0.9 GB | iPhone (fits Safari's ~1.5 GB per-page cap), Android, computers |
| OLMo 2 1B Instruct | ~1.8 GB | Computers; Android phones with 8 GB RAM. Too large for Safari on iPhone |
| Phi-4 mini Instruct | ~3.4 GB | Laptops and desktops |
| OLMo 2 7B Instruct | ~6.5 GB | Dedicated GPU, or Apple silicon with 16 GB+ |

WebGPU browsers: Safari 26+ (iOS, iPadOS, macOS), Chrome and Edge 113+ (desktop), Chrome 121+ (Android).

## Not included

Cloud sync between devices; automatic photo understanding (photos are described by the user); direct integration with dating apps; languages other than English for screenshot reading.

## Third-party components

Llama 3.2 is licensed under the Llama 3.2 Community License, Copyright © Meta Platforms, Inc. All Rights Reserved; Built with Llama. WebLLM (Apache 2.0), Tesseract.js and tesseract.js-core (Apache 2.0), Tesseract English data (Apache 2.0), Fraunces and DM Sans (SIL Open Font License 1.1).
