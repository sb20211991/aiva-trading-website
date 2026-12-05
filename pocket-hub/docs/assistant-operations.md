# Aiva assistant operations

The website and Pocket Hub keep their own chat interfaces and share the action planner. The app owns connected-account state at `https://app.aivatrading.uk/api/aiva-accounts`. Both production domains use that endpoint. Aiva keeps the connection in an encrypted server-side store. The browser holds an app-host session cookie. Connecting on one domain works on the other in the same browser profile. A separate browser or device needs its own connection.

## Enable provider connections

1. Create a dedicated Cloudflare D1 database named `aiva_assistant` and set its UUID as the GitHub repository variable `AIVA_ASSISTANT_DB_ID`. The Pocket Hub production workflow binds the database as `AIVA_ASSISTANT_DB` and applies `pocket-hub/migrations`. Give the deploy token D1 edit access if it does not already have it.
2. Generate a cryptographically random 32-byte key, encode it in standard base64, and set the repository secret `AIVA_ACCOUNT_ENCRYPTION_KEY`. Keep a secure backup. Replacing the key invalidates encrypted connections and pending confirmations. Never paste the key or provider secrets into chat or source code.
3. In Google Cloud, enable the Gmail API and YouTube Data API v3. Register a web OAuth client with the exact redirect URI `https://app.aivatrading.uk/api/aiva-accounts` and set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` as repository secrets. Gmail uses `https://www.googleapis.com/auth/gmail.modify`. YouTube channel access uses `https://www.googleapis.com/auth/youtube.readonly`. Use Google OAuth test users for a pilot. Public Gmail access can require OAuth verification and a security assessment. Test-user refresh tokens may expire after seven days. An optional `AIVA_YOUTUBE_API_KEY` enables public video search for signed-out visitors. Restrict that key to YouTube Data API v3 and set API quotas.
4. Set `AIVA_META_APP_ID` and `AIVA_META_APP_SECRET` for a Meta app with the same exact redirect URI. Approve `pages_show_list` and `pages_read_engagement` for the intended users. This integration reads managed Pages and their posts. The Facebook account needs access to the Page.
5. Run the existing Pocket Hub production deployment. On both domains, open the assistant, choose **Connected accounts** and authorize each provider as a designated test user. Keep production connections disabled until the required Google or Meta approval and disclosure steps are complete.

## Verify the deployed assistant

From both production domains, send `Translate "Good morning" into French`. Check that Aiva returns the translation. Run `Open Aiva Maps`, `Run browser diagnostics`, and `Search the Aiva catalogue for charger`. Test microphone input and spoken reply in a browser with microphone access.

For Gmail, use a dedicated test account and seed a uniquely identifiable message. Run `Search Gmail for subject:Aiva pilot`. Run `Move Gmail messages matching subject:Aiva pilot to Trash`, review the exact matches and confirm once. Check Trash in Gmail and verify a repeated confirmation does not execute again. Restore the test message and test archive and labeling with new unique messages. Send only to an agreed test address, for example with the command below.

```text
Send Gmail to test@example.com subject: Aiva pilot
body: This is the authorized connection test.
```

For YouTube, run `Search YouTube for Aiva travel` and `Show my YouTube channels`. For Facebook, run `List my Facebook Pages` and `Show Facebook posts`. If several Pages are connected, select one using its returned ID. Disconnect each account and check that its private actions require reconnecting.

The assistant searches offers and displays catalogue information. Booking and checkout are completed through the existing Aiva screens. Browser diagnostics check browser-visible state. Operating-system control requires a separately installed and authorized device connection. The website and app have no such connection.
