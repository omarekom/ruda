# Architecture

## Packages

```
ruda/
  docs/
  packages/
    core/       pure TypeScript, no DOM: world, blocks, simulation, (de)serialization, migrations
    creations/  built-in library creations drawn from ASCII maps, with behaviour tests
  apps/
    web/          Vue 3 + Vite: game, hotbar, menus, saving, import/export, library tab, i18n
    library-api/  PHP + SQLite backend of the library (seed file generated from creations/)
```

The core knows nothing about the UI, storage or real time. Persistence and tick pacing (10 ticks/s) are the app's job. The core can step the simulation instantly.

## World

- Sparse and chunked (e.g. 32 × 32 cells); a chunk exists only if it contains a block.
- Limit 64 000 × 64 000. Chunk keys fit into a single number. The world is never stored densely.
- A block is a type plus a small data-only state (rotation, lever on/off, repeater delay).
- The block registry is a table in code mapping each type to its look and behavior.

## Simulation model

- Binary signal; a connected group of wires is a single node (a _network_). A crossing has two independent channels, horizontal and vertical; each joins the network on its axis.
- Sources (power block, lit lever, lit torch front) power adjacent cells. Only wire networks carry power further; other blocks never conduct.
- A torch's (and delayer's) input is its back neighbour; it outputs only to its front neighbour.
- Blocks with a delay (torch, delayer, button) define a `tick` in the registry: their next state from the power entering each side. Each also declares which sides it reads. A block is evaluated only when a side it reads changes, or while ticking it again with unchanged inputs would still change it (a delay line still shifting, a button counting down).
- Edits are commands applied between ticks. Zero-delay parts (wires, crossings, lamps) settle immediately after a command or a torch change.
- Per tick, every torch is evaluated simultaneously from the previous tick's state (all reads happen before any write), so order does not matter and runs are deterministic. A newly placed torch starts unlit and updates on the next tick.
- Wires, levers, lamps and crossings have no delay. Torch, delayer and button (and later piston) have a delay of 1 tick or more.
- Only active parts are recomputed (event-driven), not the whole world: only torches whose input may have changed are evaluated, and only networks touched by a change are rebuilt.
- Torch lit state, delayer contents and button countdown are world state (they are saved); network power and lamp state are derived and recomputed on load.
- Labels change with one `label` command (an empty text removes the label); they take no part in the simulation.
- Player interaction is one `interact` command; the registry decides what it does (flip a lever, press a button, cycle a delay).
- Area edits and modules are commands too; see Modules.

## File format (`.ruda`)

Minified JSON. Blocks are grouped by type and state, with coordinates as a flat list:

```json
{
  "rudaversion": 2,
  "name": "My world",
  "created": "2026-11-22T17:03:00.000Z",
  "blocks": {
    "power_block": [0, 0, 5, 3],
    "lever:off": [2, 2],
    "torch:east:lit": [4, 4],
    "delayer:north:3:010": [6, 1],
    "button:0": [7, 7]
  },
  "labels": [
    [0, -2, "Clock"],
    [6, 1, "Delay 3"]
  ]
}
```

- The key is the block type followed by every state segment, in a fixed order (`type:state…`). States are always written explicitly: `lever:on` / `lever:off`, `torch:<north|east|south|west>:<lit|unlit>`, `delayer:<facing>:<delay>:<line>` (the line is one `0`/`1` per tick of delay, current output first), `button:<ticks remaining>`. Stateless blocks have no suffix.
- Pistons: `piston:<facing>:<extended|retracted>`, `piston_head:<facing>`.
- The value is a flat list of `x, y` pairs.
- `created` is when the world was first made, as an ISO 8601 time, kept through every save, rename and export. An imported file keeps its own; a file without one gets the time it is imported. Worlds saved before version 2 may lack it.
- `labels` lists `[x, y, text]`: the cell the label starts in and its text (one line of 1–80 characters, no spaces at either end). It is left out when the world has no labels. Labels are not blocks: they live in their own layer of the world, a cell can hold both a block and the start of a label, and pistons never move labels.
- `modules` lists `[id, x, y, width, height]` (each source), with the description as a sixth item when the module has one and `instances` lists `[id, module, x, y, rotation]`, both sorted by id and left out when empty. An instance's blocks and labels are in `blocks` and `labels` like all others. Loading adds each module and instance only if it fits the rules (`checkLayout`): areas in the world and not cutting through each other, the module present, no module containing itself; the strict loader rejects the file otherwise, `repairWorld` leaves it out. The structure of instances is not checked against their source, since pistons inside a copy may have moved its blocks.
- Output is canonical: keys and cells are sorted, so the same world always gives the same file.
- `rudaversion` is the file version, which also marks the file as a Ruda world. Version 3 added `modules` and `instances`. Version 2 (Ruda 1.1) added `labels` and `created`; its migration from 1 changes nothing, but a 1.0 app rejects a version 2 file as too new instead of silently dropping its labels. Loading runs a chain of migrations `vN → vN+1`. A file newer than the app is rejected with a clear message. Old migrations are never edited, only appended.
- Loading is strict: unknown blocks, bad coordinates or a cell listed twice reject the file (`parseWorld`, used for saved worlds).
- Importing uses `repairWorld`, which loads what it can and counts the problems: unknown blocks, bad or repeated cells and pistons without their other half are left out. Text that is not valid JSON (a missing comma, a cut-off file) is not repaired, and a file that is not a Ruda world or is newer than the app is rejected.
- Names have no namespace prefix.
- Worlds stored in the browser use the same format, so migrations apply to them too.

