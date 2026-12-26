# Aiva assistant operations

The website and Pocket Hub keep their own chat interfaces and share the action planner. The app owns connected-account state at `https://app.aivatrading.uk/api/aiva-accounts`. Both production domains use that endpoint. Aiva keeps the connection in an encrypted server-side store. The browser holds an app-host session cookie. Connecting on one domain works on the other in the same browser profile. A separate browser or device needs its own connection.

## Enable provider connections

1. In Google Cloud, enable the Gmail API and YouTube Data API v3. Register a web OAuth client with the exact redirect URI `https://app.aivatrading.uk/api/aiva-accounts` and set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` as GitHub Actions repository secrets. Gmail uses `https://www.googleapis.com/auth/gmail.modify`. YouTube channel access uses `https://www.googleapis.com/auth/youtube.readonly`. Use Google OAuth test users for a pilot. Public Gmail access can require OAuth verification and a security assessment. Test-user refresh tokens may expire after seven days. An optional `AIVA_YOUTUBE_API_KEY` enables public video search for signed-out visitors.
2. Set `AIVA_META_APP_ID` and `AIVA_META_APP_SECRET` for a Meta app with the same exact redirect URI. Approve `pages_show_list` and `pages_read_engagement` for the intended users. The Facebook account needs access to the Pages it asks Aiva to read.
3. Run the Pocket Hub production deployment. With D1 Edit access, the existing Cloudflare deploy token can find or create the dedicated `aiva_assistant` database, apply `pocket-hub/migrations`, and set the Pages binding `AIVA_ASSISTANT_DB`. An optional repository variable `AIVA_ASSISTANT_DB_ID` selects the UUID of an existing database with that name. Without D1 access, the deployment logs a warning and continues.
4. If the Pages encryption secret is missing, the deployment generates a 32-byte random key and stores it directly in Cloudflare Pages. You can supply your own key on first setup via the base64-encoded GitHub secret `AIVA_ACCOUNT_ENCRYPTION_KEY`. Repeat deployments reuse the existing Pages secret. A separate manual key rotation invalidates encrypted connections and pending confirmations.
5. Open Aiva, choose **Connected accounts**, and authorize each provider as a designated test user. Complete the applicable Google or Meta approval and disclosure steps before enabling connections for the general public.

## Choose the AI model (optional)

Without extra keys both assistants answer with Cloudflare Workers AI (Gemma 4 26B with Llama 3.3 70B backup), and with built-in answers if that is unavailable. To use a stronger model, add one of these GitHub Actions repository secrets. The next deployment of the website and the app applies it to both Pages projects.

- `OPENAI_API_KEY`: OpenAI GPT, default model `gpt-5.2` (override with `AIVA_AI_MODEL`, `AIVA_AI_FAST_MODEL`, or `AIVA_AI_PRO_MODEL`).
- `ANTHROPIC_API_KEY`: Anthropic Claude, default model `claude-sonnet-5-5`.
- `GEMINI_API_KEY`: Google Gemini, default model `gemini-3.8-flash`. The app's Fast mode tries Gemini first.

If more than one provider is configured, Aiva tries OpenAI, then Claude, then Gemini, then Workers AI, and moves to the next one if a provider fails. These keys are billed by the provider. Usage is unlimited by default. To cap messages per visitor, add `AIVA_AI_RATE_LIMIT = "60"` (messages per 10 minutes) under `[vars]` in `wrangler.toml` for the website, and under `[env.production.vars]` in `pocket-hub/wrangler.toml` for the app. Variables set only in the Cloudflare dashboard are replaced by the next deployment. Other models are chosen the same way with `AIVA_AI_ANTHROPIC_MODEL` or `AIVA_AI_GEMINI_MODEL`. Never use a retired model ID, because every request to it fails.

## Verify the deployed assistant

From both production domains, send `Translate "Good morning" into French`. Check that Aiva returns the translation. Run `Open Aiva Maps`, `Run browser diagnostics`, and `Search the Aiva catalogue for charger`. Test microphone input and spoken reply in a browser with microphone access.

For Gmail, use a dedicated test account and seed a uniquely identifiable message. Run `Search Gmail for subject:Aiva pilot`. Run `Move Gmail messages matching subject:Aiva pilot to Trash`, review the exact matches and confirm once. Check Trash in Gmail and verify a repeated confirmation does not execute again. Restore the test message and test archive and labeling with new unique messages. Send only to an agreed test address, for example with the command below.

```text
Send Gmail to test@example.com subject: Aiva pilot
body: This is the authorized connection test.
```

For YouTube, run `Search YouTube for Aiva travel` and `Show my YouTube channels`. For Facebook, run `List my Facebook Pages` and `Show Facebook posts`. If several Pages are connected, select one using its returned ID. Disconnect each account and check that its private actions require reconnecting.

The assistant searches offers and displays catalogue information. Booking and checkout are completed through the existing Aiva screens. Browser diagnostics check browser-visible state. Operating-system control requires a separately installed and authorized device connection. The website and app have no such connection.
