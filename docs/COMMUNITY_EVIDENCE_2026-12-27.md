# Community / Fan-Base Evidence Addendum — 2026-12-27

Status: research evidence addendum to `AUDIT_GAMEPLAY_2026-12-27.md`,
`AUDIT_VISUAL_2026-12-27.md` and `IMPROVEMENT_PLAN_2026-12-27.md`. It records fan-base
evidence against the plan's candidate items; it decides nothing. The plan doc is the
historical pre-hyperplan input: the accept/cut decisions are the hyperplan's
(`HYPERPLAN_INSIGHTS_2026-12-27.md`, D1-D18) and the shipped state is recorded in the
plan's status banner and the D14 coverage table. Research-only; no product code was
touched for this file.

**Evidence class.** This is research evidence, not committed evidence: its 70 data points
are remote pages cited by URL plus Wayback Machine snapshots of the feeds and archive
records they were read from (saved 2026-12-28), not source snapshots committed to this
tree. Under `docs/AGENTS.md` (committed evidence only) it therefore sits outside the
committed-evidence set; it is kept as dated research, and no product claim rests on an
uncommitted artifact. Every quote is re-checkable from its citation, and every count is a
count on the retrieval date.

## Method and limits

- **Retrieval date:** 2026-12-28 (all sources read that day; review counts and
  rankings move over time, so a count below is the count on that date).
- **Source types (3):**
  1. App Store customer reviews, Apple public review RSS feeds (Duolingo, Finch, Habitica).
  2. Subreddit threads and comments (r/duolingo, r/habitica), read through the PullPush
     Reddit archive API because reddit.com returned HTTP 403 to the retrieval host.
  3. Steam Community user reviews for four cozy titles in the genre the audits' cozy-game
     research covers (Stardew Valley, Unpacking, A Little to the Left, Cozy Grove).
- **Quote policy:** every quote is a verbatim copy of the public review or post text;
  an excerpt is one contiguous span of the original, cut at either end, with `[…]` marking
  dropped text. Spelling and grammar are preserved. The only edits are collapsing line
  breaks to single spaces, removing Reddit markdown emphasis (`**`), and privacy
  redaction (below). Nothing is paraphrased inside quotation marks. Privacy
  redaction is the one exception to verbatim quoting: spans that volunteer health,
  disability, age or military-service details are replaced with `[...]` (ASCII),
  deliberately distinct from the `[…]` ellipsis used for excerpt truncation.
- **Citations:** each quote carries the archived snapshot of the exact page it was read
  from (Wayback Machine, saved 2026-12-28) where one could be saved, plus the live source
  URL; where a snapshot failed (a few Steam listings) the live URL is the citation. Apple
  retired per-review web permalinks (the old `itunes.apple.com/us/review?id=` form is an
  iTunes bridge page), so an Apple quote is identified by its review id inside the archived
  feed it came from. To check any quote, open its snapshot and search for the review id
  (Apple) or a distinctive phrase from the quote (Steam, Reddit).
- **Reddit citations (checked 2026-12-28):** a `www.reddit.com` permalink returns HTTP 403
  to automated clients from the retrieval host, and Wayback's own captures of the 19
  permalinks (7 as of 2026-12-28, all HTTP 200, one of them saved during this check) hold
  only the Wayback banner and an empty page — no title, body or comment text. Each Reddit
  row therefore cites the canonical permalink (for a human reader) and a Wayback snapshot
  of the PullPush archive record for that exact post — for a thread
  `api.pullpush.io/reddit/search/submission/?ids=<thread id>`, for a comment
  `.../comment/?ids=<comment id>` — saved 2026-12-28. The link uses Wayback's `if_`
  modifier so it returns the archived JSON itself rather than the replay frame.
  17 of the 19 rows have such a snapshot, and every one was re-opened after saving and
  checked to contain the row's title and quoted text. R11 and R12 have none: Save Page Now
  returned HTTP 520 on every attempt that day, so those two rows link the live PullPush
  record instead, which is machine-readable but not archived.
- **No personal data / redaction:** usernames, profile links, reviewer handles and account
  identifiers are omitted throughout. Steam review permalinks embed the reviewer's profile
  id, so the Steam citation is the app's public review listing (the page the quote was read
  from), plus the review's posted date. Apple review permalinks carry only the review id.
  Quoted excerpts that volunteered health, disability, age or military-service details have
  those spans replaced with `[...]` - the privacy-redaction marker, distinct from the
  `[…]` excerpt-truncation ellipsis in the quote policy - (D6 "nearly 60", F2 "10 year old with adhd", R11
  "chronically ill", S12 anxiety/PTSD/military service); the rest of each quote stays
  verbatim and the data point still reads the same way. Transient states (R8 "sick") and
  general third-person statements (R7 "people have health problems") are not identifying
  and stay.
- **Not evidence:** store listing copy, vendor blog posts and marketing descriptions are
  never used here; every item is user-generated text.
- **Reddit date handling:** thread and comment dates are the archive's `created_utc`
  timestamps, rendered as UTC dates.
- **Steam date handling:** Steam prints "Posted: December 27" for reviews from the
  current year and adds the year for older ones; a year-less date is read as its most
  recent occurrence before the retrieval date.

## 1. App Store review mining

Feeds: `https://itunes.apple.com/us/rss/customerreviews/page=1/id=<app id>/sortby=<sort>/json`
(`mostrecent` and `mosthelpful`, page 1 = up to 50 reviews each). Each quote below cites
the archived snapshot of its feed and the review id; the live ratings-and-reviews page
for each app is linked in the section header.

