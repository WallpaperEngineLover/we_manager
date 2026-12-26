# steamworks.js vote and favorites patch

`steamworks.js` (the Node wrapper this app uses for all Steam integration) doesn't bind
`ISteamUGC::SetUserItemVote`/`GetUserItemVote` at all - confirmed by reading its actual source and
the `steamworks-rs` Rust crate underneath it, not just its published `.d.ts`. Without this patch,
`we_manager` casts votes via a raw FFI call to the flat `SetUserItemVote` C function directly
(see `voteOnItem()` in `src/main/services/steam.service.ts`), which works for casting the vote but
can't reliably read back whether Steam actually accepted it: `steamworks.js`'s native addon owns
Steam's manual-dispatch loop for this process and consumes every completed call's result as it
ticks (~30/sec), including ones made via raw FFI from outside it - so there's no way to get real
confirmation without going through `steamworks.js`'s own dispatch ownership.

These patches add `voteItem`/`getUserVote` to a `steamworks.js` build the same way its own
`subscribe`/`unsubscribe`/`getUserItems` are already implemented - registered through its existing
internal async-call tracking (`register_call_result`), so they resolve correctly with no race.
Once built and in place, `we_manager` detects and uses them automatically (see
`getPatchedVoteApi()` in `steam.service.ts`) - the app keeps working without this patch too, just
falling back to "trust the vote, sync later" instead of genuine confirmation.

Favorites (`ISteamUGC::AddItemToFavorites`/`RemoveItemFromFavorites`, the Workshop's "Favorite"
button) have the same problem and are in the same patches: `addFavorite(appId, itemId)` and
`removeFavorite(appId, itemId)`, resolved through `UserFavoriteItemsListChanged_t` (callback id
3407, `k_iSteamUGCCallbacks` + 7). Without them `we_manager` calls the flat C functions through
koffi and reports success once the call is enqueued, like votes. `build.sh` upgrades a clone that
only has the older vote-only patch.

Workshop queries also get Steam's publish and update date filters
(`ISteamUGC::SetTimeCreatedDateRange`/`SetTimeUpdatedDateRange`), which steamworks.js never exposed:
`timeCreatedStart`/`timeCreatedEnd` and `timeUpdatedStart`/`timeUpdatedEnd` (unix seconds) in the
query options. They work with every sort, unlike `rankedByTrendDays`, which only the trend sort reads.
A missing end is sent as `u32::MAX`, but Steam fails the whole query with that (generic failure), so
we_manager always passes both ends.

## The vendored build

`steamworks.js-0.4.0.tgz` in this folder is the patched module the app ships: `package.json`
depends on it (`file:patches/steamworks-vote/steamworks.js-0.4.0.tgz`), so every `npm install`/
`npm ci` gets it. Linux x64 only. It is built with zig against glibc 2.31, so it loads on the same
distros as the upstream 0.4.0 (that one needs glibc 2.34):

```bash
STEAMWORKSJS_BUILD=build STEAMWORKSJS_GLIBC=2.31 ./build.sh /tmp/swjs
cd /tmp/swjs/steamworksjs && npm pack --pack-destination /path/to/we_manager/patches/steamworks-vote
cd /path/to/we_manager && npm install
```

That needs zig (0.13 works, `pip install ziglang`), `cargo install cargo-zigbuild` and `patchelf`.
After a change to the patches, rebuild and commit the tgz with them: the CI job `steamworks-vote`
builds the patches from source and fails when their `client.d.ts` differs from the vendored one.

## What's in this directory

- `steamworks-rs-ugc.patch` - adds `UGC::vote_up_item`/`UGC::user_item_vote` and
  `UGC::add_item_to_favorites`/`UGC::remove_item_from_favorites` to the `steamworks` Rust crate (`Noxime/steamworks-rs`), mirroring its existing `subscribe_item`/`unsubscribe_item`
  exactly.
- `steamworks-js-workshop.patch` - adds the corresponding `voteItem`/`getUserVote`/`addFavorite`/`removeFavorite` napi-exposed
  async functions to `steamworks.js`'s own `src/api/workshop.rs`, mirroring its existing
  `subscribe`/`unsubscribe`.
