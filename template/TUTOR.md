# Study cards and an optional local tutor

The ordinary directory and packed reader work offline. Select text in a lesson, choose **摘录** to collect evidence across lessons or **提问** to open the study panel. Press **Q** to reopen it. On a supported diagram **摘录这一步** captures the author's short description of the visible state, not a screenshot. Review all excerpts before sharing. One card can hold eight excerpts of up to 2,000 UTF-16 code units apiece. Selecting any part of a rendered formula can include its entire expression.

Choose the kind of help, write a question and preview. The reader can copy the question or save a private review card without connecting a model. A card lets you try again before opening the original evidence and response. Card practice is not graded. Markdown exports use relative links for the extracted course folder, stable card IDs and quoted version IDs. Keep your private Markdown outside public course packages.

## Direct questions without a clipboard

Use Node.js 26 and **a trusted, freshly packed 6.7 course**. The companion opens a separate origin with separate browser storage. Back up your work in the original reader before switching. Open only your own vetted HTML. This server does not sanitize untrusted lessons or run an agent.

For a local Ollama server with a model you have already installed, run the following from the course root in PowerShell. Set the exact model name and replace the filename with your own.

```powershell
$env:ZX_PROTOCOL = 'ollama'
$env:ZX_MODEL = 'your-installed-model'
$env:ZX_API_URL = 'http://127.0.0.1:11434/api/chat'
node template/tools/tutor.js 'export/算法与问题求解.html'
```

Open the private loopback URL printed by the process. Only a trusted origin serving this session may submit questions. Each question requires **预览提问 → 发送给 AI**. For quiz excerpts, sending records help before the request, including on cancellation or failure. The tool cannot observe external help obtained via copying. Stop the process with Ctrl+C. Choose another free port with `ZX_TUTOR_PORT` if necessary. Port changes change browser storage. Do not share the printed URL or use the same origin for untrusted applications.

## Endpoint contract

Set `ZX_API_URL` to the **complete** generation endpoint, not a base URL. Use your host's secret manager to inject `ZX_API_KEY` into the process environment. Never paste credentials into a lesson, command history, exported HTML, source control or browser form. HTTPS is required except on loopback. Endpoints with embedded credentials, a query string, a fragment or a redirect are rejected. A cloud service may charge for requests and retain submitted material according to its policies.

| ZX_PROTOCOL | Expected endpoint | Request |
| --- | --- | --- |
| chat | /v1/chat/completions | Chat Completions with bearer authentication and max_tokens |
| anthropic | /v1/messages | Messages with x-api-key and anthropic-version |
| gemini | /v1beta/models/NAME:generateContent | GenerateContent with x-goog-api-key. NAME must equal ZX_MODEL |
| ollama | /api/chat | Local chat, optional bearer authentication |

The only dynamic model input is the preview string. The host adds a fixed teaching instruction from `tools/tutor.js`, the model identifier and protocol settings. It does not send neighbor text, file paths, prior conversations, browser storage or account credentials from the reader. The host does not log questions or replies. Treat generated answers as unverified text. Bracketed references index the preview and can be wrong. To keep an answer before editing a question or its evidence, save a card.

This is a single-turn, text-only interface with a 90-second deadline. There are no tool calls, provider discovery, uploads, automatic fallback, system-wide background processes or implicit course retrieval. Model-specific extensions, streaming-only endpoints and incompatible parameter names need separate support. The protocols have local fixture coverage. Recheck your actual provider's endpoint and model before relying on it.
