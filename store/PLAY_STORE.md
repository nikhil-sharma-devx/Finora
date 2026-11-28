# Finora: Google Play submission kit

Everything needed to fill in Play Console. Text fields are within Google's character limits.

## Store listing

**App name** (30/30): `Finora: Expense & Card Tracker`

**Short description** (79/80):
`Track spending, bank balances & credit card bills. Budgets, reminders and sync.`

**Full description:**
```
Finora is a simple, private money tracker for your expenses, bank accounts and credit cards.

TRACK EVERY RUPEE
• Add expenses and income in seconds, with categories and notes
• See where your money went each month, by category
• Works fully offline – no account needed

BANK ACCOUNTS, CARDS AND CASH
• Add your bank accounts, credit cards, cash and wallets
• See each balance and your net worth at a glance
• Record transfers between accounts, like ATM withdrawals or paying a card bill

CREDIT CARD BILLS, SORTED
• Set each card's bill generation date and payment due date
• See the bill amount, what you've paid and what's left
• Enter the exact amount from your bank statement, including minimum due
• Mark a bill as paid from any account
• Get reminders 3 days before and on the due date
• See your credit limit, available credit and past bills

IMPORT BANK STATEMENTS
• Import CSV and Excel statements from SBI, HDFC, ICICI, Axis, Kotak, Paytm and most other banks
• Statements are read on your phone – the file is never uploaded
• Duplicates are skipped automatically, and card payments aren't counted as spending twice

BUDGETS AND REPORTS
• Set monthly budgets overall or per category
• Get alerts at 80% and when you go over
• Yearly reports: month-by-month income vs spending, savings rate and top categories

YOUR DATA, YOUR CONTROL
• No ads, no trackers, and we never sell your data
• Finora never asks for full card numbers, CVV, PIN or bank logins
• Optional sign-in (Google or email) to back up and sync across phones
• Export everything to CSV any time, and delete your account in the app
```

**Category:** Finance  **Tags:** Budget, Expense tracker, Personal finance
**Contact email:** n.sharma11072003@gmail.com
**Privacy policy URL:** https://finora-app.expo.app/privacy.html

**Graphics** (in this folder):
- App icon 512×512: `play-icon-512.png`
- Feature graphic 1024×500: `feature-graphic-1024x500.png`
- Phone screenshots: **take at least 2 (ideally 4–8) on your phone** (Home, Accounts, a card's bill screen, Budgets, Reports). 9:16, at least 1080px on the short side looks best.

## App content declarations

| Section | Answer |
|---|---|
| Privacy policy | https://finora-app.expo.app/privacy.html |
| Ads | No, the app contains no ads |
| App access | All functionality is available without special access (sign-in is optional; reviewers can use guest mode) |
| Content rating | Questionnaire category "Utility, Productivity, Communication or Other"; answer **No** to all content questions (no violence, sexual content, profanity, drugs, gambling, user-to-user communication, location sharing, or digital purchases yet) |
| Target audience | 18 and over |
| News app | No |
| Government app | No |
| Financial features | Select **"Money management / budgeting / personal finance tracking"** only. Finora gives no loans, credit, payments, banking, crypto or trading |
| Health | No |
| Data deletion | In-app: Settings → Manage account → Delete my account. Web: https://finora-app.expo.app/delete-account.html |

## Data safety form

**Does your app collect or share any of the required user data types?** Yes (only when the user signs in; guest data never leaves the phone).
**Is all collected data encrypted in transit?** Yes.
**Do you provide a way for users to request deletion?** Yes (in-app and web link above).

| Data type | Collected | Shared | Optional? | Purpose |
|---|---|---|---|---|
| Personal info → Email address | Yes | No | Optional (only with an account) | Account management |
| Personal info → User IDs | Yes | No | Optional | Account management |
| Financial info → Purchase history / Other financial info (transactions, account names, last 4 digits, balances, card bills, budgets, loans, goals) | Yes | No | Optional (cloud sync) | App functionality |
| Audio → Voice or sound recordings (voice entry clips) | Yes, **processed ephemerally** (sent to Gemini via our server, not stored) | No | Optional | App functionality |
| App activity → Other user-generated content (questions typed to the assistant; names of people you split bills with) | Yes (questions processed ephemerally; names synced when signed in) | No | Optional | App functionality |
| Personal info → Other info (the user's own Gemini API key, if they add one; validated with Google, stored encrypted in Supabase Vault, used only for their AI requests, deleted on removal or account deletion; only its last 4 characters are readable by the app) | Yes | No | Optional | App functionality |
| Device or other IDs (push notification token and a random per-install ID, for the daily summary) | Yes | No | Optional (only when the signed-in user turns on the daily summary) | App functionality |

Push notes: the time zone and chosen summary time are stored with the device ID (not location). The summary's text is delivered via Expo's push service and Firebase Cloud Messaging, which act as **service providers** (not "sharing" under Play's definition). Tokens are deleted on turning the summary off, on sign-out, and on account deletion.
| Files and docs | No: statement files are processed on device; only a masked 25-row sample is sent, with consent, to identify columns | | | |

"Shared" means given to a third party for its own use. Supabase and Google process data **on Finora's behalf** as service providers, which Play does not count as sharing.

No location, contacts, SMS, call logs, photos, analytics or crash data are collected. The camera is not used; the microphone is used only on a direct tap (voice entry).

**Permissions to expect in the review:** microphone (voice entry), notifications (reminders), biometrics (app lock), internet. Storage, exact-alarm and overlay permissions are explicitly removed.

## Release checklist

1. Create a Google Play developer account (one-time US$25, identity verification).
1b. For the daily-summary push on Android: create a Firebase project, add the Android app `app.finora.android`, download `google-services.json`, and upload the FCM V1 service-account key in EAS credentials (exact steps in the push feature's notes).
2. Create the app: name above, default language English (India), App, Free.
3. Fill in **App content** using the tables above.
4. **Closed testing first.** New personal developer accounts must run a closed test with at least **12 testers for 14 consecutive days** before Production access is granted. Upload the `.aab` there, invite testers by email, and collect feedback.
5. Apply for Production, upload the same (or newer) `.aab`, roll out.

## Before you publish: production settings

- **Gemini paid tier:** on the free tier Google may use API inputs to improve its products. Enable billing on the Google Cloud project that owns the Gemini key before public launch (usage cost is tiny: a few hundred tokens per detection).
- **Supabase plan:** the free tier pauses projects after a week of inactivity. Use the Pro plan for a public app.
- **Email sending:** Gmail SMTP is limited to roughly 500 emails a day. Move to a transactional email provider (e.g. Resend, Postmark) as users grow.
- **Android package name** `app.finora.android` is permanent once uploaded. Change it in `app.json` now if you prefer another.
