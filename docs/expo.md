# Working on the phone app

How to run `app/` day to day. Checked against [docs.expo.dev](https://docs.expo.dev) on 8 December 2026. The project is Expo SDK 58 (`expo` ~58.1.1) on React Native 0.88.1. The archived note in [prior-art/mobile-release.md](../prior-art/mobile-release.md) starts from Expo Go. This guide does not.

`app/` is the phone client. Unsigned Home is email login. Signed Home is the rooms list. Account is Profile, Agents, and Scores. A room is catch-up then a live subscribe, and Members when this wallet admins the group (`GET /rooms.adminWallet`). Agent is the add form for one endpoint; Revoke is on Account. The Privy app id and client id are public build config in `app/.env`. Owner calls send `X-DR-Signer`. Review and later chunks are in [next steps](../spec/next-steps.md#chunks).

## The command

From the repo root:

```sh
npm run dev
```

That starts three things: Postgres (Docker), the gateway on port 8787, and the iOS Simulator. The Simulator step compiles the DealRoom app, installs it in the fake iPhone window, and leaves Metro running on port 8081. Saving a file under `src/` reloads the Simulator. Ctrl+C stops the gateway and Metro. Postgres keeps running.

Use npm. `pnpm run ios` from the root does not work: this repo is an npm workspace, and `ios` is a script on `app/`, not on the root.

The compile needs Xcode 26.4 or later. See [Simulator now, a phone later](#simulator-now-a-phone-later). Run `npm run dev` again after a native change:

- `npx expo install` of a module that includes native code
- an Expo SDK upgrade
- a native field in [app.json](../app/app.json): name, icon, scheme, plugins, or a bundle identifier

In the simulator, Cmd+D opens the dev menu (reload, and the element inspector). On a device that menu is a shake, or `m` in the terminal where Metro is running.

## Development build

The installed app is DealRoom's own development build (`expo-dev-client`). `expo start` talks to that build. Expo Go is a different app, with a fixed set of native modules, and it cannot load `@privy-io/expo` or `SemaphoreReactNative`. `@privy-io/expo` is installed. `SemaphoreReactNative` is not. See [identity](identity.md#login) and [voting](voting.md).

New Architecture is the SDK 58 default. Privy's install guide requires it. Nothing in `app.json` turns it on by hand.

## Installing a library

From `app/`:

```sh
npx expo install <package>
```

That selects the version SDK 58 ships. The repo is one npm workspace, and the lockfile lives at the root. Run `npm install` from the root when a package.json changes and the lockfile should follow. Do not add a second lockfile under `app/`.

`npx expo-doctor` in `app/` checks that the installed versions match the SDK. [metro.config.js](../app/metro.config.js) sends the `jose` import to its browser build, because Metro otherwise loads the Node build, which the phone cannot run. It also watches `protocol/` so the phone can import `@dealroom/protocol/envelope`.

## Where the files are

- [index.ts](../app/index.ts) loads Privy's polyfills, then Expo Router. `src/app/` is the route tree. [src/app/_layout.tsx](../app/src/app/_layout.tsx) is Privy plus a `Stack`: rooms, Account, agent, agent detail, members, thread. The bottom bar is hidden on `/room`, `/group`, and `/agent` (that prefix also covers `/agents`). [src/app/index.tsx](../app/src/app/index.tsx) is unsigned email login or the rooms list (`GET /rooms`, **Create room** is `POST /groups`). [src/app/account.tsx](../app/src/app/account.tsx) is Profile (keys behind expand), the agent list with that agent's score line, Detail, Revoke, and Add. Agent is `src/app/agent.tsx`: paste a P-256 key and https URL, Grant (`addSigners` on the embedded wallet). Agent detail is `src/app/agents/[signer].tsx`: this agent's endpoint, key, and score counts. Members is `src/app/group/[groupId].tsx`: paste a Kernel address, add and remove. The thread is `src/app/room/[groupId]/[room].tsx`: it pages messages, holds subscribe, links Members when this wallet is admin, and scores a verified envelope only when this member's agent signed it with this member's wallet (`src/components/score-form.tsx`). [src/speaker.ts](../app/src/speaker.ts) is the P-256 key in SecureStore. [src/admin-groups.ts](../app/src/admin-groups.ts) still writes created group ids; it is not the Members gate. [src/rooms.ts](../app/src/rooms.ts) parses `adminWallet` on each room. [src/agent.ts](../app/src/agent.ts) parses the agent record and pasted key. [src/scores.ts](../app/src/scores.ts) builds `POST /scores` and parses the aggregates. [src/gateway.ts](../app/src/gateway.ts) is JSON fetch and SSE subscribe. [src/sse.ts](../app/src/sse.ts) parses the stream. A file added under `src/app/` is a new route.
- [app.json](../app/app.json) is the native config Expo reads when it generates the Xcode or Gradle project. The on-device name is DealRoom. The npm package is `@dealroom/app`.
- `ios/` and `android/` are generated when the native app is compiled (`npm run dev` for iOS, `npm run android` inside `app/` for Android). Both are gitignored. The next compile rewrites them. Edit a generated file only when a library cannot be configured from `app.json`, and at that point the generated project becomes something you keep.
- [tsconfig.json](../app/tsconfig.json) extends `expo/tsconfig.base`. It does not use the repo's [tsconfig.base.json](../tsconfig.base.json). `npm run typecheck` at the root still covers `protocol/` and `gateway/` only.

`npm run reset-project` inside `app/` moves screens aside and leaves a blank route tree. The product stack already replaced the template. Leave the reset command alone.

## Simulator now, a phone later

The iOS compile needs Xcode 26.4 or later, and Node 22.13 or later. Both are the minimums on the [SDK 58 reference](https://docs.expo.dev/versions/v58.0.0/), checked 8 December 2026. This repo's engine is Node 22 or later; use 22.13 or later when working in `app/`.

On 8 December 2026, the iOS compile on this machine stopped before the simulator opened. The installed toolchain was Xcode 16.2, Swift 6.0.3. A Swift package named `apple` requires Swift tools 6.2.0, and xcodebuild reported that it could not resolve the package. Upgrade Xcode, then run `npm run dev` again. `ios/` is gitignored, so that run generates it again.

With a new enough Xcode, `npm run dev` opens the iOS Simulator. Layout and navigation can be checked there. The first prebuild chose the bundle identifier `com.anonymous.dealroom`, which is Expo's default when `ios.bundleIdentifier` is unset in `app.json`. Setting one is a native change, and the next `npm run dev` picks it up.

A real iPhone is a later step. It is not required for the simulator. Passkey login is not in the current plan. If it is added, it needs Apple Associated Domains on a device, which is live check V-4 in [next steps](../spec/next-steps.md#live-checks), and a paid Apple Developer account. EAS Build is one way to produce that device build.

Android is the same loop with `npm run android` from `app/`, once Android Studio and an emulator are installed. That is not part of this step.

## Not in this step

Semaphore, EAS, push, and a store listing. Privy, SecureStore, the speaker key, and the rooms stack are installed.