- `steamworks-js-query.patch` - adds the date range options to the query options in
  `src/api/workshop_item.rs`.
- `steamworks-js-client-d-ts.patch` - adds the matching TypeScript declarations to `client.d.ts`.
  Not strictly required to apply by hand: `npm run build` regenerates this file from the Rust
  `#[napi]` annotations automatically. Kept here for reference/as a fallback.

All four were generated against and verified (`git apply --check`) to apply cleanly to:
- `ceifa/steamworks.js` at commit `80c5fd7c4958ba90cf87403c3f967b8a6d748473`, the one `build.sh` checks
  out (the version this project's `package.json` pins, `0.4.0`, predates these files slightly - a
  couple of unrelated functions were added upstream since - but the patch targets are unaffected).
  To move to a newer upstream commit, change `PINNED_JS_REV` in `build.sh` once the patches apply
  and the addon builds there.
- `Noxime/steamworks-rs` at the exact commit `steamworks.js`'s own `Cargo.toml` pins
  (`fbb79635b06b4feea8261e5ca3e8ea3ef42facf9`).

Built with `npm run build:debug` (the addon then lists `voteItem`, `getUserVote`, `addFavorite` and
`removeFavorite` under `workshop`). Votes were confirmed against real Steam; favorites have not been
clicked against a real Steam account yet.

## Building it (on your real machine, which has Steam installed and running - required by
## steamworks.js's own build)

```bash
# 1. Clone both repos somewhere, e.g. alongside your other private forks
cd ~/projects/private
git clone https://github.com/Noxime/steamworks-rs
git clone https://github.com/ceifa/steamworks.js steamworksjs
cd steamworksjs && git checkout 80c5fd7c4958ba90cf87403c3f967b8a6d748473 && cd ..
cd steamworks-rs && git checkout fbb79635b06b4feea8261e5ca3e8ea3ef42facf9 && cd ..

# 2. Apply the patches
cd steamworks-rs && git apply /path/to/we_manager/patches/steamworks-vote/steamworks-rs-ugc.patch && cd ..
cd steamworksjs && git apply /path/to/we_manager/patches/steamworks-vote/steamworks-js-workshop.patch \
  /path/to/we_manager/patches/steamworks-vote/steamworks-js-query.patch && cd ..

# 3. Point steamworks.js's build at your patched local steamworks-rs checkout instead of the
#    pinned git rev - add this to the END of steamworksjs/Cargo.toml:
cat >> steamworksjs/Cargo.toml <<'EOF'

[patch."https://github.com/Noxime/steamworks-rs/"]
steamworks = { path = "../steamworks-rs" }
EOF

# 4. Make sure you have: latest Node.js, Rust (rustup.rs), and Clang (needed by bindgen).
#    On Fedora/Nobara: sudo dnf install clang clang-devel
sudo dnf install clang clang-devel   # if not already installed

cd steamworksjs
npm install
npm run build:debug   # or `npm run build` for a release build - both work, release is smaller/faster
```

If it builds cleanly, `steamworksjs/dist/linux64/steamworksjs.linux-x64-gnu.node` and
`steamworksjs/client.d.ts` are the freshly built, patched artifacts.

## Trying a local change

The app already uses the vendored tgz (see above). To try a patched checkout before packing it,
point the dependency at the checkout for a while (`"steamworks.js": "file:../steamworksjs"`) and run
`npm install`, then pack it into this folder and switch the dependency back.

## Verifying it actually took effect

`getPatchedVoteApi()` in `steam.service.ts` detects the new functions at runtime - no config flag
needed. To confirm: like something in the app, then check the main process console log. There's no
explicit "patched build detected" log line today, but you can add one temporarily, or just trust
the behavior - once this is wired up, `voteOnItemAndConfirm()`'s patched branch runs, meaning a
returned `confirmed: true` is now a real answer from Steam, not an optimistic guess, and
`checkUserVote(itemId)` becomes available for a genuine on-demand "is this item already liked"
check (not yet wired into any UI - a good next step, since once this works it can replace the
whole crawl-based `votedUpCache`/`getVotedUpItemIds()` mechanism entirely for populating "liked"
state, not just for confirming a fresh vote).
