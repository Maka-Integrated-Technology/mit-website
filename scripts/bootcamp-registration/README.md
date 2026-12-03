# Maka Tech bootcamp registration → Google Sheets

This Apps Script receives the registration form's URL-encoded POST and appends
one application per row. It runs in Google's Apps Script service; the website
does not need a separately hosted API server.

## Connect the response spreadsheet

> Once **Automatic deployment** (below) is set up, you no longer copy `Code.gs`
> into Apps Script by hand: merging a change to `main` deploys it. Steps 3 and 6
> below are then only needed for the very first deployment.

1. Open the Maka Tech Bootcamp Participant sheet shared for this project. Keep
   it private to the Maka Tech staff who will review applications.
2. In the sheet, open **Extensions → Apps Script**.
3. Replace the starter code with the contents of `Code.gs` and save the project.
4. Choose **Deploy → New deployment → Web app**. Set **Execute as** to your
   account and grant access to **Anyone** so applicants can submit without a
   Google login. Review the access policy for your Workspace before deploying.
5. Set up email (next section) **before** deploying, so the permission prompt
   covers everything the script needs.
6. Deploy, authorize the script, and copy the web app URL ending in `/exec`.
7. Add the URL to the website's deployment environment as
   `VITE_BOOTCAMP_REGISTRATION_URL`, then rebuild and publish the website.

## Set up payments (Paystack)

The ₦70,000 tuition is paid through Paystack's checkout on the website. The
browser never decides that a payment happened: after Paystack's popup reports
success, the website sends the transaction reference to this script, which asks
Paystack (with the secret key) whether that transaction really succeeded, for
exactly ₦70,000 in NGN, and for this application. Only then is the row marked
paid and the admin emailed.

1. In the [Paystack dashboard](https://dashboard.paystack.com) open **Settings →
   API Keys & Webhooks**. Use the **test** keys while testing.
2. In Apps Script open **Project Settings → Script properties** and add
   `PAYSTACK_SECRET_KEY` = the secret key (`sk_test_…`, later `sk_live_…`). **Never
   put the secret key in `Code.gs`, the website or the repository.**
3. Give the **public** key (`pk_test_…`, later `pk_live_…`) to the website build as
   `VITE_PAYSTACK_PUBLIC_KEY`, next to `VITE_BOOTCAMP_REGISTRATION_URL`, and
   rebuild. The public key is meant to be visible in the browser.
4. Optional but recommended, **webhook** (covers an applicant who pays and then
   closes the tab before the website can report it): in **Settings → API Keys &
   Webhooks** set the **Test/Live Webhook URL** to the same `/exec` URL. Paystack
   then calls the script itself on every successful charge.
5. Test with Paystack's test card (`4084 0840 8408 4081`, any future expiry, any CVV,
   PIN `0000`, OTP `123456`), then check the Applications sheet and the admin inbox.

When going live, replace **both** keys with the live ones (the secret key in
Script properties, the public key in the website build) and set the webhook URL
under the **Live** tab.

The sheet gets two columns at the end: **Payment verified at** (Paystack's
payment time) and **Paystack reference**. Use the reference to find the
transaction in the Paystack dashboard.

Things to know:

- The amount is fixed in code (`TUITION_KOBO` in `Code.gs`, `TUITION_KOBO` in
  `app/routes/bootcamp/_sections/paystack.ts`). Change both together. Paystack
  fees are paid by Maka Tech: the applicant is charged exactly ₦70,000.
- **The webhook is not signature-checked.** Apps Script cannot read request
  headers, so `x-paystack-signature` is unavailable. This is safe because nothing
  in the webhook body is trusted: only the reference is used and the transaction
  is fetched from Paystack again. Paystack may show the webhook delivery as
  failed (Apps Script answers with a redirect), but the script has already
  processed it.
- The admin is emailed when something needs a human: a payment with the wrong
  amount or for another application, a second payment for an application that is
  already paid (refund one), a payment whose application is missing from the
  sheet, or Paystack could not be reached (at most one such email per hour). Such
  a payment is not marked paid, so check the Paystack dashboard.
- A transaction that failed or was abandoned is simply not recorded.
- Rows from the old bank-transfer flow keep their **Payment reported at** column,
  which is no longer written.

