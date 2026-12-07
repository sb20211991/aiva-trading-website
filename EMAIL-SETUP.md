# chia@aivatrading.uk — mailbox setup

Note the spelling: the domain is **aivatrading.uk** (with an "i").

## Why earlier attempts failed

Google Workspace reported aivatrading.uk as **already in use** by another Workspace account.
Google opened a domain recovery case (#78086524) asking for a DNS verification record. The record
and form were not completed, so Google closed the case on 3 December 2026. No mailbox exists yet.

The Cloudflare API token in GitHub (`CLOUDFLARE_API_TOKEN`) only has Pages and D1 permissions, so
automated deploys cannot create email addresses or DNS records. Do this in the Cloudflare dashboard.

## Option A (free, about 5 minutes): receive chia@ mail in Gmail

1. Sign in at dash.cloudflare.com and open the **aivatrading.uk** domain.
2. Go to **Email → Email Routing** and choose **Get started** / **Enable**.
3. Create the custom address `chia` and set the destination to the business Gmail inbox.
4. Open the verification email Cloudflare sends to that Gmail and confirm it.
5. When asked, let Cloudflare **add the DNS records** (MX and SPF) automatically.
6. Test: send an email to chia@aivatrading.uk from another account and check it arrives.

This receives mail only. Replies come from the Gmail address unless you also set up
Gmail **Settings → Accounts → Send mail as** (SMTP `smtp.gmail.com`, port 587, a Google
app password) and add `include:_spf.google.com` to the domain's SPF record. Some receivers
may still flag that mail, because it is not signed by the aivatrading.uk domain.

## Option B (paid, full mailbox that sends and receives): Google Workspace

1. If you remember creating an earlier Workspace account for aivatrading.uk, sign in at
   admin.google.com with it and finish setup there. That is the fastest way.
2. Otherwise submit a new recovery request at toolbox.googleapps.com/apps/recovery/form for
   aivatrading.uk. The old case is closed, so Google will issue a new case number.
3. In Cloudflare **DNS → Records**, add the record Google gives you, for example
   TXT `@` = `google-gws-recovery-domain-verification=<new case number>`, then submit the form.
4. Once Google releases the domain, sign up with **chia@aivatrading.uk** as the admin user.
5. If Email Routing (Option A) is on, disable it first. Then add Google's records in Cloudflare DNS:
   MX `@` → `smtp.google.com` (priority 1), TXT `@` → `v=spf1 include:_spf.google.com ~all`,
   and the DKIM record generated in the Admin console.

Zoho Mail or Microsoft 365 are alternatives. Each gives its own MX/SPF/DKIM records to add in Cloudflare DNS.

## Website

Branch `claude/keen-goodall-sunc7b` replaces the Gmail contact with chia@aivatrading.uk on every
page, in all 49 translations, the AI assistant, Pocket Hub, the returns policy and
`MERCHANT_SUPPORT_EMAIL`. **Merge it only after a test email to chia@aivatrading.uk arrives**,
otherwise customer emails would be lost.