## Tooling

pnpm workspaces, TypeScript 6 (strict), Vite, Vue 3, vue-i18n, idb, Fontsource (self-hosted fonts), Vitest, ESLint, Prettier, tsx (scripts). Library backend: PHP 8.1+ with PDO SQLite, no PHP dependencies. The renderer lives in `apps/web/src/renderer` until there is a reason to split it out.

## Frontend

- Vue 3 renders only panels (hotbar, menus). The world is drawn on a canvas outside Vue's reactivity.
- Saving: IndexedDB (via `idb`) with two stores: `worlds` (the real saves) and `recovery` (autosaved copies of unsaved changes, keyed by world id). Saving a world deletes its recovery copy in the same transaction. `beforeunload` warns about unsaved changes.
- Only player commands mark a world as unsaved; torch ticks do not (their state is still saved with the next save).
- Strings go through i18n keys from the start (English only at first).
- `WorldScreen` owns the simulation, the `Game` (canvas, ticks, input) and saving, and shows `GameHud` over the canvas, plus `DebugHud` while debug mode is on.
- Pausing, single steps and speed live in the app's `TickLoop`, not in the core: the game pauses while its menu is open, and debug mode has its own controls, including a max speed that fills a fixed slice of every frame with ticks.
- Small per-browser settings (last world, a day/night choice that differs from the system) are kept in `localStorage` (`preferences.ts`); they are conveniences, so blocked storage only means nothing is remembered.
- Fonts are bundled from Fontsource packages, so the app makes no third-party requests.
- The page is laid out under a phone's notch and bars (`viewport-fit=cover`) and its height is `100dvh`. `style.css` gives the safe-area insets as `--safe-top`, `--safe-right`, `--safe-bottom`, `--safe-left` (and `--safe-padding`, `--safe-width`, `--safe-height`): every new screen, panel or edge-hugging control pads or sizes itself with them, and nothing uses `vh`.
- Ruda can be added to a phone's home screen (`manifest.webmanifest`), but it has no service worker on purpose: the installed app loads from the server like the site, so every release reaches it, and nothing can leave a player stuck on an old version. `.htaccess` has the page and the manifest revalidated on every visit and keeps the hashed assets for a year. Adding offline play would need a service worker with its own update flow; do not add one without that. `install.ts` keeps the browser's install offer (`beforeinstallprompt`) for the start screen's Install button and knows Apple's devices, which have only the Share menu's Add to Home Screen.
- The favicon and the home screen icons (`apple-touch-icon.png`, `icon-*.png`, a maskable one for Android) are painted by `apps/web/scripts/icons.ts` from the game's own power block texture, so they match the block in the game. They are committed; run the script again after changing the texture or the icons' look.
- `GameHud` reports to the game how much of each edge of the view the interface covers (`Game.covered`), so what the game brings into view, and the ghost of a paste waiting in the middle, stay in the clear part.

## Rendering