## Set up email (Resend)

Payment notices and alerts are sent through [Resend](https://resend.com), not
Google's mail service. The script calls Resend's HTTP API.

1. In Resend, verify a sending domain (Dashboard → Domains). The default sender
   in `Code.gs` is `bootcamp@contact.ohealthltd.com`; to send from a different
   verified domain, set the optional `RESEND_FROM` property below. Resend's
   `onboarding@resend.dev` test sender can only reach the Resend account owner's
   own address, so it is not suitable.
2. In Resend, create an API key (**Sending access** is enough).
3. In Apps Script open **Project Settings → Script properties → Add script
   property** and add:
   - `RESEND_API_KEY` = the key (starts with `re_`)
   - `RESEND_FROM` (optional) = e.g. `Maka Tech <bootcamp@yourdomain.com>`
4. Select `sendTestEmail` in the editor and click **Run**. Approve the prompt to
   **connect to an external service** (a one-time permission for the account
   that owns the script), then check that the test email arrives at the admin
   address. The result is also written to the execution log.

If the test fails with "You do not have permission to call UrlFetchApp.fetch.
Required permissions: …script.external_request", Google has not granted that
permission to the project. Open **Project Settings**, turn on **Show
"appsscript.json" manifest file in editor**, and open `appsscript.json`:

- If it has an `oauthScopes` list, add
  `"https://www.googleapis.com/auth/script.external_request"` to it. The script
  needs exactly two scopes: that one and
  `"https://www.googleapis.com/auth/spreadsheets"`. Save, then run
  `sendTestEmail` again and approve the prompt.
- If it has no `oauthScopes` list, remove the project's access at
  <https://myaccount.google.com/permissions>, then run `sendTestEmail` again so
  Google asks for approval afresh.

After approving, deploy a **New version** so the live web app uses it.

**Never put the API key in `Code.gs`, in the website, or in the repository.** It
belongs only in Script properties. If a key is ever shared or committed, delete
it in Resend and create a new one.

The script writes to the `Applications` tab of the supplied spreadsheet. It
creates the header row on the first valid submission only if that tab is empty.
The first 14 columns are fixed. The script adds three more header cells, **Application ID**,
**Payment verified at** and **Paystack reference**, to the end of an existing header row if they are missing,
so sheets from earlier versions upgrade themselves. Do not rename, reorder or
delete the first 14 columns: the script refuses to write if they change.
Do not publish or share the response sheet with applicants.

## Automatic deployment

The workflow [`deploy-apps-script.yml`](../../.github/workflows/deploy-apps-script.yml)
publishes this folder to Apps Script whenever `Code.gs`, `appsscript.json` or
`.claspignore` changes on `main`. It uses Google's
[`clasp`](https://github.com/google/clasp) command-line tool. It first runs the
script tests (`npm run test:apps-script`), and a failing test stops the deploy.
It then pushes the code and **updates the existing web app deployment**, so the
`/exec` URL in the website never changes. Script properties such as
`RESEND_API_KEY` are not touched.

### One-time setup

1. **Turn on the Apps Script API** for your Google account at
   <https://script.google.com/home/usersettings>.
2. **Get two IDs** from the Apps Script project:
   - Script ID: **Project Settings → IDs → Script ID**.
   - Deployment ID: **Deploy → Manage deployments**, select the web app
     deployment, copy its **Deployment ID**. It is also the text between
     `/macros/s/` and `/exec` in the web app URL.
3. **Make `appsscript.json` match the editor.** The first push overwrites the
   project's manifest with the one in this folder. Open the project's
   `appsscript.json` (Project Settings → "Show appsscript.json manifest file in
   editor"), compare it with [`appsscript.json`](appsscript.json), and fix the
   repository copy if they differ (for example the time zone, or scopes). It must
   keep `runtimeVersion` `V8`, the `webapp` access settings, and exactly the
   scopes the script uses.
4. **Log in to clasp once on your computer.** This opens a browser to approve
   access and saves a credentials file at `~/.clasprc.json`:

   ```bash
   npx @google/clasp@3.4.1 login
   ```

   Log in with the Google account that owns the script.

5. **Add them to GitHub** (repository **Settings → Environments → New
   environment**, named `apps-script`):
   - Restrict **Deployment branches** to `main`. Optionally add **Required
     reviewers** so a person approves each deploy.
   - Environment **secret** `CLASPRC_JSON`: the full contents of
     `~/.clasprc.json`. On macOS: `pbcopy < ~/.clasprc.json`, then paste.
   - Environment **variables** `APPS_SCRIPT_ID` and `APPS_SCRIPT_DEPLOYMENT_ID`:
     the two IDs from step 2.
6. **Run it once by hand:** **Actions → Deploy Apps Script → Run workflow** on
   `main`, and check that **Deploy to Apps Script** is green. Then open the
   project in Apps Script and confirm the code and the deployment's new version.

After that, every merge to `main` that changes the script deploys it.

### Things to know

- **`CLASPRC_JSON` is a login for your Google account.** Treat it like a
  password: only as an environment secret, never in the repository or in chat.
  To revoke it, remove the clasp app at
  <https://myaccount.google.com/permissions>, delete the secret, and repeat
  step 4 and 5 for a new one.
- **A new Google permission still needs a click.** If a change adds a service
  that needs a new scope (for example a new `oauthScopes` entry), the web app
  fails until the script's owner opens the editor, runs any function, and
  approves the prompt. The workflow cannot do this. Add the scope to
  `appsscript.json` in the same change.
- **Roll back** by reverting the commit on `main` (the revert deploys), or in
  Apps Script under **Deploy → Manage deployments → Edit** by choosing an
  older version.
- **Do not edit the code in the Apps Script editor.** The next deploy replaces
  it with the repository's copy.
- `clasp` is pinned to an exact version in the workflow and installed without
  lifecycle scripts. Upgrade it deliberately.

## Form behavior

The site submits as `application/x-www-form-urlencoded` using `no-cors`, which
lets the browser send requests to Google's cross-origin web app without
exposing spreadsheet credentials in client code. After registration is saved,
the applicant can pay the ₦70,000 tuition with Paystack (see **Set up payments**).
When the payment succeeds, the website sends a second request with the Paystack
reference, and Apps Script verifies it with Paystack before emailing the
submission details to `makatechlimited@gmail.com`.

Because the browser cannot read the cross-origin response in `no-cors` mode,
the website can confirm that the request was dispatched, but cannot confirm
that Google Sheets saved the row or that the payment was verified. Check the
Applications sheet and the admin inbox after deployment. Sent emails also
appear in the Resend dashboard under Emails.

The script validates every field on both requests (required fields, the track
and the other dropdown options, email format, and length limits), rejects a
hidden honeypot field (`hp_field`), and protects text values from being
interpreted as spreadsheet formulas. The option lists in `Code.gs` must be kept
in sync with `application-form.tsx`.

Each application carries a browser-generated **Application ID**. A repeated
registration with the same ID is ignored, so retries never create duplicates.
A verified payment finds the row by ID (it is also stored in the Paystack
transaction) and fills **Payment verified at** and **Paystack reference**; the
admin email is sent only once per application. If the registration never
reached the sheet, the payment creates the row so the applicant is not lost. Phone numbers are stored as text so a leading zero is kept.

The browser cannot see failures, so the script emails the admin in two cases:

- It throws (for example a header mismatch or a lock timeout): the subject is
  "Bootcamp form error — action needed" and the applicant's details are included.
- It rejects a submission as invalid: the subject is "Bootcamp form rejected a
  submission". This means the form and `Code.gs` disagree about what is valid,
  or someone is posting junk. At most one of these is sent per hour; every
  rejection is also logged under **Executions** in Apps Script.

If an email cannot be sent (Resend is down, the key is missing or wrong, the
domain is not verified, or Resend's daily limit is reached), the payment is
still recorded in the sheet as `Email pending — <time>` instead of being
lost. A repeat of the payment request, or running `sendPendingPaymentEmails` (by hand, or
from a time-driven trigger under **Triggers**), sends those emails once sending
works again. Every failed send is logged under **Executions** with Resend's
status code. Resend's free plan allows 100 emails a day.

A payment is recorded only after Paystack confirms it, so an applicant cannot
mark themselves as paid. An admin still confirms the registration itself.
