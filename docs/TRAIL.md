# The study trail and the album

The Chapter Map's board layer. Each of the seven worlds carries a ten-tile trail (tile 0 is the
start, tile 9 is the world crest); study moves the token and reached tiles pay tickets. The album
collects the crests and a stamp per verified course. Everything is derived from the ledger the
server already owns — there is no client-side board state and no new currency.

## The trail

- **Steps come from study in that world's courses.** A first-pass module practice, a review, a
  scored quiz and a course-linked focus session each walk one tile; an accepted course walks two.
  Focus sessions without a course, review battles and daily/weekly claims walk nothing.
- **A linked session can only name an unsealed world.** The quest card offers the courses of
  worlds the player has already unsealed, matching the Chapter Map, so a focus session cannot
  walk a trail that still reads as sealed.
- **Position is derived, never stored.** `trailView()` counts the player's activity rows per
  world (`server/worlds.mjs` holds the world table, mirrored by the clients and checked by
  `scripts/check_world_map.py`), caps the token at tile 9, and joins the stored claims.
- **Claims are the only stored state** (`trail_claims(player_id, world, tile, claimed_at)`).
  `POST /api/trail/claim {world, tile}` requires a reached tile, refuses tile 0 and unknown
  worlds, and pays the tile's tickets into the machine (`casinoGrantSpins`). Tickets are the only
  reward, so a claim never touches the weekly arcade allowance or the study wallet.
- **Ticket schedule per world:** tiles 1–8 pay 3, 4, 5, 6, 8, 10, 12 and 15 tickets; tile 9 is the
  crest and pays 20. All seven trails together are a one-time 581 tickets.
- **Crest.** Claiming tile 9 marks the world's crest as earned; it is the album collectible.

## The album

`albumView()` returns:

- **Crests** — one per world, earned by claiming that world's crest tile.
- **Stamps** — one per curriculum course (28), earned when the Game Master accepts evidence for
  that course (`official`).

The web Chapter Map shows the album below the world cards; the world view shows that world's
trail with a Claim button on any reached, unclaimed tile. Android shows the trail as a tile row
on the Worlds screen with a Claim button for the next tile; iOS shows the same card in the world
detail view.

## API

- `GET /api/bootstrap` and `GET /api/state` carry `trail` and `album` for the player.
- `POST /api/trail/claim` — player only; returns `{world, tile, tickets, crest, trail, album}`.

## Testing

`server/tests/trail.test.mjs` covers step counting (practice, course-linked focus, accepted
course, scored quiz), the claim rules (unreached 409, tile 0 400, unknown world 400, master 403,
double claim 409), the crest landing in the album and the verified-course stamp.
