# Khayal API

[![CI](https://github.com/aksaN000/khayal-server/actions/workflows/ci.yml/badge.svg)](https://github.com/aksaN000/khayal-server/actions/workflows/ci.yml) [![Integration tests](https://github.com/aksaN000/khayal-server/actions/workflows/integration.yml/badge.svg)](https://github.com/aksaN000/khayal-server/actions/workflows/integration.yml)

The REST API behind [Khayal](https://khayal-art.vercel.app), a home for Bangladeshi artists: profiles, posts, follows, private messages, online shows, numbered editions and orders, and Rubai, an AI guide to the site.

**Live site:** https://khayal-art.vercel.app

**Live API:** https://khayal-art-api.vercel.app

**Site repository:** https://github.com/aksaN000/khayal-client

## Stack

Node 20+, Express 5, TypeScript, the native MongoDB driver (Atlas, with Vector Search), Zod, Stripe, Google Gemini, deployed on Vercel.

## Layout

Each feature is a module with the same files, so finding code is predictable:

```
server.ts                 starts the app locally (Vercel imports src/app.ts)
src/app.ts                middleware and route mounting
src/config/               env, database connection and indexes
src/middleware/           verifyToken, verifyUser, verifySeller, verifyAdmin, validateRequest, publicCache, errorHandler
src/module/<name>/        model.ts, controller.ts, route.ts, validation.ts, service.ts when needed
src/utils/                AppError, sendResponse, rate limit, privacy (blocks), artist identity, demo accounts
src/seed/                 sample data (catalogue, studios, artists, posts, orders, shows, conversations)
tests/                    end-to-end suites, one per area
```

Every response has the shape `{ success, message, data }`. Errors go through one handler, so Zod failures come back as 400 with a readable message.

## Modules

| Module | Mounted at | What it does |
| --- | --- | --- |
| user | `/users` | profile, settings, people directory, blocking, data export, account erase |
| follow | `/follows` | follow, followers and following lists (respecting privacy), personalised suggestions |
| post | `/posts` | posts with kinds, the Following feed and the Discover feed ordered by taste |
| comment, appreciation | `/comments`, `/appreciations` | threads and appreciations on posts and works |
| message | `/messages` | private conversations: replies, reactions, photos, edit and unsend, typing, pin, mute and archive |
| studio | `/studios` | studios as accounts: teams, roles, invitations, handing over |
| realtime | `/realtime` | short-lived Ably tokens for live updates |
| listing | `/listings` | works and editions, review by admins, similar works, credits, the colour field, the work of the week |
| category | `/categories` | categories, including ones artists suggest |
| order, payment | `/orders`, `/payments` | checkout, holds, shipping, delivery, refunds, problem reports, Stripe |
| review | `/reviews` | reviews from people who received a work |
| sellerApplication | `/seller-applications` | artist verification and shop applications |
| show | `/shows` | shows online and in person, proposals from artists and studios, opening-day reminders |
| rubai | `/rubai` | the assistant, description drafts and alt text |
| notification, report, contact, wishlist, analytics, upload | | the rest of the site |
| maintenance | `/maintenance` | the daily job, including the nightly reset of the demo accounts |

## Authentication

Sign-in lives in the site (Better Auth). The site issues a short-lived JWT (15 minutes) and the API verifies it against the site's public keys at `/api/auth/jwks`, so the API never sees passwords. Roles are `user`, `seller` and `admin`. Being a verified artist (`artistVerified`) is separate from having a shop (`role: seller` with an approved application).

Two server-to-server calls use shared secrets, never user tokens:
- `GET /maintenance/daily` and `GET /orders/jobs/run` need `Authorization: Bearer CRON_SECRET`.
- `POST /users/:id/erase` needs the `x-internal-secret` header. The site calls it from Better Auth's `beforeDelete` hook when someone closes their account. It refuses admins, open shops and orders still in progress. Otherwise it removes the person's posts, comments, appreciations, follows, conversations and notifications, recounts what they touched, and keeps orders for the artist without the buyer's name or address.

## Design notes

**Messages.** Each conversation keeps a running sequence number, and every message stores its `seq`. The site polls `GET /messages/:id?after=<seq>` every few seconds while a thread is open, so nothing is missed or shown twice. Each send carries a `clientId`, and a unique index on `(senderId, clientId)` makes retries safe. Each participant stores `lastReadSeq`, which gives unread counts and "Seen" without extra writes.
- Who can start a conversation follows the recipient's "Who can message me" setting (everyone, people they follow, no one), except that asking an artist about one of their own works is always allowed.
- Blocks stop messages both ways.
- The shared demo accounts can only talk to the sample artists.
- **Live pings:** `GET /realtime/token` signs a one-hour Ably token request for the signed-in person that can only subscribe to `user:<id>`. After a message, a read receipt or a notification, the API publishes a tiny `update` event (`{ kind, conversationId }`) to the people concerned (for a studio, its members whose role covers it) over Ably's REST API with `clientType=server`. REST stays the source of truth; clients fetch the change and keep polling as a fallback. Set `ABLY_API_KEY` to enable it; without it everything still works by polling.

**Studios.** A studio is a `user` document with `kind: "studio"`, an `ownerId`, `members` and its own `roles` (a name, a list of rights and whether the role shows on the studio page). The `actAs(right)` middleware reads `x-act-as`, checks the person's access with `accessOf` and swaps `req.user` for the studio, keeping `actingFor` (who, and with which rights). Studio accounts cannot sign in themselves. Notifications to a studio fan out to the members whose role covers that kind of notification, with links pointing at the studio's dashboard; the person who acted is left out.
- People with the team right hand out only rights their own role has, never change their own role or place, and cannot remove or edit someone whose role has rights they lack. Only the owner changes everything.
- Removing or leaving withdraws the invitations that person sent, and an invitation is accepted only while its sender can still bring people in.
- Sales figures (`/analytics/seller`) need the orders right; other roles get a studio home that lists what their role covers.
- Blocks follow the person: someone blocked cannot comment or message as a studio they belong to.
- A suspended studio can be viewed and left, but not changed.

**More on messages.** Edits, reactions and unsends set `updatedAt`, and `GET /messages/:id?after=<seq>&since=<time>` returns new messages plus older ones that changed, so every open thread stays current. The client keeps its `after` at the last number it has without a gap, because a number is handed out a moment before its message is saved, and polls one request at a time. A thread counts as read only when it is on screen (`seen=0` from a hidden tab or a window that does not fit), and reading the latest page reads up to the conversation's last number, so a send that failed after taking a number never leaves it unread. Edits and unsends also update replies that quote the message, reactions are swapped in one atomic update, and after a block nothing new (edits, reactions, typing) reaches the other side; unsending is still allowed. Photos are only accepted from Khayal's own uploads. Pin, mute and archive are stored per participant; muted conversations do not count toward the header badge, and a new message brings an archived one back. Read receipts are shown only when both sides allow them.

**Custom pieces.** Artists approved to sell (under their own name or a studio) can be open for custom pieces. A request (`commission: true` on the first message) gets past "Who can message me". The finished piece is offered from the conversation (`POST /messages/:id/offer`), which creates a work with status `reserved` and `customFor` set: public lists only ever show approved works, sold lists skip anything with `customFor`, and only that person and the seller's side can open it. Checkout accepts it only from that person; a cancelled order puts it back to `reserved`. Custom pieces never appear in feeds, profile credits, shows, wishlists or Rubai, cannot be approved for the public, and sending the same offer twice (same `clientId`) returns the first one. Unsending the offer message withdraws the piece if nobody has started paying.

**Cancelled orders.** A cancellation relists the work first and then asks the payment provider for the refund. If the refund fails the order stays cancelled and paid, which puts it in the admin's order badge and the overview's "Refunds to finish" to refund by hand. Print numbers never repeat: a cancelled order's number goes back on `editionFree` and is given out first, and stock comes back even while the work is being reviewed again. Shipping needs one to three photos of the packed parcel (`parcelPhotos`). An admin refund tells both sides, and a refund given while a problem report is open is recorded as the decision on it.

**Moderation.** Reports cover posts, comments, profiles, works, private messages (only someone the message was sent to can report it, and the report keeps what it said) and public collections. When a member wrote it for a studio, the report records the writer and a ban reaches them, not the studio. Hiding returns 409 if nothing changed; a hidden work remembers its earlier status (`hiddenFrom`), a hidden collection stays private (`adminHidden`), and `PATCH /reports/:id/restore` puts content back. Admins take a live work down with a reason (the review path), rather than deleting it. Reviews by a suspended person leave public lists (`reviewerBanned`), and people are told when the team hides or removes their review or comment.

**Team tools.** `PATCH /users/:id/artist` verifies someone or removes the tick with a reason; `PATCH /users/:id/promote` opens a shop; `PATCH /users/:id/shop` closes one once no order is still open, taking its works off view until it reopens. `GET /users?group=` finds explorers, artists, shops, studios or admins. For a studio whose owner cannot act (suspended, say), `GET /studios/:id/people` and `POST /studios/:id/owner` let the team hand it to a member who can sign in; the old owner keeps every right. Every admin action that changes something is recorded by the `audited()` middleware in `auditLog` (who, what, when, the reason or amount) and listed at `GET /audit`. The footer's letters sign-up is stored in `newsletter` (`POST /newsletter`, one row per address; admins list, search and remove at `GET /newsletter`); closing an account removes the address and the data download includes it. Admin lists step back to the last page when the one asked for has emptied (`settledPage`).

**Demo and Live.** One admin switch (Dashboard > Overview, or `PATCH /site`) moves the whole site between Demo and Live, stored in `meta` as `site-mode`. Live hides every sample account (the `@sample.khayal.art` accounts and the three demo accounts) with the site's own suspension rules, so their works, posts, comments, profiles and studio pages disappear everywhere, including Rubai's search; it also unpublishes sample shows and hides sample reviews. Everything it hides carries `sampleHidden`, so switching back restores exactly that and never an account an admin suspended for real. Records sample accounts created after seeding (a visitor's demo order, application or report) are marked `sampleRecord` so admin numbers leave them out too, and order protection skips sample orders, so they are exactly as they were when Demo comes back. In Live the nightly sample upkeep pauses, admin lists and numbers count only real records (`realOnly()`), demo sign-ins are refused, and Rubai's guide drops its lines about samples. `GET /site` also says whether payments use test keys, which follows the Stripe key itself. A fresh seed re-hides sample content if the site is live.

**Demo accounts.** The three demo accounts are shared by every visitor. Seeding saves a snapshot of everything they and their studios can change (`demoSnapshots`). Each night the daily job restores profiles, settings, studio teams and roles, the works of the shops they run, posts, comments, appreciations and follows, and removes anything visitors added, using the same helpers as the app so counts stay right. Sample orders a visitor moved along (cancelled, confirmed, reviewed) go back with their payments and reviews, dates shifted to today. Orders between demo accounts are deleted. A work a real person bought keeps its sale (Nodi, where a demo account works without the orders right, takes real orders), and a demo comment that real people replied to stays so their replies are not lost. Demo accounts cannot be invited into studios or change a studio's team, buy only from the sample shops, and real people cannot write to inboxes a demo account reads.

**Discover.** Posts are scored by appreciations and comments with a time decay. For signed-in people the score is then lifted by a taste profile:
- the artists whose work they appreciate, save or buy (including works close to theirs by image embedding);
- the kinds of posts they enjoy;
- who the people they follow follow.

Each lifted post carries a short reason, and a diversity pass stops one artist filling a page. The same profile powers "Suggested for you". Turning off "Personalised suggestions" returns the plain popular order.

**Caching.** Unauthenticated GETs are sent with `s-maxage=60, stale-while-revalidate=600`, so Vercel's CDN serves them. Anything with an `Authorization` header is `private, no-store`. Work views are counted by a separate `POST /listings/:id/view`, rate-limited per visitor, so caching never loses them.

**Images.** Sample artworks are public-domain or CC0 images hosted on GitHub Pages in two sizes (the [khayal-media](https://github.com/aksaN000/khayal-media) repository). Uploads go to imgbb through `/uploads/image`. *Production path:* one object store (S3 or Cloudflare R2) behind an image CDN that resizes on request, used for both.

**Collections.** People gather works into named sets (`/collections`): private by default, or shown on their profile and open to anyone with the link. Others see one only while it is public and its owner is visible, not suspended and has not blocked them (or been blocked). Gathering a work also saves it. Only public works appear in a collection, so a custom piece or a suspended shop's work never shows. The shared demo accounts cannot make collections public; the nightly reset restores their sample collections and removes new ones. Closing an account deletes its collections, and the data download includes them. Limits: 30 collections, 60 works each.

**Colours.** Each work keeps the main colours of its first photo (`palette`, read in the browser on upload) and the colour families they make (`colours`, from `utils/colour.ts`): a family counts when it covers at least 6% of the image, and works that are mostly ink, paper and greys are "ink". `GET /listings?colour=blue` filters by family, and Rubai's search takes a colour too. Library images have their palettes in `src/seed/palettes.json`; `npm run colours` fills them in on existing works without reseeding. "Trending now" ranks by the last seven days, not all time: each counted view (`POST /listings/:id/view`, once per visitor per work every 30 minutes, never the seller's own) also adds to that work's count for the day in `listingViews`, which a TTL index clears after five weeks. `GET /listings/trending` sums the week and returns public works with `weekViews`. Sample works get a week of daily views from the seed (`npm run views` refills them without reseeding), and the nightly upkeep moves those days forward. Khayal chooses how long a featured work stays featured (`PATCH /site/featured`, admin only, `always` or `week`, shown in `GET /site` as `featuredFor`). Featuring a work records `featuredAt`; with `week`, every featured query (`featuredFilter()` in the site model) keeps only works featured in the last seven days, and the nightly sample upkeep moves sample `featuredAt` dates with the rest so the demo never empties. The home page's work of the week is the most viewed featured work, unless the team picks one (`PATCH /listings/:id/week`, admin only, stored in `meta` as `work-of-the-week`; choosing a work also features it). A pick lasts seven days and only while the work is on public view; after that, or when Live hides the sample works, `GET /listings/week` goes back to the most viewed featured work. `GET /listings/spectrum` returns every public work with a palette in a few fields (title, first image, up to four swatches, families, byline) for the site's colour field, which does the arranging in the browser.

**Rubai.** Gemini with tools for searching works (text and image embeddings in Atlas Vector Search), shows and people. Its site guide is `src/module/rubai/knowledge.ts`. **When a feature changes, update that file too**, so Rubai keeps describing the site correctly. `POST /rubai/photo` finds works close to a visitor's photo: the site sends a small JPEG (about 450 px, made in the browser) and the colours it read; the API embeds it in the same space as the works, runs a vector search with the usual public filters, and says why each work matched (a shared colour family, or closeness in feeling and composition). The photo is never stored, and without vector search it answers 503 rather than falling back to popular works.

**Sample data.** Sample records carry `seed: true`. The daily job moves their dates forward so the site always looks recent, runs order protection (expired holds, unshipped orders, auto-delivery), embeds any works that are missing embeddings, resets the demo accounts and sends opening-day reminders for shows (also sent when anyone lists the shows).

## Running locally

1. `npm install`
2. Create `.env` with the variables below. Use a development database name; the tests refuse to run against `khayal`.
3. `npm run seed` (and `npm run embed` once, for Rubai's search)
4. `npm run dev` starts the API on port 5000.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI`, `DB_NAME` | database (`khayal_dev` locally, `khayal` in production) |
| `CLIENT_URL`, `SERVER_URL`, `PORT` | origins for CORS, payment return links, port |
| `CRON_SECRET`, `INTERNAL_SECRET` | the daily job, and the site's account-erase call (same value as the site) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe in test mode |
| `SSLCZ_STORE_ID`, `SSLCZ_STORE_PASSWORD`, `SSLCZ_SANDBOX` | SSLCommerz (bKash, Nagad, local cards), shown only when set |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Rubai |
| `IMGBB_API_KEY` | image uploads |
| `ABLY_API_KEY` | live updates (optional; polling is used without it) |

## Tests

`npm test` runs every suite in `tests/` against the local API (port 5000) and site (port 3000), with real sign-ins through the site and a development database. Each suite creates its own accounts and removes them afterwards. `npm run test:payments` adds the Stripe checkout run in a browser.

GitHub Actions typechecks every push, and the **Integration tests** workflow runs the suites end to end: it starts MongoDB as a one-node replica set (Better Auth writes sessions in transactions), checks out the site next to this repository, writes both env files with fresh secrets, creates the demo accounts, seeds, builds and starts both apps, then runs `npm test`. `STRIPE_SECRET_KEY` (test mode) and `GEMINI_API_KEY` come from repository secrets, so the payment and Rubai suites run too; without them those suites are skipped. Rubai's tests wait and try once more when Gemini's free tier says it is busy. Checks that need vector search (Atlas only) or an Ably key adapt to what the environment has. The site's auth rate limit is turned off there with `AUTH_RATE_LIMIT=off`, because the suites sign in many test accounts within seconds.

## Deploying

Pushing does not deploy. Run `vercel --prod --yes` in this folder. The project runs in Mumbai (`bom1`), next to the Atlas cluster, and `vercel.json` schedules `/maintenance/daily` at 20:00 UTC (2 am in Dhaka). Production data is created from a local checkout with `DB_NAME=khayal npm run seed` and `DB_NAME=khayal npm run embed`.

## License

Copyright (c) 2026 Aksan Gony Alif. All rights reserved.

The source code is public so it can be read and reviewed. Copying, modifying, redistributing or running it, in whole or in part, needs written permission.
