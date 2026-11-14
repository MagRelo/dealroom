# Mobile development and publishing

Written for someone who has shipped web apps but not a native phone app. This is a process guide, not an implementation. Research date: 13 November 2026, with the XMTP native-module requirement rechecked on 14 November 2026. Fees, store rules, and Expo commands below were checked against official docs on those dates and are linked. Anything not confirmed is marked **unverified**.

The recommended stack is **Expo** on React Native. Day-to-day work feels close to a TypeScript web app. Expo's cloud builds (EAS / Expo Build) handle signing and store upload, so you do not need a Mac for most of the pipeline.

## Stack

- **Expo** on **React Native**, with **TypeScript**.
- **Expo Router** for file-based routing, similar in spirit to Next.js. The official default `create-expo-app` template includes Expo CLI, Expo Router, and TypeScript ([create-expo-app](https://docs.expo.dev/more/create-expo/)).
- Start a project with `npx create-expo-app@latest`. As of this writing, Expo's own page notes a **SDK 58 transition**: `create-expo-app@latest` without `--template` creates an SDK 57 project; use `--template default@sdk-58` if you want SDK 58. Recheck that page when you scaffold, because the default will move.

Backend work in this product is unchanged: the first-party agent stays on our server, talking on the [XMTP](transport.md) installation the user authorized. This document is only about the phone app.

## Development loop

For UI-only work you can start with Expo Go, which is the closest thing to a local web dev server:

```sh
npx expo start
```

Scan the QR code with the Expo Go app on a phone. JavaScript and TypeScript changes hot-reload, like a web refresh.

That is **not** enough once you need native modules this product actually uses, especially **passkeys**, **push notifications**, and **XMTP**. Expo Go ships a fixed set of native libraries. Official XMTP docs are explicit: `@xmtp/react-native-sdk` needs an [Expo development build](https://docs.expo.dev/develop/development-builds/introduction/) or a prebuilt native project; **Expo Go cannot load the package**. Hermes and the New Architecture are required, and Expo development builds on iOS have a floor of iOS 16.4. Rebuild the native client when the XMTP native dependency changes; an over-the-air JavaScript update cannot add it. Official: [React Native and Expo](https://xmtp.org/get-started/react-native/).

A development build is your own copy of the Expo Go sandbox, compiled with `expo-dev-client` plus the native modules you add. Official Expo docs also note that remote push via `expo-notifications` is unavailable in Expo Go on Android from SDK 53; a development build is required ([expo-notifications](https://docs.expo.dev/versions/latest/sdk/notifications/)).

After the development build is installed, you still run `npx expo start` and get the same hot reload for JavaScript. You only rebuild the native binary when you add a native library, change `app.json` / `app.config`, or upgrade the Expo SDK.

### Do you need a Mac?

Not for most work, if you use Expo's cloud builds. [Expo Build](https://docs.expo.dev/develop/development-builds/introduction/) compiles Android and iOS on Expo's servers and can trigger **iOS device** builds from Windows or Linux. EAS can also manage signing certificates for you ([EAS Build](https://docs.expo.dev/build/introduction/), [Create your first build](https://docs.expo.dev/build/setup/)).

Caveats:

- **iOS Simulator** exists only on macOS. You can develop and test on a physical iPhone instead.
- Cloud builds that install on a real iPhone require a **paid Apple Developer account** for signing. (Expo also documents a local-on-Mac path that can install a development build on an iPhone without a paid account, but that is not the cloud path.)
- `eas submit` can upload iOS binaries from any OS, including Windows and Linux ([Submit to app stores](https://docs.expo.dev/deploy/submit-to-app-stores/)).

A typical first development build:

```sh
npm install --global eas-cli && eas login
npx expo install expo-dev-client
eas build --platform ios --profile development
eas build --platform android --profile development
```

Then install the build (QR code, Expo dashboard, or Expo Orbit) and run `npx expo start`.

## Accounts and fees

Checked 13 November 2026. Amounts can vary by region where a vendor says so. Taxes may apply.

| Account | Official fee | Notes and source |
| --- | --- | --- |
| [Apple Developer Program](https://developer.apple.com/programs/enroll/) | **99 USD per membership year** | Needed for TestFlight and the App Store, and for signed iOS device cloud builds. "Prices may vary by region and are listed in local currency during the enrollment process." Also stated on [Membership details](https://developer.apple.com/programs/whats-included/) and [Program enrollment](https://developer.apple.com/help/account/membership/program-enrollment/). |
| [Google Play Console](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en) | **US$25 one-time registration fee** | Paid at signup. Prepaid cards are not accepted. There is no annual registration renewal in the official signup docs we opened. |

### Apple: individual vs organization

You can enroll as an individual or as an organization. A **company / organization** enrollment requires a [D-U-N-S Number](https://developer.apple.com/help/account/membership/D-U-N-S/) (not required for government entities, and not required if you enroll as an individual). Official wait: allow **up to 5 business days** to receive a new number from Dun & Bradstreet, then **up to 2 business days** for Apple to receive it, after which you may enroll. Additional Apple identity checks for organizations (legal entity, binding authority, work email and website) can add more time; that extra review duration is **unverified**.

This product includes a **passkey smart wallet**. Apple's [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) (last updated 16 October 2026), guideline **3.1.5(i)**, say: "Wallets: Apps may facilitate virtual currency storage, **provided they are offered by developers enrolled as an organization.**" Guideline **5.1.1(ix)** also says apps in highly regulated fields, including crypto exchanges, or that require sensitive user information, should be submitted by a legal entity, not an individual. Plan to enroll as an **organization** unless App Review tells us otherwise. Whether Review will treat this exact app as "virtual currency storage" is **unverified** until we submit, but 3.1.5(i) is the rule to design around.

### Google Play: the 12 testers / 14 days rule

This is real, but it is **not** a demo blocker.

Official page: [App testing requirements for new personal developer accounts](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en).

- It applies to **personal** developer accounts created **after 13 November 2023**.
- Before those accounts can ship to **production** (or use pre-registration), they must run a **closed** test with a **minimum of 12 testers opted in continuously for at least 14 days**, then apply for production access. Testers who opt out and back in restart their 14 days. **Internal testing does not count** toward this requirement.
- The same help page and [Set up an open, closed, or internal test](https://support.google.com/googleplay/android-developer/answer/9845334?hl=en) describe **internal testing** as a separate track: up to **100** testers, can start **before** app setup is complete, and first-time uploads are available to internal testers immediately (a temporary name and listing may show for up to 48 hours). The first test *link* can still take several hours to appear.

An **organization** Play account is outside the wording of that 12/14 article. Do not assume it is exempt or covered; check the Dashboard in the account you actually create (**unverified** for org accounts).

## Passkeys and domain association files

Your domain must prove it belongs with the app. This is ordinary HTTPS hosting, close to serving a well-known file for a web integration.

**iOS.** Host an `apple-app-site-association` file (no file extension) at:

```text
https://<fully qualified domain>/.well-known/apple-app-site-association
```

It must be `https://`, with a valid certificate and **no redirects**. Include a `webcredentials` entry listing the app ID as `<Team ID>.<Bundle Identifier>`. The app needs the Associated Domains entitlement, in the form `webcredentials:<domain>`. Official source: [Supporting associated domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains). Also see [Supporting passkeys](https://developer.apple.com/documentation/authenticationservices/supporting-passkeys). Apple's CDN fetches the file (they say within 24 hours); devices check for updates about once a week after install, so a typo can look like "it doesn't work" for a while.

**Android.** Host Digital Asset Links at:

```text
https://<domain>/.well-known/assetlinks.json
```

The response must be HTTP 200, `Content-Type: application/json`, and must not redirect. Official source: [Credential Manager prerequisites](https://developer.android.com/identity/credential-manager/prerequisites). For passkeys, Digital Asset Links are **required**. The file lists the Android package name and the SHA-256 fingerprints of the **signing** certificates (debug and Play/upload keys are often both needed; exact fingerprints depend on how we sign).

In Expo, associated domains and package / bundle IDs are set in the app config so a cloud build can apply them without opening Xcode. The exact Expo config keys should be taken from current Expo docs when we implement this (**unverified** here as a copy-pasted snippet).

## Builds, TestFlight, Play, and updates

Current Expo docs brand the services as Expo Build, Expo Submit, and Expo Update. The CLI commands are still `eas …`. Official: [EAS Build](https://docs.expo.dev/build/introduction/), [Submit to app stores](https://docs.expo.dev/deploy/submit-to-app-stores/), [Expo Update](https://docs.expo.dev/eas-update/introduction/).

```sh
# signed store binaries (cloud)
eas build --platform all          # or --platform ios / --platform android

# upload
eas submit --platform ios         # App Store Connect → TestFlight after processing
eas submit --platform android     # Google Play; for a brand-new app the default is the internal testing track
```

- **iOS.** `eas submit` can create the App Store Connect app if it does not exist. The `.ipa` becomes available in **TestFlight** after processing. Expo's submit guide says this is usually 10–15 minutes; treat that timing as Expo's figure, not an Apple SLA (**unverified** as an official duration). A TestFlight build is **not** automatically on the public App Store; you later complete metadata and submit for App Review.
- **TestFlight testers.** [Internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/): up to **100** App Store Connect users on your team. [External testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/): up to **10,000**, and [TestFlight App Review](https://developer.apple.com/help/glossary/testflight-app-review/) is required for the **first build of a version** (later builds of that version may not need a full review). For a private demo, stay on **internal** TestFlight and you do not need public App Review.
- **Android.** For a brand-new app, default `eas submit` creates the first release on the **internal testing** track, even before the store listing is finished ([Submit to app stores](https://docs.expo.dev/deploy/submit-to-app-stores/)). Promote later only when you want closed testing or production.

### Over-the-air updates

JavaScript, styling, and images can ship **over the air** with Expo Update, without a store review:

```sh
npx expo install expo-updates
eas update:configure
# after a binary that already includes expo-updates
eas update --channel production --message "Fix login button alignment"
```

Official guidance: this is for JS-side fixes, copy, and layout. It is **not** for native code changes, new native dependencies, app permission changes, or an Expo SDK upgrade. Those need a new `eas build` and another store submission ([Expo Update](https://docs.expo.dev/eas-update/introduction/)).

Guideline 2.5.2 still applies: the app may not download code that introduces or changes features in a way that hides them from review. Keep OTA updates inside what Review already saw, and do not use them to sneak in new native capabilities. How strictly that is applied in practice is **unverified**.

## Push notifications

You need credentials on both platforms, then you can send through Expo or go direct.

- **Apple:** an APNs key (Apple Push key) in the developer account.
- **Android:** an FCM HTTP v1 service account key ([Obtain Google service account keys using FCM V1](https://docs.expo.dev/push-notifications/fcm-credentials/)).

[Expo push notifications setup](https://docs.expo.dev/push-notifications/push-notifications-setup/) walks through `expo-notifications` plus those credentials. The [Expo Push Service](https://docs.expo.dev/push-notifications/sending-notifications/) accepts an Expo push token and talks to APNs and FCM for you. You can instead send directly with native device tokens ([custom FCM and APNs](https://docs.expo.dev/push-notifications/sending-notifications-custom/)); Expo does not lock you in.

For this product, message notifications should go through **XMTP's built-in push** (the backend talks to APNs or FCM; the SDK's `enableNotifications` registers the device). Official: [Push notifications](https://xmtp.org/sdk/push-notifications/). The payload is a sync hint, not the message body. Whether we also use Expo's service for non-message alerts, and how we render a preview in a React Native iOS notification extension, are [open questions](open-questions.md#still-open-xmtp-backend-transition-and-push).

This product already uses push for feedback and out-of-scope approvals ([opportunity-discovery.md](opportunity-discovery.md), [transport.md](transport.md)). Notification *previews* and encryption remain an [open question](open-questions.md).

## Store policy, privacy policy, and data-use forms

### Apple crypto and payments

Source: [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/), last updated 16 October 2026.

- **3.1.5(i) Wallets.** Virtual currency storage is allowed if the developer is enrolled as an **organization** (see Accounts above).
- **3.1.1 In-App Purchase.** If you unlock features or functionality inside the app (subscriptions, premium content, in-game currency, and so on) you must use in-app purchase. Apps may not use their own mechanisms to unlock content or functionality, "such as license keys, augmented reality markers, QR codes, **cryptocurrencies and cryptocurrency wallets**, etc." In plain terms: do **not** sell digital goods or unlock app features with crypto in order to avoid IAP.
- **3.1.5** also restricts on-device mining, unlicensed exchanges, and paying users in crypto for tasks such as downloads or social posts.
- On-chain play, referrals, and assurance pledges in this spec are user-to-protocol actions, not an in-app catalog of digital goods. That reading is ours; it is **unverified** until App Review sees the app. Do not add paid digital unlocks billed in USDC or similar.

### Privacy policy and nutrition-style disclosures

These are required for a **public** store listing. Prepare them early even if the demo stays on internal tracks.

- **Apple:** a publicly accessible [privacy policy URL is required](https://developer.apple.com/app-store/app-privacy-details/) in App Store Connect (and [guideline 5.1.1(i)](https://developer.apple.com/app-store/review/guidelines/) also requires the policy to be easily accessible inside the app). You must also enter [App Privacy details](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/) (the "privacy nutrition label" on the product page).
- **Google Play:** you must [provide a privacy policy and complete the Data safety form](https://support.google.com/googleplay/android-developer/answer/10787469) for the public Data safety section. Official testing docs also say apps that are **only** on the **internal** testing track "are exempt from inclusion in Google Play's Data safety section" and "might not be subject to standard Play policy or security reviews" ([internal testing](https://support.google.com/googleplay/android-developer/answer/9845334?hl=en)). Do not treat that exemption as permission to skip a policy if you later go public.

## Demo path (no public review)

For a first demo, do **not** submit to the public App Store or Play production. Use:

- **TestFlight internal testers** (up to 100 people who are App Store Connect users on the team). No public App Review. TestFlight App Review starts if you invite **external** testers.
- **Play internal testing** (up to 100 testers by email). No 12-tester / 14-day closed test. That closed test is only the gate to **production** for affected personal accounts.

### Checklist

1. Scaffold with Expo (`create-expo-app`, TypeScript, Expo Router) and develop UI with `npx expo start`.
2. Add `expo-dev-client` and run `eas build --profile development` before wiring passkeys or push.
3. Enroll in the **Apple Developer Program** (plan on an **organization** enrollment and a D-U-N-S Number because of guideline 3.1.5(i)).
4. Register a **Play Console** account (US$25) and complete identity verification.
5. Reserve the iOS bundle ID and Android package name; host `apple-app-site-association` and `assetlinks.json` on the passkey domain (HTTPS, no redirects).
6. Create APNs and FCM credentials; hook up Expo Push or a direct integration.
7. Draft a privacy policy URL (needed for a public listing; worth having for testers too).
8. `eas build` production/preview binaries, then `eas submit` to TestFlight and to Play's internal track.
9. Invite internal testers only. Keep the app off the public stores.
10. Use `eas update` for JavaScript-only fixes after the first binary is installed.

### Rough timeline

These are planning ranges, not promises.

| Step | What official docs actually say | Planning note |
| --- | --- | --- |
| Apple individual enrollment after payment | Fee and agreement are documented; no official "hours until active" figure | **Unverified** duration |
| D-U-N-S Number | Up to 5 business days, then up to 2 business days for Apple to receive it | Then organization enrollment review, duration **unverified** |
| Play signup | US$25 one-time; identity verification required | Verification duration **unverified** |
| First EAS cloud build | Cloud compilation; time depends on queue | Often on the order of tens of minutes in practice; **unverified** as a guarantee |
| Play internal testers | First-time uploads available immediately; first test link can take several hours | Fits a same-day demo if accounts are already approved |
| TestFlight processing | Expo cites about 10–15 minutes | Not an Apple SLA; **unverified** officially |
| Public App Store review | Apple reviews "as soon as we can"; complex apps may take longer ([guidelines, After You Submit](https://developer.apple.com/app-store/review/guidelines/)) | Typical wall-clock time is **unverified**. Do not plan a public launch date on folklore |
| Play production (personal account after 13 Nov 2023) | 12 testers opted in continuously for 14 days, then apply | Budget **at least two weeks** after testers are opted in, plus Google's review of the application |

If Apple organization verification or Play identity checks are still pending, that — not the build — is usually the long pole.

## What this does not cover

Choosing a wallet SDK, exact passkey UX on iOS and Android, and store-review outcomes for this product remain in [permissions.md](permissions.md), [onboarding.md](onboarding.md), and [open-questions.md](open-questions.md). This page is how to build and get a binary onto testers' phones.