- A _skin_ is a complete visual style: canvas colours plus a look for every block type (`renderer/skins/`). The game uses the Workshop skin by day or at night (`theme.ts` picks one). The renderer, icons, previews and the start screen all draw through a skin.
- Skins get a per-cell seed, so texture variants stay the same in every frame.
- Textures never shimmer as their size changes. Enlarged, they are scaled up by the next whole factor without smoothing and then smoothed down the rest of the way ("sharp bilinear"), so texel edges move smoothly between pixels. Shrunk, they come from mipmaps (copies halved down to one pixel, each averaging 2×2 pixels); the floor also blends the two nearest levels, so it does not pop while zooming. Sizes are measured in device pixels, so high-DPI screens keep the detail.
- Switching skins (day and night) cross-fades: a still copy of the canvas is laid over it and faded out (`renderer/crossfade.ts`).
- Lighting is a pass in the renderer: lit lamps, torches, sources and powered wires each add a soft glow (a pre-painted sprite) into a small light buffer at a quarter of the screen resolution, which is then blended once under the blocks (added on dark skins, overlaid on light ones), plus a faint second time over the blocks on dark skins. Light from blocks just off screen is included so glows do not pop at the edges; at very small zoom lighting is skipped.
- The renderer draws a frame only when it would differ from the last one (camera, ticks, hover, ghost block, piston animation; edits, skin changes and resizes invalidate it), so an idle world costs almost nothing. The canvas is opaque, and solid blocks' outline and bevel are baked into their textures, so a block is one image.

## Sound

- `audio/voices.ts` synthesizes every sound as a small Web Audio graph (oscillators and filtered noise with short envelopes). `audio/voiceBank.ts` renders them all once, in one `OfflineAudioContext` pass, into buffers (three variants each, with different noise), so a play builds no graph and its envelope cannot be cut short by a start scheduled a little late (Firefox moves the audio clock in coarse steps). `SoundEngine` plays the buffers, varying the pitch by playback rate, through a master gain and a compressor and limits how many ring at once. The app has one engine (`audio/sound.ts`), which also holds the volume and mute settings and starts audio on the first gesture.
- The core knows nothing about sound. It exposes the blocks whose state changed during the last tick (`recentChanges`, transient like `recentMoves`); `Game` turns those in view into sounds (`game/gameSounds.ts`), gathered per frame so many blocks make one sound, and plays a sound for each player command it executes. `Game` depends only on the `SoundOutput` interface.

## Keys overlay

- The `?` overlay (`KeyHelp.vue`) shows the keys of the screen in front. A screen lists them with `useKeyHelp(() => rows)` during setup (`input/keyHelp.ts`); the getter may depend on state, like the game's menu or debug mode. Dialogs and notices call `useKeyHelpBlocker()` so `?` does nothing while they are open.
- Every new screen must call `useKeyHelp` and every new dialog or notice `useKeyHelpBlocker`, and the overlay's list must stay in step with the keys the screen actually handles.

## Undo

