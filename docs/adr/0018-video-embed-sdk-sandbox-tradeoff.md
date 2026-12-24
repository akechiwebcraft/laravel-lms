# 0018 — Provider SDKs for video embeds, and the `sandbox` attribute they cost

**Status:** Accepted · 2026-09-26

## Context

The video-lessons feature (FR: "Video Lessons in Courses") asked for resume-position and
auto-completion parity between an uploaded video and a pasted YouTube/Vimeo URL. Before
this work, `LearnerMediaItem` rendered every external embed through one hand-rolled
`<iframe src={media.embedUrl}>`, deliberately `sandbox`ed:

```
sandbox="allow-scripts allow-same-origin allow-presentation"
```

That sandbox is defence-in-depth against a hostile *URL*, not a hostile *provider* — the
threat it names in its own comment is "whatever someone with course-edit rights pastes
into the field", not YouTube or Vimeo themselves. A plain `<iframe>` has no way to ask a
video "where is playback right now" or learn "the learner just finished this" — those
facts only exist inside the provider's own player, reachable through its SDK
(`window.YT.Player`'s `onStateChange`, `player.vimeo.com`'s `Player.js` `timeupdate`/
`ended` events). Getting them means letting the SDK construct the iframe itself, in place
of the container div — which forfeits the hand-set `sandbox` attribute, since the SDK
does not accept one.

## Decision

Split embed rendering by whether the pasted URL parsed to a *known* provider with a
validated id (`packages/contracts`' `parseVideoUrl`):

- **YouTube (`provider: 'YOUTUBE'`, an 11-character video id) and Vimeo
  (`provider: 'VIMEO'`, a numeric id)** load the provider's own SDK
  (`YouTubeEmbedPlayer`/`VimeoEmbedPlayer` in
  `apps/web/src/app/(app)/learn/courses/[id]/course-player.tsx`, via the shared
  `loadScript()` cache) and construct a real player against `youtube.com`/
  `player.vimeo.com`. No `sandbox` attribute — the SDK owns the iframe.
- **Anything else that still parsed as embeddable** (`media.embedUrl` set but no
  recognised provider/id) keeps the original sandboxed `<iframe src=...>` — this is the
  one path left with no SDK to fall back to, so the original defence-in-depth stays in
  place for it.
- A direct video **file** URL (`.mp4`/`.webm`/`.ogv`) never goes through an iframe at
  all; it plays through the same native `<video>` element an upload does.

The Report-Only CSP's `script-src` was extended to allow `https://www.youtube.com
https://player.vimeo.com` so the SDK scripts load (`apps/web/next.config.mjs`) — this
directive is not yet enforced (see its own comment: nonce plumbing is pending), so this
is documentation of current behaviour, not a new enforcement gap.

## Why the trade is accepted

- **Only two specific, known, HTTPS-only origins gain iframe control this way** —
  `youtube.com` and `player.vimeo.com` — not "whatever URL someone with course-edit
  rights pastes." The unsandboxed path is reachable only when `parseVideoUrl` already
  recognised the URL as belonging to one of these two providers and extracted a
  strictly-shaped id (11 characters, numeric) from it; a raw pasted URL can never reach
  `YouTubeEmbedPlayer`/`VimeoEmbedPlayer` directly.
- **The sandbox was never the only control.** `content.media.update`/creation of an
  external video is already gated behind course-edit permissions (deny-by-default); the
  sandbox existed as a second layer against a *malicious or compromised* editor account
  or a copy-paste mistake landing an unexpected URL in the field. That risk is now
  bounded by provider-recognition instead: a non-YouTube, non-Vimeo URL — including one
  crafted to *look* like one but that fails `parseVideoUrl`'s id extraction — still gets
  the sandboxed fallback.
- **`allow-top-navigation` and `allow-popups` were never granted even in the sandboxed
  path**, so the specific harms the sandbox existed to prevent (the frame navigating the
  top-level window, or opening popups) were never something a legitimate YouTube/Vimeo
  player needed either — both providers' real players work entirely within
  `allow-scripts allow-same-origin allow-presentation`'s ordinary boundary, they just
  don't accept being told to.

## Consequences

**Accepted:** a YouTube or Vimeo embed's iframe is no longer sandboxed by this
application; its containment is whatever `youtube.com`/`player.vimeo.com` choose to run,
same as it would be on any other site embedding their player. If a future provider is
added to `parseVideoUrl`, it inherits this same reasoning and needs the same check —
does its SDK need iframe construction, and is its origin narrow and known — before being
added to the unsandboxed branch.

**Gained:** resume-on-return and auto-completion for embedded video, at parity with an
upload, verified live against the real SDKs (`apps/web/e2e/embed-players.spec.ts`) —
actual `youtube.com`/`player.vimeo.com` network calls in headless Chromium, not a
stubbed player, including the resume affordance driving the SDK's real `seekTo`/`play`.