### 1.1 Duolingo (App Store id 570060128)

Live page: [App Store ratings & reviews](https://apps.apple.com/us/app/duolingo/id570060128?see-all=reviews)

Retrieved: 50 most-recent + 50 most-helpful reviews; 12 quoted below.

**D1** · 2026-12-26 · 3/5 · review id 14961419350 · [archived feed](https://web.archive.org/web/20261228032713/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mostrecent/json) · _streak loss at the boundary_

> if you don’t do it you lose your streak. i lost my 325 streak. i was going to do it after something and when i i went to go to it it was 12:00 and i lost my streak. duolingo at least let us do it when its a little bit past 12! […]

**D2** · 2024-08-03 · 5/5 · review id 11568085285 · [archived feed](https://web.archive.org/web/20261228032742/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mosthelpful/json) · _safety net works when it is known_

> Also streak freezes exist; if you forget to do your daily Duolingo lesson, and you have a streak freeze equipped, then the daily streak won’t reset to zero. Instead, it stays the same until you come back again to do your lesson. […]

**D3** · 2023-11-19 · 5/5 · review id 10602642707 · [archived feed](https://web.archive.org/web/20261228032742/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mosthelpful/json) · _visible streak motivates_

> i also like that it tells you how long your streak is, because not breaking my streak is very good motivation to do a lesson. […]

**D4** · 2025-11-22 · 5/5 · review id 13430321232 · [archived feed](https://web.archive.org/web/20261228032742/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mosthelpful/json) · _streak as obligation_

> So I got duo for over 400 days and I HAVE TO KEEP MY STREAK […]

**D5** · 2025-04-07 · 5/5 · review id 12516681718 · [archived feed](https://web.archive.org/web/20261228032742/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mosthelpful/json) · _wants the app to point at review_

> I don’t like how the system is prompting me to do new lessons (like Daily Quests). I want Duolingo to have more options for reviewing and applying what I have learned so far, so I can have a stronger foundation before moving onto new knowledge. […]

**D6** · 2023-01-16 · 4/5 · review id 9515323086 · [archived feed](https://web.archive.org/web/20261228032742/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mosthelpful/json) · _resented forced sequence_

> Latest update now has all lessons in sequence so that the learner has much less flexibility than before. Maybe its better if you are a school teacher trying to control what your students learn but I am [...] and don’t need a nanny. […]

**D7** · 2024-05-18 · 4/5 · review id 11281730512 · [archived feed](https://web.archive.org/web/20261228032742/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mosthelpful/json) · _wants explanations_

> Now there’s no where to go when I don’t understand certain things. I’m left in the dark without explanation by the app. […]

**D8** · 2024-11-19 · 4/5 · review id 11969010915 · [archived feed](https://web.archive.org/web/20261228032742/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mosthelpful/json) · _wants the correct option shown_

> there’s supposed to be this other thing I was supposed to, but that wasn’t an option to choose. […]

**D9** · 2026-05-29 · 5/5 · review id 14119961154 · [archived feed](https://web.archive.org/web/20261228032742/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mosthelpful/json) · _reviewing mistakes valued_

> I love how when you make a mistake at the end of the lesson you can go back and correct […]

**D10** · 2026-11-17 · 5/5 · review id 14803504103 · [archived feed](https://web.archive.org/web/20261228032742/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mosthelpful/json) · _celebration feedback_

> it’s like a reward system to your mind with all the sounds the dings and the bings and the points […]

**D11** · 2026-12-26 · 5/5 · review id 14960700425 · [archived feed](https://web.archive.org/web/20261228032713/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mostrecent/json) · _encouragement_

> I love how duo is so hyped for my learning and how he always cheers me on!

**D12** · 2026-12-26 · 2/5 · review id 14961014940 · [archived feed](https://web.archive.org/web/20261228032713/https://itunes.apple.com/us/rss/customerreviews/page=1/id=570060128/sortby=mostrecent/json) · _reward chrome can overwhelm_

> The app is too much gaming with tokens, competitions, widgets and rewards. […]

### 1.2 Finch (App Store id 1528595748)

Live page: [App Store ratings & reviews](https://apps.apple.com/us/app/finch-self-care-pet/id1528595748?see-all=reviews)

Retrieved: 50 most-recent + 50 most-helpful reviews; 11 quoted below.

**F1** · 2026-12-25 · 5/5 · review id 14958859945 · [archived feed](https://web.archive.org/web/20261228032850/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mostrecent/json) · _streak pause valued_

> This is a great app and it helps me remember to do things and it really helps that you can pause the streak and take a break for a while if you need to

**F2** · 2026-12-22 · 4/5 · review id 14947579791 · [archived feed](https://web.archive.org/web/20261228032850/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mostrecent/json) · _streak loss distress_

> as a [...] that’s hard I had a 44 day score and now im at a 3 day score […]

**F3** · 2026-12-24 · 5/5 · review id 14953457415 · [archived feed](https://web.archive.org/web/20261228032850/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mostrecent/json) · _completion made rewarding_

> The playful and whimsical way Finch couples goal completion with bird who travels the globe based on countries I’m interested in, plus being able to dress the bird in different outfits and decorate its home makes goal completion extremely rewarding. […]

**F4** · 2026-12-23 · 5/5 · review id 14951824195 · [archived feed](https://web.archive.org/web/20261228032850/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mostrecent/json) · _emotional reward_

> Like I get up do my chores brush my teeth and when it makes my penguin happy I just feel so much better and more accomplished being able to get her things and make her happy it makes me happy

**F5** · 2026-12-22 · 5/5 · review id 14945964618 · [archived feed](https://web.archive.org/web/20261228032850/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mostrecent/json) · _collection motivates_

> Plus you get cute outfits, furniture, and pets that you can collect by doing the tasks! […]

**F6** · 2026-12-26 · 3/5 · review id 14961350183 · [archived feed](https://web.archive.org/web/20261228032850/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mostrecent/json) · _gamification can miss_

> it’s a great idea, just doesn’t motivate me to actually do the goals. I enjoy sending vibes and doing the questions quest than the main mechanism.

**F7** · 2026-12-23 · 5/5 · review id 14949227497 · [archived feed](https://web.archive.org/web/20261228032850/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mostrecent/json) · _calm / cozy_

> Finch is so fun and relaxing and it made my life more calm and fresh for a 1000 day streak

**F8** · 2026-12-25 · 4/5 · review id 14959483564 · [archived feed](https://web.archive.org/web/20261228032850/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mostrecent/json) · _seasonal celebration wanted_

> I wish there were more seasonal events tho, like maybe you could customize so your birb celebrates with you. I would love my buddy to celebrate Christmas with me! […]

**F9** · 2025-01-05 · 5/5 · review id 12147358821 · [archived feed](https://web.archive.org/web/20261228032854/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mosthelpful/json) · _streak loss drives churn_

> let me keep my streak like give me more ways to earn it back (like complete this task daily for a week to earn it back). I can’t lie and I don’t know why it is to be honest, but the moment I lose my streak (usually because I’m a server and work a double from open to close and pass out before I can get to it) - I don’t ever wanna open the app again. […]

**F10** · 2026-12-23 · 5/5 · review id 14949775392 · [archived feed](https://web.archive.org/web/20261228032850/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mostrecent/json) · _navigation legibility_

> The only problem that I can see is sometimes the first aid kit can be hard to get to […]

**F11** · 2026-08-17 · 5/5 · review id 14439653130 · [archived feed](https://web.archive.org/web/20261228032854/https://itunes.apple.com/us/rss/customerreviews/page=1/id=1528595748/sortby=mosthelpful/json) · _cosmetics motivate_

> Being able to buy clothes, colors, tickets to new locations, and furniture with the rainbow stones awarded for completing task has fueled me to stay on track […]

### 1.3 Habitica (App Store id 994882113)

Live page: [App Store ratings & reviews](https://apps.apple.com/us/app/habitica-gamified-taskmanager/id994882113?see-all=reviews)

Retrieved: 50 most-recent + 0 most-helpful reviews; 11 quoted below.

**H1** · 2026-07-15 · 4/5 · review id 14308350433 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _penalties drive churn_

> I crashed out from the penalties when having a tough time and ended up uninstalling it for almost 3 years but i’m back because it’s the only task manager that’s actually worked on me. Just wish certain things werent blocked by paywall

**H2** · 2026-06-02 · 3/5 · review id 14134662711 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _punitive loss resented_

> How did the entire dev team think that stripping players of their LEVELS when dying to a boss was good idea?? I can get behind the party taking damage, losing gear/weapons, but it’s absurd to lose your LEVEL just because you died to the boss. There is no reason for this mechanic to exist. You punish EVERYONE because certain people can’t complete the dailies everyday. […]

**H3** · 2026-08-05 · 5/5 · review id 14392308746 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _friction risks the streak_

> I have to go into the app manually each day to reset my daily tasks and habits. Dunno if this is intended but it’s pretty frustrating as I almost lost my daily streak at one point. […]

**H4** · 2026-06-28 · 5/5 · review id 14236647228 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _wants stronger completion feedback_

> One feature I’d love to see is custom completion sounds. Being able to choose or upload a sound when completing a task (or even assign different sounds to Dailies, To-Dos, and Habits) would make checking things off feel even more rewarding and personalized. […]

**H5** · 2026-06-25 · 5/5 · review id 14226788400 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _wants more game feel_

> It is less of a game and more of a to do list, I want to BE fighting the penguin, I want to see a mini game where I look for things, other wise habitica is the best

**H6** · 2026-07-04 · 5/5 · review id 14264862377 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _collection motivates_

> There are almost no ways to get gems outside of spending money which sucks if you enjoy the completion and collection aspect of games! […]

**H7** · 2026-06-11 · 3/5 · review id 14170940197 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _navigation legibility_

> It’s a little confusing to navigate at first, but great once you get the hang of it. […]

**H8** · 2026-09-21 · 2/5 · review id 14578311160 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _plain visuals tolerated_

> Though it isn't the most attractive design, it works well for keeping task with daily routines. […]

**H9** · 2026-07-09 · 5/5 · review id 14282328868 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _loss + recovery + collection_

> Yea I did die once but I kept playing and I got coins and other things. I bought about 7 pets and they’re really cool! […]

**H10** · 2026-06-14 · 5/5 · review id 14181850768 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _progression motivates_

> my brain loves to level up and get better equipment […]

**H11** · 2026-07-10 · 5/5 · review id 14287319536 · [archived feed](https://web.archive.org/web/20261228032903/https://itunes.apple.com/us/rss/customerreviews/page=1/id=994882113/sortby=mostrecent/json) · _wants progress kept visible_

> can you add like a “never reset” button or something because I wanna see how much times I’ve done the game right […]

## 2. Subreddit evidence

Three archive searches returned 52 threads (40 r/duolingo streak threads and 12
r/habitica penalty threads) and one comment search returned 100 r/duolingo comments;
19 of those are cited below (14 threads, 5 comments). Permalinks are the canonical
thread or comment URLs; each row also links an archived copy of the post's PullPush record
(see Method and limits). The archive's comment index held 0-1 comments for the recent
r/duolingo streak threads, so those are cited as self-posts; a separate comment search
supplies the discussion layer.

**R1** · r/duolingo · 2026-10-10 · [thread](https://www.reddit.com/r/duolingo/comments/1x26fw4/streak_lost/) · [archived record](https://web.archive.org/web/20261228062357if_/https://api.pullpush.io/reddit/search/submission/?ids=1x26fw4) · _streak loss / churn_

> *Streak Lost*
>
> I lost my streak, and Duolingo is about to lose a customer. Honestly, I'm so upset right now. I lost my Duolingo streak, and after all the time and effort I put into maintaining it, it's incredibly frustrating. […]

**R2** · r/duolingo · 2026-10-01 · [thread](https://www.reddit.com/r/duolingo/comments/1wvcfal/i_just_lost_my_200_day_duolingo_streak/) · [archived record](https://web.archive.org/web/20261228062425if_/https://api.pullpush.io/reddit/search/submission/?ids=1wvcfal) · _streak loss / distress_

> *I JUST LOST MY 200 DAY DUOLINGO STREAK 😭😭😭😭*
>
> I'm sobbing like I was so so freaking excited to have a 1 year (365) days streak, I was so busy and then I literally LOST MY STREAK, for some freaking job where I have to learn another language..I lost the language I love streak, DUOLINGO HOW TO GAIN MY STREAK BACK AGAIN AFTER 4 DAYS OF MISSING IT..😭😭

**R3** · r/duolingo · 2026-09-29 · [thread](https://www.reddit.com/r/duolingo/comments/1wt7put/contacting_customer_service/) · [archived record](https://web.archive.org/web/20261228062437if_/https://api.pullpush.io/reddit/search/submission/?ids=1wt7put) · _streak loss / restore request_

> *contacting customer service*
>
> I was quite proud of my 500+ day streak. Recently i decided to take a trip to greece and island hop. unfortunately due to very sketchy service i lost my streak. […]

**R4** · r/duolingo · 2026-10-10 · [thread](https://www.reddit.com/r/duolingo/comments/1x2cqw9/finally_lost_my_319_days_streak/) · [archived record](https://web.archive.org/web/20261228062327if_/https://api.pullpush.io/reddit/search/submission/?ids=1x2cqw9) · _safety net worked when known_

> *Finally lost my 319 days streak 😌*
>
> At first my own streak freezers worked for 2 days but I never refilled them and still I was given chance after chance, my friends saved me 3 times I guess […]

**R5** · r/duolingo · 2026-10-12 · [thread](https://www.reddit.com/r/duolingo/comments/1x4cehr/streak_freeze_inflation_went_from_200_gems_to_425/) · [archived record](https://web.archive.org/web/20261228062458if_/https://api.pullpush.io/reddit/search/submission/?ids=1x4cehr) · _repair price surprise_

> *Streak Freeze inflation?! Went from 200 gems to 425!*
>
> Since when?! And WHY...

**R6** · r/duolingo · 2026-10-11 · [thread](https://www.reddit.com/r/duolingo/comments/1x3b4sf/did_they_increase_the_price_of_buying_streak/) · [archived record](https://web.archive.org/web/20261228065937if_/https://api.pullpush.io/reddit/search/submission/?ids=1x3b4sf) · _repair price surprise_

> *Did they increase the price of buying streak freezes?*
>
> Didnt it used to buy 200 gems whys it 425 now? Im not tripping out am I?

**R7** · r/duolingo · 2026-09-17 · [thread](https://www.reddit.com/r/duolingo/comments/1wiuttq/dear_duolingo/) · [archived record](https://web.archive.org/web/20261228070039if_/https://api.pullpush.io/reddit/search/submission/?ids=1wiuttq) · _streak rules punitive_

> *Dear Duolingo*
>
> Oh and your rules for losing a streak absolutely suck ! They're horrible!! You know people have health problems and can't always get onto Duolingo I've lost so many long streaks and it's a crappy feeling to always come back having lost your streak.. […]

**R8** · r/duolingo · 2026-10-12 · [thread](https://www.reddit.com/r/duolingo/comments/1x3uznq/help_new_ios_version_made_me_lose_my_friends/) · [archived record](https://web.archive.org/web/20261228063000if_/https://api.pullpush.io/reddit/search/submission/?ids=1x3uznq) · _streak loss from missed cue_

> *[HELP] New iOS version made me lose my friends streak*
>
> As a result, I wasn't receiving notifications from most of my apps, including your reminders, which would normally have prompted me to do my lesson. I had also been sick and traveling across different time zones, so I was already struggling to keep track of my routine. Without the reminders, I didn't notice or remember that I needed to do my lesson, and I lost 3 streaks. […]

**R9** · r/duolingo · 2026-10-09 · [thread](https://www.reddit.com/r/duolingo/comments/1x20j5o/something_change_on_the_streak_rules_this_week/) · [archived record](https://web.archive.org/web/20261228063010if_/https://api.pullpush.io/reddit/search/submission/?ids=1x20j5o) · _safety net invisible until used_

> *Something change on the streak rules this week?*
>
> It sent me a message saying I'd used up a freeze protection "card" by missing yesterday's lesson, then forced me to buy another card and redo the lesson. […]

**R10** · r/duolingo · 2026-09-19 · [thread](https://www.reddit.com/r/duolingo/comments/1wkgur5/help_friend_streaks_all_lost/) · [archived record](https://web.archive.org/web/20261228063027if_/https://api.pullpush.io/reddit/search/submission/?ids=1wkgur5) · _accidental loss_

> *Help!! Friend Streaks All Lost*
>
> However, all of my four streaks are now gone. Most of them are 600+ days […]

**R11** · r/habitica · 2025-10-23 · [thread](https://www.reddit.com/r/habitica/comments/1odxy19/does_the_gamified_aspect_of_this_app_still_work/) · [live archive record](https://api.pullpush.io/reddit/search/submission/?ids=1odxy19) · _penalty harms the ill_

> *Does the gamified aspect of this app still work if you don't use Dailies at all?*
>
> [...] my ability to do tasks varies significantly day to day. There are tasks and habits that I'd love to have some external motivation for, but the penalty for missing a task doesn't really work for me, as it pushes me to keep going when I *really* need to rest […]

**R12** · r/habitica · 2026-06-18 · [thread](https://www.reddit.com/r/habitica/comments/1u9evc9/something_between_dailies_and_habits/) · [live archive record](https://api.pullpush.io/reddit/search/submission/?ids=1u9evc9) · _wants reward-only_

> *Something between dailies and habits?*
>
> I don't like that the dailies punish you for not doing them though, I want this to be a reward only system when I do get it done. […]

**R13** · r/habitica · 2026-03-04 · [thread](https://www.reddit.com/r/habitica/comments/1rkwzq8/the_prodigal_daughter_returns/) · [archived record](https://web.archive.org/web/20261228063258if_/https://api.pullpush.io/reddit/search/submission/?ids=1rkwzq8) · _progress wiped / churn_

> *The Prodigal Daughter Returns*
>
> I opened my Finch App and everything was gone. All my experience and stuff I had accumulated for my little bird had vanished. Over 6 months of progress wiped out because of unstable updates. […]

**R14** · r/habitica · 2025-08-23 · [thread](https://www.reddit.com/r/habitica/comments/1my3vri/whats_your_strategy_with_difficulty_on_negative/) · [archived record](https://web.archive.org/web/20261228063407if_/https://api.pullpush.io/reddit/search/submission/?ids=1my3vri) · _penalty rules unclear_

> *What's your strategy with difficulty on negative tasks?*
>
> my assumption was that harder negative tasks would lose you less health as a way to counterbalance the difficulty of not doing them. For example, something trivial to avoid doing should have a large penalty since it should be easy to not do it (similar to how you get more exp/gold for doing a difficult positive task). And on the contrary, if you do something that's really hard to avoid doing, it seems like making it hard and losing more health for doing it would just set you up for failure. But looking through the docs, it seems like the opposite is true; if a task is more difficult you lose more health by clicking "-" on it. […]

**R15** · r/duolingo · 2026-10-04 · [comment](https://www.reddit.com/r/duolingo/comments/1wsphnz/lost_my_1576day_streak_because_i_was_hospitalized/pdsaoin/) · [archived record](https://web.archive.org/web/20261228063513if_/https://api.pullpush.io/reddit/search/comment/?ids=pdsaoin) · _repair missing_

> I lost my 700+ day streak just because I was away for a few days. There’s no Repair option available for me, and seeing all those days disappear honestly broke my heart. […]

**R16** · r/duolingo · 2026-09-14 · [comment](https://www.reddit.com/r/duolingo/comments/1wfip7r/why_so_much_garbage_in_between_lessons/p9qedhy/) · [archived record](https://web.archive.org/web/20261228063536if_/https://api.pullpush.io/reddit/search/comment/?ids=p9qedhy) · _messy lessons / no docs_

> When I lost my 50+ week streak of weekly friend challenge I kinda gave up. I stay top division most of the time but ya, lessons looks messy as hell. Back then, they had documentation related to the lesson. […]

**R17** · r/duolingo · 2026-10-08 · [comment](https://www.reddit.com/r/duolingo/comments/1wyc414/uh_why_is_it_red/pekod1u/) · [archived record](https://web.archive.org/web/20261228063704if_/https://api.pullpush.io/reddit/search/comment/?ids=pekod1u) · _unclear signal_

> they should've at least said that it didnt mean anything bad my heart dropped cus I thought I lost my streak ;-; […]

**R18** · r/duolingo · 2026-09-24 · [comment](https://www.reddit.com/r/duolingo/comments/1wp9ly2/this_is_insanity_i_have_not_practised_for_the/pbujxsc/) · [archived record](https://web.archive.org/web/20261228063721if_/https://api.pullpush.io/reddit/search/comment/?ids=pbujxsc) · _repair appreciated_

> I lost my streak once... I was allowed to do some special session I appreciate to get it back. […]

**R19** · r/duolingo · 2026-09-11 · [comment](https://www.reddit.com/r/duolingo/comments/1t0fz8d/duolingo_routinely_excludes_blind_people/p92mv2t/) · [archived record](https://web.archive.org/web/20261228063837if_/https://api.pullpush.io/reddit/search/comment/?ids=p92mv2t) · _accessibility costs the streak_

> I have accumulated a 1338 day streak, which I apparently just lost because I stopped doing lessons a few days ago after losing patience with the latest accessibility bug. […]

## 3. Steam / cozy-game community research

Steam Community review pages for the cozy titles the audits cite by genre: 10 most-recent
and 10 top-rated cards read per game (80 cards), 17 quoted. Citation is the game's review
listing the quote was read from, with the posted date; Steam puts the year on older
reviews, and a year-less date is read as its most recent occurrence before retrieval.
Curator lists were not consulted; the user-review layer carries this source type.

**S1** · Cozy Grove · 2026-12-25 · Recommended · 9.6 hrs on record · [listing](https://steamcommunity.com/app/1458100/reviews/?browsefilter=mostrecent&l=english&p=1) · _cozy-shelter_

> This is exactly the kind of cozy game I would run towards after very chaotic and crazy day. If you look forward to rest your very soul and brain with warm blanket and tea or coffee, this game is definitely a good choice to hop into as well. […]

**S2** · Cozy Grove · 2026-12-03 · Recommended · 24.8 hrs on record · [listing](https://steamcommunity.com/app/1458100/reviews/?browsefilter=mostrecent&l=english&p=1) · _low-stakes-stopping-points_

> Love this low-stakes, slow-paced game for calming my mind. I like that there are quests to tackle every day, but the game finds natural stopping points for you so you're not sucked in too much. […]

**S3** · Cozy Grove · 2022-08-24 · Recommended · 96.9 hrs on record · [listing](https://steamcommunity.com/app/1458100/reviews/?browsefilter=toprated&l=english&p=1) · _low-conflict_

> I love that it's low conflict/low stress. […]

**S4** · Cozy Grove · 2021-04-19 · Recommended · 17.2 hrs on record · [listing](https://steamcommunity.com/app/1458100/reviews/?browsefilter=toprated&l=english&p=1) · _session-boundary_

> there's something really relaxing about a game I know I can log on and play for twenty to forty minutes a day and just be done. […]

**S5** · Cozy Grove · 2026-12-14 · Recommended · 171.1 hrs on record · [listing](https://steamcommunity.com/app/1458100/reviews/?browsefilter=mostrecent&l=english&p=1) · _collection_

> If you, like me, love a good collection to complete then this game may suck you into a months-long black hole […]

**S6** · Cozy Grove · 2026-07-12 · Not Recommended · 189.1 hrs on record · [listing](https://steamcommunity.com/app/1458100/reviews/?browsefilter=toprated&l=english&p=1) · _locked-content_

> When you first start playing you only get about 20 minutes of playtime, since much of the content is locked. As you continue you slowly unlock more […]

**S7** · Cozy Grove · 2021-06-22 · Recommended · 164.3 hrs on record · [listing](https://steamcommunity.com/app/1458100/reviews/?browsefilter=toprated&l=english&p=1) · _dailies-railroading_

> there are times when I feel like I'm being led around by the nose. Here's the thing, it's an entire game based on dailies. […]

**S8** · A Little to the Left · 2023-02-13 · Recommended · 9.3 hrs on record · [listing](https://steamcommunity.com/app/1629520/reviews/?browsefilter=toprated&l=english&p=1) · _admire-finished-work_

> Came to see some satisfying patters, got satisfied. Only complaint I got is that the finished puzzles are dragged away before you get to admire the solution. Please devs, I want to enjoy the finished work too. Let me admire it for a bit ;( […]

**S9** · A Little to the Left · 2026-12-27 · Recommended · 4.3 hrs on record · [archived listing](https://web.archive.org/web/20261228033241/https://steamcommunity.com/app/1629520/reviews/?browsefilter=mostrecent&l=english&p=1) · [live](https://steamcommunity.com/app/1629520/reviews/?browsefilter=mostrecent&l=english&p=1) · _end-reward_

> The reward at the end is a joy and a delight. Even the credits are satisfying. […]

**S10** · A Little to the Left · 2026-12-27 · Recommended · 31.6 hrs on record · [archived listing](https://web.archive.org/web/20261228033241/https://steamcommunity.com/app/1629520/reviews/?browsefilter=mostrecent&l=english&p=1) · [live](https://steamcommunity.com/app/1629520/reviews/?browsefilter=mostrecent&l=english&p=1) · _satisfying-cozy_

> This game is SO satisfying. The DLC went quick, but it was relaxing and not too challenging. I recommend as a cozy game that requires some thinking, but not too much ;) […]

**S11** · A Little to the Left · 2026-12-27 · Not Recommended · 5.1 hrs on record · [archived listing](https://web.archive.org/web/20261228033241/https://steamcommunity.com/app/1629520/reviews/?browsefilter=mostrecent&l=english&p=1) · [live](https://steamcommunity.com/app/1629520/reviews/?browsefilter=mostrecent&l=english&p=1) · _unclear-goal_

> Most of the levels were a delight but there were a good amount where the solution just felt too oddly specific. Those specific levels were honestly kind of frustrating with how the solution didn't really make that much sense. […]

**S12** · Stardew Valley · 2024-03-06 · Recommended · 158.2 hrs on record · [archived listing](https://web.archive.org/web/20261228032942/https://steamcommunity.com/app/413150/reviews/?browsefilter=toprated&l=english&p=1) · [live](https://steamcommunity.com/app/413150/reviews/?browsefilter=toprated&l=english&p=1) · _cozy-therapeutic_

> I deal with [...] and other stressors in my life, but there's something about harvesting crops and petting your duck named "Howard" that just feels so relaxing. […]

**S13** · Stardew Valley · 2021-11-14 · Recommended · 2,838.0 hrs on record · [archived listing](https://web.archive.org/web/20261228032942/https://steamcommunity.com/app/413150/reviews/?browsefilter=toprated&l=english&p=1) · [live](https://steamcommunity.com/app/413150/reviews/?browsefilter=toprated&l=english&p=1) · _small-wins_

> The little successes I had were the catalyst I needed to think maybe I could have little successes again in life, too. […]

**S14** · Stardew Valley · 2020-08-14 · Recommended · 13,792.8 hrs on record · [archived listing](https://web.archive.org/web/20261228032942/https://steamcommunity.com/app/413150/reviews/?browsefilter=toprated&l=english&p=1) · [live](https://steamcommunity.com/app/413150/reviews/?browsefilter=toprated&l=english&p=1) · _always-something-to-do_

> Fun and relaxing game. Always something to do and the updates keep it interesting. […]

**S15** · Stardew Valley · 2026-12-27 · Recommended · 13.5 hrs on record · [archived listing](https://web.archive.org/web/20261228032915/https://steamcommunity.com/app/413150/reviews/?browsefilter=mostrecent&l=english&p=1) · [live](https://steamcommunity.com/app/413150/reviews/?browsefilter=mostrecent&l=english&p=1) · _stress-free_

> I like the stress free feel of this game. […]

**S16** · Unpacking · 2026-12-26 · Recommended · 6.7 hrs on record · [archived listing](https://web.archive.org/web/20261228033010/https://steamcommunity.com/app/1135690/reviews/?browsefilter=mostrecent&l=english&p=1) · [live](https://steamcommunity.com/app/1135690/reviews/?browsefilter=mostrecent&l=english&p=1) · _cozy_

> super cozy and relaxing !!! […]

**S17** · Unpacking · 2023-05-03 · Recommended · 4.3 hrs on record · [archived listing](https://web.archive.org/web/20261228033345/https://steamcommunity.com/app/1135690/reviews/?browsefilter=toprated&l=english&p=1) · [live](https://steamcommunity.com/app/1135690/reviews/?browsefilter=toprated&l=english&p=1) · _end-letdown_

> when I was through with it, I just felt disappointed, like there should have been more. […]

## 4. Mapping to the plan's candidate items

Verdicts: **supported** = the community evidence points the same way as the item;
**neutral** = no reviewed source bears on it. No reviewed item is contradicted outright;
where a source argues against a stronger version of an item, the reading column says so.
Status in the item cell is the shipped state on 2026-12-28: "shipped" names the commits
recorded in `IMPROVEMENT_PLAN_2026-12-27.md`; "cut" names the hyperplan decision
(`HYPERPLAN_INSIGHTS_2026-12-27.md`) that cut it. This file records evidence only; it
changes no decision.

| Candidate item (plan) | Verdict | Data points | One-line reading |
| --- | --- | --- | --- |
| Item 1 — chosen-vs-correct results + explanation (shipped, `892f02a`) | supported | D7, D8, D9, R16 | Learners name the missing explanation as a reason they stall or leave ("left in the dark without explanation", "there's supposed to be this other thing I was supposed to, but that wasn't an option to choose"), and praise being able to go back and correct. |
| Item 2 — unavailable features never look broken (shipped, `892f02a`) | neutral | — | No reviewed source speaks to disabled-control messaging; the case stays a usability principle. |
| Item 3 — role-aware scene CTA (shipped, `892f02a`) | neutral (not applicable) | — | A one-learner/one-master household has no analogue in the reviewed single-user apps. |
| Item 4 — typography contract (Georgia → Outfit) (shipped, `892f02a`) | neutral | H8 | One review tolerates a plain look ("isn't the most attractive design, it works well"); none address typefaces. |
| Items 5-9 — toasts, CTA overlap, seasonal over-branding, grain, arcade layout (shipped, `892f02a`, `fa18c8c`) | neutral | — | No fan-base evidence; these remain measured/academic findings. |
| Item 10 — contrast / focus / accessibility pass (shipped, `892f02a`) | supported (weak) | R19 | A blind learner losing a 1338-day streak to an accessibility bug shows accessibility failures carry a retention cost; it supports the pass, not a specific ratio. |
| Item 12 — interactive first run (cut, hyperplan D3) | supported (weak) | H7 | "A little confusing to navigate at first" is the only onboarding-adjacent complaint found; it supports guidance, not a specific first-run redesign. |
| Item 13 — computed next-step line (shipped, `892f02a`) | supported | D5, D6, H7, S7, S14 | Users want the app to point at the right work (review before new lessons) but resent a path that removes choice ("don't need a nanny", "led around by the nose"): one line, not a locked track. |
| Item 14 — celebration beats (shipped web `892f02a`, Android + iOS parity `c67bb01`, jackpot / world unseal / crest beats `4643634`) | supported | D10, D11, F3, F4, F8, H4, H5, S8, S9, S10 | Reward/feedback is repeatedly what makes completion feel worth it; one Duolingo review (D12) shows reward chrome can tip into noise, which matches the plan's "one beat" scope. |
| Item 15 — boss as a raid scene (cut, hyperplan D10) | supported (weak) | H5 | "I want to BE fighting the penguin" asks for the boss to be played, not listed; D10 cut it because named strikes are new server content, and any future labels must preserve the damage math pinned by `world-boss.test.mjs`. |
| Item 16 — streak safety net known before it is needed (shipped as copy fix, `892f02a`) | supported | D1-D4, F1, F2, F9, R1-R10, R15-R19 | In the Duolingo and Finch streak evidence, loss is the most emotionally loaded event and surprise about the rule, the repair price and the net's existence is what turns a missed day into churn. The Habitica rows (H1-H11) speak to punitive loss and collection, not to streak safety, and are not counted here. |
| G8 — sealed-world labels (shipped, `892f02a`) | supported (weak) | S6, S11, H7, R17 | Locked content with no visible reason reads as a wall ("much of the content is locked"), and unclear signals cause panic (a red streak flame: "my heart dropped cus I thought I lost my streak"); the fix is legibility, not unlocking. |
| V12 — album stamp names (shipped, `892f02a`) | supported (indirect) | F5, F11, H6, H9, S5 | Collection is a named motivator in three apps; the evidence supports the collection's value, not the specific label fix, which was not observed in the wild. |
| Item 19 — master cheer (shipped as DQ-11, `8602ffc`) | supported | D11, F4 | Encouragement from the companion is praised; the shipped feature is one tap, with server-owned prewritten lines and no free text. |
| Item 21 — always-on cozy room (cut, hyperplan D11) | supported | F7, S1, S2, S3, S12, S13, S15 | Cozy/shelter/low-stress is the load-bearing feeling in the cozy reviews; D11 cut it because four season values need server and native payload changes and the 25/5 split collides with the two-rewarded-sessions-per-day cap. |
| Item 22 — arcade cosmetic sink (shipped `c67bb01`, owner-requested after D12) | neutral | F5, F11, H6, H9 | Collection motivates, but the same reviews complain when collection is paywalled (H1, H6), so the shipped sink is earn-only arcade coins (no money, no study value); no fan-base evidence asked for it, and D12 cut it before the owner requested it on 2026-12-28. |

**Reading of the table.** The committed plan defines no Q1 checkpoint and no cut line; the
selection lives in the hyperplan decisions (`HYPERPLAN_INSIGHTS_2026-12-27.md`, D1-D13),
and this revision ships the accepted set. Of the five candidates the hyperplan's selection
test favoured - item 1 (results), item 13 (next step), item 16 (streak copy), G8 (sealed
worlds) and V12 (album names) - all five draw support from this corpus and none is
contradicted. G8 and V12 rest on the weakest (indirect) evidence. Items 12, 15, 21 and 22
were cut in the hyperplan (D3, D10, D11, D12), not by the plan, and item 19 shipped as
DQ-11. Nothing here argues for changing any of those decisions.

Two guardrail readings also come out of the corpus: D12 and F6 show reward systems that
outrun the learning can repel users, and H1/H2 show punitive loss mechanics driving
uninstalls - both point the same way as the plan's no-variable-ratio and no-punitive-loss
guardrails.

### 4.1 What the corpus argues against

- **A locked, choice-free path.** D6 ("I am [...] and don't need a nanny"), S7
  ("led around by the nose") and S2/S4 (praise for natural stopping points) argue against
  any version of item 13 that takes the choice away. They support the single line, not a
  forced sequence.
- **A broad celebration layer.** D12 ("too much gaming with tokens, competitions, widgets
  and rewards") and F6 ("doesn't motivate me to actually do the goals") argue against
  adding celebration everywhere; they fit the plan's one-beat scope.
- **Loss-based streak mechanics.** H1, H2, R7 and R11 ("it pushes me to keep going when
  I *really* need to rest") describe penalties and de-leveling as reasons to leave. They
  argue against borrowing punitive loss, and for the safety net being known in advance
  (item 16).
- **Ending on nothing.** S17 ("I just felt disappointed, like there should have been
  more") and S9 (the end "is a joy and a delight") argue for a closing beat rather than
  a silent stop - the same direction as item 14.

## 5. Sample sizes and coverage

| Source type | Retrieved | Quoted | Notes |
| --- | --- | --- | --- |
| App Store reviews (Apple RSS) | 250 reviews across 3 apps | 34 | Duolingo 100, Finch 100, Habitica 50 (the Habitica most-helpful feed returned no entries) |
| Subreddit threads and comments | 52 threads + 100 comments | 19 | r/duolingo (40 threads, 100 comments) and r/habitica (12 threads); 17 of the 19 rows carry a verified Wayback snapshot of the PullPush record (R11 and R12 have no snapshot, live record linked) |
| Steam Community reviews | 80 review cards across 4 games | 17 | 10 most-recent + 10 top-rated per game |
| **Total** | **482 records** | **70 data points** | 3 distinct source types |

## 6. What this evidence does not show

- **r/gamifiedlearning was not reached.** The archive returned no rows for it and its
  host rate-limited further queries; the subreddit layer rests on r/duolingo and
  r/habitica, with comments from one r/duolingo search.
- **No fan-base evidence was found for item 2, item 3, item 4 or the typography change**;
  those rows are neutral by absence, not by contradiction.
- **App Store feeds are ranked samples** (most recent and most helpful, page 1), not a
  random sample of all reviews; no rate or share is claimed anywhere in this file.
- **Steam quotes are for genre-adjacent cozy games**, not for study or habit apps; they
  speak to feel (shelter, stopping points, celebration), not to learning outcomes.
- **Steam curator lists were not read**; only the review layer was mined for that source
  type.
- **No quote was re-read live at reddit.com** (403 to this host); Reddit text comes from
  the archive API, the permalink is what a reader should open, and the archived PullPush
  record linked on each row is the machine-checkable copy. R11 and R12 have no snapshot;
  their live record is linked.