- `History` (core) wraps the simulation: it runs each player command and stores how to reverse it, as further commands, so undo works the same way over the network later. It is computed from the world just before the command runs (a removed block's state, a lever's or delayer's interaction repeated).
- The world keeps ticking between edits, so each reverse step remembers which block type its cell must hold; when that no longer matches (a piston moved the block), the step is dropped and the next one is tried.
- Area commands are undone and redone by patches; see Modules.
- The app keeps one `History` per opened world, inside `Game`.

## Mouse placement

One click places one block (no painting). Pressing the left button shows a ghost block, dragging sets its rotation, releasing places it. The right button breaks. `PointerInput` owns these primary and secondary actions; the keyboard aliases (Space, Delete) run them at the cursor as single clicks, so they never hold the mouse. Holding the left button still for `LABEL_HOLD_MS` writes a label instead (a timer started on press, cancelled by release or by moving a few pixels); the renderer draws the filling ring from the overlay.

Fingers and pens go to `TouchInput` (`PointerInput` takes only `pointerType === 'mouse'`). It is a small gesture state machine per finger: a press becomes a tap on lift, a long press after `LONG_PRESS_MS`, or a pan once it moves past a few pixels; a second finger turns it into a pinch (zoom about the fingers' middle plus pan), and a press that `grabsArea` (the select cursor is on, or it lands on the selection or its edges) drives the same area press, drag and release as the left button. It changes the world only through the game's actions, which issue commands as the mouse does. `touchUi` and `phoneUi` (media queries) decide only what the interface shows; the gestures work on any device. Every scroll area carries `v-scroll-cue` (`scrollCue.ts`), which on a touch screen keeps a thin bar beside it while it can scroll; the bar lives in the area's parent, so a dialog that would scroll itself (About, Install) has a scroll area inside it instead.

## Modules

- A module is an area of the world (`ModuleArea`: id, x, y, width, height), its _source_. Its description is a layer of the world of its own, by module id, set by the `describeModule` command, which `History` does not record (it is typed in the modules panel, whose field has its own undo). Descriptions stay when their module is removed, so undoing the removal brings it back with its description; only those of modules in the world are saved. Its name is not stored: it is the label in the area's top left cell. Every module has one, unique ignoring case (`sameName`): a `label` command on a source's corner and a patch (`checkNames`) that changes a module's name are refused with `name_required` or `name_taken`; only changed names are checked, since the others were checked when given. Loading leaves out a module without a name or with a taken one. An _instance_ is `{ id, module, x, y, rotation }` (rotation in quarter turns clockwise). Its blocks and labels are real blocks and labels in the world, so the simulation, rendering and sounds treat them like any other, and every instance keeps its own state. Ids only grow (`nextModuleId`, `nextInstanceId`), so the same edits always give the same ids.
- The world keeps modules and instances as a layer of their own, next to blocks and labels. `modules.ts` derives everything else from them and caches it until they change (`moduleVersion`): a grid index from cells to areas, the source holding each instance, and the _placements_ of a module, every place its structure appears, including copies nested in instances of other modules (composed from the instance chain, `path`).
- Areas: sources never overlap; instances never overlap; an instance lies either wholly inside one source or outside all of them.
- Structure versus state (`sameStructure`): an instance holds the same block types, facings and delays as its source, turned; lever positions, lit torches, delayer contents, button countdowns and piston positions are per copy. Labels are turned too, except the name, which stays top left. Every label cell of a copy has one placement deciding it (`labelTarget`): labels inside an instance nested in the source are left to that instance's own placements, and a nested placement leaves the name cells of the copies around it (`Placement.reserved`) to them, so the order of syncing never matters.
- **Syncing is part of executing a command, in the core.** After a command changes cells or labels of a source, each changed cell is brought in step in every placement of that module (`syncCell`): a block of the same structure keeps its state, anything else takes the source's block. Nested copies need no chain of updates, since they are placements of the inner module themselves. Pistons move blocks in each copy on their own, so a copy of a source that holds a piston (or lost one in the command) may differ beyond the changed cells; such copies are rebuilt whole (`syncPlacement`), the same rule applied to every cell. Afterwards half pistons left by copies whose pistons were extended are mended. Commands on an instance's cells are refused (`locked`), except an `interact` that leaves the structure as it is (levers, buttons).
- An instance may not cover a source's top left cell (`covers_name`), where its name label goes; so a module's name is always a label of its own source, and no two names compete for one cell. With copies as large as their source this also makes containment cycles impossible; `findCycle` stays for copies smaller than their source (Future).
- Pistons treat the border of every source and instance (`areaKeyAt`, nested copies included) as a wall: a push chain may not cross it in either direction.
- Area commands: `paste` (a fragment at a position), `removeArea`, `moveArea` (to a corner, turned), `makeModule` (with the name, which it puts in the area's corner) and `dissolveModule` (ends an unused module, keeping its blocks). Each comes down to a `Patch`: exact content to remove and to add (blocks with state, labels, instances, modules, with ids). `checkPatch` validates it as a whole against the world (what it removes is there, what it adds fits, an added extended piston and its head lie in the same area, locked cells stay untouched, areas do not cut through each other, a removed module is unused, no module contains itself, added instances and moved sources land only on cells that are empty or that the patch empties) and gives a `Refusal` with a reason for the UI. Loading a file uses `checkLayout`, the same check without that last rule, since an instance's blocks are loaded before it. `Simulation.check` answers that for any command without running it.
- Applying a patch: remove, add, rebuild each added instance from its source (a fragment copied earlier may be stale) and mend the pistons that leaves half, then sync every changed source cell. `Simulation.lastPatch` is the patch as it turned out; `History` undoes an area command with its reverse (`remove` and `add` swapped, and `from` and `to`, the areas it took content from and left it in, which the app selects after undo and redo) and redoes it with the patch itself, so ids stay the same. A patch whose content time has changed since is refused and dropped, and undo stops there (`History.stoppedAtChange`) instead of reversing an earlier edit in its place; inside an instance it removes, though, it removes whatever is there now (`withCurrentInstances`), since the instance's own pistons move its blocks and its cells belong to it alone.
- Loading syncs every copy of a source without pistons (`followSources`), inner modules first.
- A source is rebuilt into its copies whole only when blocks change; labels alone are synced cell by cell, since pistons never move them.
- A _fragment_ is what the clipboard holds: blocks with their state, labels and instances (with the size they cover), relative to its top left corner. `rotateFragment` turns one, `moduleFragment` makes one holding a single instance, and `flattenFragment` drops its instances for pasting into another world. Pasted instances of modules the world does not have become plain blocks.
- Dependencies: the module whose source holds an instance contains the instance's module. `findCycle` runs over the containment graph whenever a patch adds or removes instances or modules, so a module can never contain itself, directly or through others.

## Selection (app)

- There is no selection mode. The left button works on areas when Shift is held (tracked by `KeyboardInput.shiftHeld`, so the cursor and the outline answer Shift before any click) or while an area is selected or something is in hand (`Game.areaInput`); a plain press outside the selection only lets go of it. The hotbar state shares with the HUD whether something is selected or in hand (`HotbarState.selecting`, `holding`) and which commands (`AREA_COMMANDS`) are available; `actionBarShown` decides when the action bar (`ActionBar.vue`) takes the hotbar's place. Both sit in one dock, whose span the HUD reports, so sliding them does not move it.
- `AreaTool` (`game/areaTool.ts`) holds the selection, a drag (selecting, resizing by an edge or corner, or moving) and the fragment in hand. It works with points of the world in cells with fractions, so edges can be grabbed; it turns them into commands and gives the renderer an `AreaOverlay`. Fit checks for the ghost are cached per spot and per world revision (edits and ticks).
- The clipboard is a module-level store in the app (`game/clipboard.ts`), so it survives switching worlds but not a reload. It remembers the open world it was copied in, as the object (module ids are not kept over closing a world, so the world's id would not do), and flattens instances anywhere else.
- A paste in hand (`AreaTool`) is placed once and then selected; a module in hand stays, rebuilt from its source for every copy.
- `Game` runs every player command through `Simulation.check` first and reports a refusal to the screen, which turns it into a warning (`game/refusals.ts`).
- The modules panel (`ModulesPanel.vue`, `E`) is an overlay screen with its own `useKeyHelp` rows; the game's input is off while it is open. Its previews are drawn like world thumbnails. A description is edited in a local draft and becomes one `describeModule` command when the field loses focus, another card is chosen or the panel closes; renaming there is a `label` command on the template's top left cell. `Camera.reveal` fits the template and every placement into the view for Show in world, zooming out only, into the part of the view the hotbar leaves free (`Game.hotbarTop`, reported by the HUD with the hotbar's span).
- The renderer tints sources and every placement under the blocks and frames them over the blocks (`renderer/areas.ts`), then draws the selection and the ghost.

## Library

- The library UI (`apps/web/src/library/`) is independent of the game. It talks to the rest of the app only through a `LibraryHost` interface (list worlds, load a world's `.ruda` text, add a world, open a world) and to the server through `LibraryApi`.
- The server stores each creation's `.ruda` text unchanged. It only checks the file's shape; the app fully validates a world when previewing or copying it, and the admin cannot approve one that does not load.
- Every request except `GET` carries the header `X-Ruda-Library: 1`. Another site cannot send it without a CORS preflight, which the server never allows, so this guards against cross-site requests; the admin session cookie is also `SameSite=Strict` and `HttpOnly`.
- Client addresses are stored only as keyed hashes, for rate limiting, and deleted after a day.
- Built-in creations are code (`packages/creations`). `pnpm --filter @ruda/creations export-seed` writes `apps/library-api/seed/creations.json`; a test fails if it is stale. `php bin/seed.php` adds new ones to a server without touching existing entries.

## Multiplayer (future)

One client hosts and is authoritative; others send edit commands and receive state. A browser cannot accept incoming WebSocket connections, so hosting needs either a small relay server (WebSocket) or WebRTC. This is an open decision. The design already helps: deterministic ticks and edits as serializable commands.

## Pistons

- A piston ignores power coming from its front (head) side. This lets a piston push a power block without being re-powered by it, and costs the simulation only one excluded input side.
- The extended head is its own block (`piston_head`) so every cell query stays a plain world lookup. It is never placed by the player; loading rejects a piston without its head or a head without its piston.
- The piston's registry `tick` only returns the wanted position. The simulation turns it into a _plan_: the cells the move touches (the piston, every destination cell). After all blocks have read the previous tick, plans that share a cell are dropped, so conflicts are order-independent; the rest are applied as ordinary cell edits.
- Each block type declares in the registry whether it is `pushable` (solid) or not (flat components). Pushed blocks keep their state; a block whose state changed this tick moves with the new state.
- The simulation exposes the moves of the last tick (`recentMoves`) so the renderer can animate them; this is transient, not world state.

## Coordinates

Cells are integers in `[-32000, 32000)` on both axes, origin at the centre. `x` grows east, `y` grows south (screen direction).

## Edge scrolling

Edge scrolling does not trigger over the hotbar or when the cursor leaves the window.

## Open questions

- How closely to follow Minecraft behavior in general (current stance: compatibility is not a goal).
