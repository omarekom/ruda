# Ruda – Specification

Ruda is a 2D, top-down, web-based redstone simulator inspired by Minecraft. It is **not** a 1:1 clone: the goal is a fun tool in which you can build real logic (up to something like a calculator).

The sections up to Debug mode describe what is implemented: version 1.0 and what came after it. Upcoming work is grouped into named packages without version numbers or order; a package gets a version only when it ships. Items are a plain feature list; design details live in [ARCHITECTURE.md](ARCHITECTURE.md). The release process is in [UPDATE_GUIDE.md](UPDATE_GUIDE.md).

## Playable core

World and camera

- Seemingly infinite 2D canvas (sparse, chunked world; hard limit 64 000 × 64 000 cells).
- Canvas 2D rendering, only visible chunks are drawn.
- A world with no blocks (every new world) opens at 300% zoom; others open at 100%.
- Zoom with the mouse wheel or the + and − keys (towards the middle of the screen; digit keys stay hotbar slots); pan with WASD / arrow keys or the middle mouse button.
- Shift+F zooms to show the whole world at once (its blocks, labels and modules) above the hotbar: out as far as needed, and in to fill the view, but not closer than 100 % unless the view already was. In an empty world it says "Nothing in this world yet".
- Crosshair cursor.
- Edge scrolling: moving the cursor to the edge of the screen pans the view. Not along the bottom edge under the hotbar and a little to its sides, where the cursor often slips while picking a block.

Editing

- Hotbar ("inventory") at the bottom, every block shown switched on (lever flipped, torch lit, button pressed, wire and delayer powered, lamp lit) so the red stands out; slots selected with number keys (1–9, and 0 for the tenth slot) or clicking. Clicking the slot already chosen turns its block, as `R` does. The order follows a circuit's signal: inputs, wiring, logic, outputs, then building: 1 lever, 2 button, 3 power block, 4 wire, 5 crossing, 6 torch, 7 delayer, 8 lamp, 9 piston, 0 stone.
- Left mouse button places the selected block, right mouse button breaks the block under the cursor. Blocks are placed only into empty cells; nothing is replaced.
- `R` rotates the held block. Holding the left mouse button and dragging also rotates it toward the drag direction. While a rotatable block is held, its slot's frame has arrowheads on two corners, as if it spun, since clicking the slot again turns it.
- A wire cannot be turned, so with a wire in hand dragging draws a straight line of wire instead: from the pressed cell along the row or the column the cursor went further along (the row on a tie) to the cursor, shown as ghost wires until the button is let go. It never bends; an L is two lines. The line stops before the first cell that is taken or locked (a module's copy), so it never runs through or past a block. A press on a wire already there starts the line in the next cell, to draw a wire on from it; a press on any other block draws nothing. The whole line is one edit, undone at once, and sounds as one wire set down. Dragging back into the pressed cell places a single wire. Touch screens have no lines: there a drag moves the view.
- Left-clicking a lever toggles it (and presses a button or cycles a delayer's delay).
- Keyboard aliases at the cursor: Space clicks like the left button, Delete like the right one. Each press is one click, the moment the key goes down; holding the key does nothing more, so the mouse stays free to move and click.
- Zoomed out below 25%, where a single cell is too small to aim at, the cursor highlights no cell and clicks neither place, break nor use blocks, so a stray click cannot change the circuit. Panning and zooming still work.

Labels

- Short one-line notes on the canvas (up to 80 characters). A label starts in a cell and runs on to the east, over whatever lies there; it is a layer of its own, not a block, so blocks under it keep working and pistons do not move it.
- `T` writes a new label in the cell under the cursor, or edits the label under the cursor. Without the keyboard: hold the left mouse button still for 1.5 s; a ring at the cursor fills up meanwhile (it shows only after a moment, so ordinary clicks never flash it), and the block is not placed. Moving the mouse cancels the hold. Pressing a lever, button or delayer never starts a hold. The text is typed in place; Enter keeps it, Esc cancels, clicking elsewhere keeps it, and an empty text removes the label.
- Right-clicking (or Delete) a label where no block lies removes it; over a block, the block is broken instead.
- Light text on a dark plate, the same in day and night. The plate always fits in the label's row of cells, so it grows and shrinks with the zoom, smoothly and without jitter. Zoomed out below 50%, where the text would be too small to read, labels are hidden, and `T` says to zoom in instead.
- While a label is being typed, the field starts wide enough for a short label and grows with the text.
- Labels are saved with the world and undone like any other edit.

Blocks

- Power block – constant power source; powers its 4 neighbours.
- Lever – toggleable power source; powers its 4 neighbours when on.
- Wire – conducts power. Connects to wires, crossings, power blocks, levers, lamps and the front and back of torches.
- Crossing – lets a horizontal and a vertical wire pass through each other without connecting.
- Lamp – lit when powered; does not pass power on.
- Torch – directional inverter with 1-tick delay. Its input is the cell behind it; it powers only the cell in front of it. Drawn as a half-cell block plus a torch, to show the connection.
- Stone – inert block with no function (for pushing and walls).

Simulation

- Binary signal (on/off), no signal strength.
- Only wires and crossings carry signal. Other blocks (stone, lamps) never pass power on. Only the 4 direct neighbours count, never diagonals.
- Discrete ticks, 10 ticks per second, running continuously in real time (a frontend constant, not a user setting).
- The simulation pauses while the browser tab is hidden and continues without catching up on missed ticks.
- Deterministic: all components are evaluated simultaneously from the previous tick's state.
- The core library can also simulate instantly (without real-time pacing).

Other

- English UI.

## Saving

- Multiple saved worlds, with a world list: create, open, rename, delete (with confirmation), import and export.
- Worlds stored locally (IndexedDB).
- Explicit **Save** button (and Ctrl+S) with a saved / unsaved indicator.
- While a world is open, the browser tab is titled with its name (`My world · Ruda`), with a dot in front while it has unsaved changes (`• My world · Ruda`).
- "Unsaved changes" warning when closing the window; leaving a world with unsaved changes asks to save, discard or cancel.
- Background autosave as a safety net: every 30 s and when the tab is hidden, unsaved changes go to a separate recovery copy, never to the world's real save. Opening a world whose recovery copy is newer than its save offers to restore it.
- Export / import of `.ruda` files (minified JSON, world name and creation time included). An imported world is added to the list and marked there; it does not open by itself. A damaged file is repaired as far as possible (unreadable blocks and cells are left out) and a dialog says so, with the number of problems found. A file that cannot be imported (not a Ruda world, from a newer version) is explained in a dialog too.
- Worlds saved by an older version of Ruda carry an "Older version" tag on their card in Worlds (its tooltip says they open fine). Opening one asks first, gently: Ruda updates it to the current format, after which older versions can no longer open it; "Update and open" rewrites the stored world and opens it.
- Versioned file format with migrations from older versions to newer ones; files from a newer version are rejected with a clear message.

## Timing and inputs

- Delayer – a pure delay line, rotatable. Its output equals its input from `delay` ticks earlier, so every pulse comes out unchanged, just later. Delay is 1–4 ticks (new delayers start at 1); left-clicking a placed delayer cycles 1 → 2 → 3 → 4 → 1, and the change keeps the current output. Like a torch, it reads only its back and powers only its front. It shows the signals travelling through it.
- Button – momentary power source. Left-clicking powers its 4 neighbours for 10 ticks (1 s); presses while it is on are ignored.

## Pistons

- Piston – push only, no sticky variant, rotatable. Powered from its back and both sides, never from its front (head) side.
- Extends 1 tick after it gets power; when power stops it retracts 1 tick later. Retracting only pulls the head back; pushed blocks stay where they are.
- The extended head occupies the cell in front: nothing can be placed there and it does not conduct power (like stone). Removing either the piston or its head removes both.
- Only solid blocks are pushed: stone, power block, lamp and retracted pistons. They keep their state.
- Flat components (wire, crossing, lever, button, torch, delayer), extended pistons and piston heads cannot be pushed; one anywhere in the chain blocks the push.
- Pushes a chain of up to 12 blocks; if the chain is longer, would leave the world, or contains a block that cannot be pushed, nothing moves. A blocked piston tries again every tick while it is powered.
- Push animation.
- If two pistons would touch the same cell in one tick (pushing into the same cell, or one pushing the other), neither moves.

## Graphical interface

One game, in one blocky, game-like style.

Start screen

- Shown on every visit. The whole screen is a live preview of the game: a slow ring of delayers runs at reduced speed behind it, so one lamp at a time lights up and hands over to the next.
- In the middle the blocky **RUDA** logo and two buttons: **Play** (continues the last world, or creates a new one if there is none) and **Worlds…**. Controls are in the game's pause menu only. Nothing is focused when the screen opens; Tab (or an arrow) focuses Play first, then Tab goes on through Worlds… to the mute button and the light/dark switch, and the arrows reach them too.
- Bottom left, a faint **About** button opens a dialog: what Ruda is (a 2D simulator inspired by Minecraft's redstone, not a copy), that it is independent of Mojang and Microsoft, the contact e-mail, the GitHub repository and a download of this version's source as a `.zip`, laid out in a small table, and a note that the game was programmed with the help of Claude (`ruda_vN.N.zip`, made from the last commit by `pnpm build`).
- Next to the About button a faint version label (e.g. `1.0`) opens a changelog dialog: a short list of changes for every minor version, newest first, each headed by its number and informal name (`1.1 – Text update`; 1.0 has just its number), with a large icon for its main feature on the right that the text flows around (1.0 the power block, 1.1 a speech bubble, 1.2 a loudspeaker, 1.3 a chip). It opens at the newest version; only the list scrolls, with Done always in view below it. Until the player opens the changelog of the current minor version (on a first visit too), a small yellow square on the version label's corner says there is something new; it is remembered per browser. Patch releases are listed only in `CHANGELOG.md`. Versioning and the release checklist are in [UPDATE_GUIDE.md](UPDATE_GUIDE.md).
- Bottom right, on a phone or tablet where Ruda is not yet opened from the home screen, a yellow **Install** button (with a download arrow) puts it there:
  - on an iPhone or iPad it opens a dialog with the steps (1. Tap Share, with the Share button's picture; 2. Choose Add to Home Screen, further down the list, with its picture; 3. Open Ruda from the Home Screen) and why: it then opens like an app on the whole screen, and the worlds are safer, as a browser may delete a website's saved data after a week without a visit, but not an app's;
  - where the browser offers to install the page (Chrome, Edge, Samsung Internet on Android) it opens the browser's own prompt, and the browser's own install bar is not shown; where it offers nothing (Firefox), there is no button.
- After a world is saved, Ruda asks the browser to keep its data for good (persistent storage), so worlds are not cleared when space runs short; Chrome and Safari decide by themselves, Firefox asks the player.
- A link to the library (`#library`, `#admin`) opens it instead; nothing in the game links there for now.

The game

- Real time, simple and playful, with a deliberately blocky look: pixel fonts, bevelled grey buttons, a framed hotbar of plain dark slots; the selected one is marked only by a white frame reaching a little past the hotbar on every side.
- On screen only: the hotbar (no number hints; the keys still work; while an area is selected or something is in hand, the action bar takes its place, see Selecting), the name of the held block popping up briefly when it changes, and in the top right corner the modules button, the mute button, the light/dark switch and a menu button.
- The menu (button or Esc) pauses the simulation. It offers: back to game, controls, debug mode, the sound volume, start screen. Saving is Ctrl+S (with a short confirmation) and Worlds… is on the start screen, so the menu has no buttons for them. It takes the keyboard when it opens: arrows move between the buttons as they are laid out, Enter chooses. The start screen's buttons work the same way. Hovering a button with the mouse moves the focus to it, so only one button is ever highlighted and the arrows carry on from there.
- **Controls** lists every key and mouse action by section (movement, building, using blocks, game, selecting and modules, hotbar), each shown as a key cap. Building lists the label key T. The hotbar is one row with its number keys. Undo and redo are listed under game as Z and Shift+Z.
- **Keys overlay**: `?` on the start screen, in Worlds, in the game and in its menu overlays a short list of the keys that work there (in the game, debug mode's keys too while it is on, and the keys of what is going on, building or working on a selection, sorted into sections such as View, Building, Selecting and Modules, side by side where there is room); `?`, Esc or a click closes it. It does nothing while typing in a field or while a dialog, notice or the Controls list is open. While it is up, key presses do not reach the screen behind it. Every screen added later gets the overlay too, listing its own keys; every new dialog or notice turns it off while open.
- Opening a world shows a loading screen once it is sure to open: questions (restoring unsaved changes, updating an older world) and errors (a world that cannot be read, shown in a dialog) come first, without it. The loading screen: a plain dark backdrop, "Loading world", playful status lines and a filling bar. It stays up for at least 1.2 s on purpose, as part of the game feel, so no menu flashes by on the way in.
- **Block look (Workshop)**: 16×16 Minecraft-like textures seen from straight above. Solid blocks (stone, power blocks, lamps, pistons) have a dark pixel outline, a bevel and a shadow. The lever is a slide switch: a stone plate with a wooden slider, at the bottom when off and at the top when on, where the open slot behind it glows red. The piston is kept plain: a grey body with a groove the metal rod slides in and a wooden face plate at the front. Extending, the plate and the rod slide out together over one tick, smoothly (slow at both ends), as do the blocks it pushes; the rod always comes from inside the body, through the empty socket the plate leaves, and stays joined to the plate. Retracting is the same in reverse. Light glows on the floor: yellow around lit lamps, red around power blocks and other powered parts. Zoomed out, blocks and floor blend smoothly into their average colours, with no shimmering or moiré. The same look is used by the hotbar, world thumbnails, library previews and the start screen.
- **Light and dark**: in light, a bright, warm floor of smooth stone slabs; in dark, the same slabs at night, where the light pools stand out. One button shows the other variant and switches to it; the world fades smoothly from one to the other. The variant follows the system; a choice that differs from the system is remembered, and choosing the system's variant again forgets it. Menus, dialogs and the loading screen are dark in both. The browser's bars (where it colours them for a page) take the floor's colour of the variant shown.
- Phones and tablets are played by touch (see Touch screens).
- When the browser asks for reduced motion (`prefers-reduced-motion`), a notice warns up front that Ruda contains flashing; "I understand" dismisses it until the page is reloaded.
- Pressed, a blocky button sinks in (its bevel turns over and it turns blue), and slots of the hotbar and the action bar light up, so a tap on a touch screen shows it was taken.
- Dialogs (unsaved changes, delete) use the blocky look. A dialog about a file or world names it in quotes above its message, so it is clear what it is about. Text fields being typed in (world names, labels, search) are framed in the buttons' blue, with a matching text selection. Text in menus is large, for easy reading.

Worlds

- **Worlds…** (from the start screen) shows the worlds as a grid of cards on a calm dark backdrop: a thumbnail, the name and when it was last played, said the friendly way ("just now", "yesterday", "last week"). The most recently played come first.
- Resting the cursor on a card (or focusing it) for a moment slides a caption over the bottom of its thumbnail: when the world was created ("Created Nov 22, 2026"). Worlds from before creation times were kept have none.
- Clicking a card plays the world. Clicking the name renames it in place (Enter keeps, Esc cancels). A small delete button on the card asks before deleting. Each card can also export its world as a `.ruda` file.
- The first card creates a new world; **Import** next to the search field adds a `.ruda` file as a new world to the list. A search field filters the worlds by name.
- No two worlds share a name: a world created, imported or renamed to a name already in use is numbered like in Minecraft, `New world (1)`, `New world (2)`; a name that is already numbered gets a fresh number (`Showcase (1)` → `Showcase (2)`), not a second one.
- Fully usable with the keyboard: nothing is focused when the screen opens; Tab, an arrow or Space marks the first world, arrows move between cards, Enter plays, F2 renames, Delete deletes, E exports, I imports, `/` focuses the search, Esc leaves the search field (keeping the filter) or else goes back. Tab moves only between the cards and the bar; the rename, export and delete buttons on a card have their keys instead. Keys are listed once, in a line under the cards (Space is left out there; arrows already mark the first world), and written in square brackets where shown elsewhere (`[/]`).

Naming

- Ruda uses its own names, not Minecraft's: the constant power source is the **power block** (`power_block`).

Still to design:

- UI icons and further tuning of block visuals.

## Sounds

Short mechanical sounds (clicks, latches, small pieces of metal, sliding parts), synthesized in the browser with Web Audio, so there are no sound files. They are rendered once when audio starts (three variants of each, which take turns) and then only played back.

- The player's edits: placing and breaking blocks (flat components sound smaller and lighter than solid blocks), flipping a lever (up and down sound different), pressing a button, changing a delayer's delay (higher for a longer delay), writing a label (a rubber stamp). Undo and redo are silent.
- The circuit by itself: pistons extending and retracting (a heavy slide, with no knock of a block set down), torches lighting and going out (a clockwork tick and a lower tock, so a torch clock ticks like a clock), buttons popping back up when their time is over. Delayers passing a signal and wires are silent.
- Only what is on screen sounds, and circuits fade out smoothly as the view zooms out: full volume at the closest zoom (300%), quieter by the same amount with every zoom step out, silent at 25% and below. The player's own edits always sound.
- A busy circuit does not turn into noise: each kind of sound plays at most once per frame, only a little louder the more blocks made it, at most 16 sounds ring at once, the same sound never restarts within 35 ms, and a compressor keeps the sum from clipping. Each play varies its pitch slightly, so repeats do not rattle.
- Sounds are placed left or right by where they happen on screen.
- Menu buttons click, everywhere in the game (start screen, Worlds, dialogs).
- In debug mode the same sounds play; at max speed the circuit is silent (the player's edits still sound).
- Volume: a slider in the pause menu, drawn like a game's options slider: a sunken track with "Sound: 70%" written on it and a raised handle in the buttons' look (in steps of 10%; dragging or clicking moves it, as do the left and right arrows, Home and End; up and down move on to the other buttons). A mute button next to the light/dark switch, in the game and on the start screen. Both are remembered in the browser; moving the slider unmutes, and unmuting at 0% goes back to 70%.
- Browsers allow sound only after the first click or key press, so nothing plays before it.

## Selection and modules

Selecting areas, copy and paste, and modules: an area of the world declared once and placed many times, where every copy follows the original. Everything happens on the canvas, by a few clear conventions explained in Controls, with no context menus or dialogs. Design details are in [ARCHITECTURE.md](ARCHITECTURE.md#modules).

Selecting

- There is no mode for selecting: the game counts on the keyboard and the mouse being used together. Holding Shift and dragging with the left button selects a rectangle of cells; Shift + click selects one cell. While Shift is held the mouse cursor is a pixel arrow with a small dotted frame, and what a click would select is outlined in blue under it (the cell, or a whole module copy), gliding from one to the next. Shift + drag also over an existing selection starts a new one.
- For one hand on the mouse, `Q` turns on the select cursor instead of holding Shift: the next left click or drag selects as it would with Shift. It turns off once a selection is started, or with `Q` again, Esc (which then does nothing else, as when it lets go of a selection) or choosing a hotbar slot.
- A selection is a light blue tint in a white frame with blue marching ants, with its size (`12 × 5`) above it. While an edge or a new selection is dragged, it follows the cursor exactly (a new one glides over from the old selection until it is dragged beyond its first cell, so Shift + click from one place to another glides); let go, it glides onto the whole cells it snapped to (its size label always shows those). Otherwise too it is drawn gliding, so it grows, shrinks and moves smoothly instead of jumping from cell to cell; so does a ghost being moved or pasted. Whenever a selection is made or resized, it grows to take in every copy of a module it touches, already while it is dragged (a press on a copy takes in the whole copy at once); if that makes it larger than 256 × 256, a warning says so at once.
- While something is selected, the left button works on the selection, with no Shift needed: its corners and the middles of its edges (where there is room) show round white handles, the same size at every zoom; the one under the cursor smoothly grows and turns blue, and dragging it (or anywhere along an edge) resizes the selection, the mouse cursor showing which way. Inside the selection the cursor is a hand and the selection lights up; grabbing it and dragging moves it, with everything in it, as a see-through ghost (the hand closes); it drops only where it fits, otherwise the ghost is red and the selection stays where it was. An empty selection moves and turns too.
- Outside the selection the cursor is a plain arrow instead of the building crosshair, and no cell frame or block ghost is shown: a click there only lets go of the selection and builds nothing, so the next click builds as usual. Levers and buttons are not used while something is selected.
- **Action bar.** While an area is selected, a bar with what can be done slides down into the hotbar's place, as if the two rode one strip with the bar just above the hotbar: the hotbar slides down off the screen and the bar, fading in, follows it down, so they never cover each other: Copy (Ctrl+C), Cut (Ctrl+X), Paste (Ctrl+V), Rotate (R), Make module (M), Delete (Delete) and, set a little apart, Deselect (Esc; its tooltip says a click outside the selection does it too). Each is a slot with a pixel icon, its name and its key, written short so the slots stay narrow (^C, ^X, ^V, Del), and can be clicked; one that cannot be used right now (Paste with an empty clipboard) is greyed out. Once nothing is selected, the strip slides back up, the bar fading out above. With a paste or a module in hand the bar shows only what can be done with it: Place (or Place copies, with a left click, shown as a hint, not a button), Rotate (R) and Let go (Esc).
- Esc lets go of a paste in hand, otherwise of the selection; with nothing to let go of it opens the menu. The right mouse button does the same without the menu. Choosing a block (a number key) lets go of the selection and anything in hand and brings the hotbar back. If the game loses the mouse in the middle of moving a selection (a panel opens), the move is not done.
- Ctrl+C copies, Ctrl+X cuts and Ctrl+V pastes. While something is selected, Delete deletes it (or throws away a paste in hand) and `R` turns it in place, about its centre, or the paste in hand, by 90° clockwise; otherwise these keys break and turn blocks as usual. Ctrl+C, Ctrl+X and M with nothing selected say "Nothing selected: Shift + drag selects an area"; Ctrl+V with an empty clipboard says "Nothing copied yet". A selection with an odd difference between its sides cannot turn exactly about its centre; it shifts by half a cell the same way back and forth, so turning it again and again never wanders off.
- Paste puts a ghost of the clipboard on the cursor, held by its middle (in the middle of the view until the cursor comes back over the world); the cursor shows an arrow with a dotted frame and a plus, and the action bar says what can be done. A click places it once (an empty one is just let go of), and what was placed becomes the selection, ready to be moved, turned or resized; pasting again places another copy. Like single blocks, it goes only into empty cells: where any cell is taken, the ghost is red and a click only says "Doesn't fit here". A module copy needs its whole area empty, also where its source has no block or label, since it is built from the source; so does a source with copies when it is moved. Copy and Cut confirm with the size they took ("Copied 12 × 5").
- Copied areas keep their blocks' state and their labels. An extended piston whose head lies outside the selection is copied retracted, and a lone head is left out; deleting or cutting part of a piston removes both halves, as breaking does.
- A selection is at most 256 × 256 cells. Pasting, deleting, moving or rotating an area is one edit, undone in one step.
- The clipboard is kept across worlds while the game is open (not over a reload), so areas can be copied from one world to another. Module copies arrive as plain blocks in another world, and also in the same world once it has been closed and opened again: a world numbers its modules only while it is open, so a number from before could name a different module by then.

Undo

- **Undo and redo**, in the game itself (before this update only in debug mode), of the player's edits (placing, breaking, flipping levers, changing a delayer's delay, area edits, making, renaming and dissolving modules; button presses are not undone, and neither are module descriptions, which are typed in the modules panel, where the text field has its own Ctrl+Z): undo with Z or Ctrl+Z, redo with Shift+Z or Ctrl+Shift+Z. Each press briefly flashes a short message at the top of the screen, where "World saved" appears, so a key pressed by mistake does not go unnoticed: "Undo" or "Redo". When there is nothing left, an orange warning says so: "Nothing left to undo", "Nothing left to redo", or "Can't go further back: only 100 steps are kept" once older ones were dropped. The same message pressed again pops once more instead of just staying. Warnings (also a failed save) are orange, confirmations green, both on a dark plate so they read over any part of the world. Each message stays up long enough to be read: short ones about 1.4 s, longer ones longer (by their length, at about 15 characters a second, up to 8 s). Every edit since the world was opened is remembered, the last 100; saving keeps the history and leaving the world forgets it. Undo removes a placed block, puts a broken block back with its state (an extended piston comes back retracted), and flips a lever or a delayer back. The world keeps running meanwhile, so an edit that can no longer be reversed (its block was pushed away by a piston) is skipped and the one before it is undone instead. An area edit is not skipped over like that, since the one before it could be far away: it is dropped with a warning ("Can't reverse that area edit: it changed since. Press again for the one before"), and the next press goes on. What a module copy's own pistons did inside it never stands in the way. Undoing or redoing an area edit selects what it left (the area moved back, a deleted area restored).

Modules

- **Make module** (`M`, or its slot on the action bar) turns the selection into a module's _source_: the area gets a soft tint in the module's own colour and a thick dashed frame, as a template still being built, and goes on being built in as usual.
- **Every module has a name: the label in the top left cell of the area.** Make module first opens typing the name right there, as `T` does, with the label already in that cell, if any; the module is made once the name is given (making it and naming it are one edit); with no name given (an empty one, or Esc) nothing is made and a message says "A module needs a name". Renaming a module is editing that label with `T`. The name cannot be removed ("A module needs a name"), also not by deleting or moving part of the source with that cell; deleting the whole source takes the name with it. No two modules share a name, also when they differ only in case: a name another module has is refused ("There's already a module called Adder"). In the modules panel a name that cannot be kept stays in the field with the reason under it.
- `E`, or a button in the top right corner, opens the **modules panel** over the game (the simulation keeps running). On the left, a card per module, the most recently made first, with a preview of its source, its name, size and how many times it is used ("Used 3x"); clicking a card (or the arrows) chooses it, double-clicking takes it in hand. Opened again, the panel chooses (and focuses) the module chosen last time, while the world stays open. On the right, the chosen module: a larger preview, its name, size and uses, and its **description**, typed right there (several lines, up to 2000 characters; the field grows with the text and then scrolls). Clicking the name edits it in place (Enter keeps it, Esc gives it up); it is the label in the template's top left cell, so this is the same as editing that label with `T`. Along the bottom: **Place** (or Enter on a card) takes the module in hand; **Show template** (or T) closes the panel and brings the module's source (the template) into view, to be edited there, and makes the module blink, as double-clicking a copy does; **Show uses** (or U) closes it, zooms out as far as needed to see all its copies at once, nested ones too, and makes them blink (greyed out while it is not used, with a tooltip saying so). The uses counted on the cards ("Used 3x") are only the copies placed directly, also inside other modules' sources, while Show uses shows also the copies those bring along inside copies of the outer module: those follow from the outer module's uses and cannot be removed on their own. Both zoom out only as far as needed (never in) and keep what they show in the part of the screen above the hotbar. Selecting the template is done in the world, with Shift + drag; **Dissolve** (or Delete) turns a module that is not used back into plain blocks, leaving its blocks and labels where they are (undone like any edit); while it is used, the button is greyed out and its tooltip says how many copies to remove first; **Done**, a click beside the panel, `E` or Esc close it. Tab and Shift+Tab go round the cards, the fields and the buttons and stay in the panel; while typing, only Tab and Esc are not part of the text. The panel's keys are in the `?` overlay. With no modules yet, the panel says how to make one.
- With a module in hand, a ghost follows the cursor and every click places another copy, left unselected, until Esc, the right mouse button, Let go on the action bar or choosing a block lets go of it. Shift+E takes the module last taken in hand again, without the panel (with none yet, a message says to choose one with E).
- A placed copy (an _instance_) has the same tint, the name in its top left cell (even when turned) and a thin solid frame, as it is fixed, so the source stands out by its dashed one. Its blocks cannot be placed, broken or changed, and its labels not edited; trying shows a short message ("Part of module Adder"). Levers and buttons in it can be used: they are its inputs, and every copy has its own state. **Double-clicking** a copy (anywhere but on a lever or button) brings its template into view, where it can be edited, and makes the module blink: the first click still says "Part of module Adder", the second jumps instead. Only the view changes; for half a second after the jump clicks edit nothing, so a click still on its way does not land in the template.
- Every change to the source (placing, breaking, changing a delayer's delay, labels) happens at once in every copy. Each copy runs on its own: torches, delayers, levers and pistons in it keep their own state, and flipping a lever in the source changes only the source. Pistons can push blocks in a copy to other places than in the source, so a change to a source with pistons rebuilds its copies whole: pushed blocks go back to where the source has them, and a piston whose head is in the way retracts (and pushes again if it is still powered).
- The interface is the whole edge of the area: wires outside connect to the blocks on its border as they would to any block. Pistons never push blocks across the border of a source or a copy; the border acts as a wall for them, in both directions. A paste or move that would put an extended piston on one side of a border and its head on the other is refused ("The border would split a piston").
- Areas of modules and copies never overlap, except copies lying wholly inside a source. The top left cell of a source holds its name, so no copy may lie there ("A module's top left cell holds its name, so no copy can lie there"). Selecting part of a copy selects all of it; a copy is removed by deleting it whole.
- Copying an area that contains copies pastes further copies of the same modules, built from their source as it is now. Copying part or all of a source pastes plain blocks. Moving a whole source moves the module with it; a whole source cannot be turned ("A module's source can't be turned").
- Copies can be nested: a source may contain copies of other modules (a full adder made of half adders), and a change to the inner module reaches its copies inside copies of the outer one. A module can never contain itself, directly or through other modules: such a paste or move is refused with a red ghost and a message ("Adder can't contain itself").
- A module whose copies still exist cannot be deleted: the message says how many there are ("Adder is used 3x – remove its copies first"), and the copies blink briefly. Once it has no copies, deleting its whole source area deletes the module.
- In debug mode the information text also shows the size and corner of the selection and the module the cell under the cursor belongs to (name, number, source or copy).
- Worlds with modules are saved in file version 3; older worlds open as before. Opening a world brings every copy in step with its source, in case the file was damaged or edited by hand; copies of sources with pistons are left as saved, since their pistons may have moved blocks.

## Touch screens

Phones and tablets are played with fingers, with everything the mouse and the keyboard do within reach. Fingers (and pens) work on any device; what the interface shows follows the main way of pointing (`pointer: coarse`): on a touch screen it shows buttons for what keys do elsewhere and leaves out key hints.

The world

- A tap places the held block, or flips a lever, presses a button or changes a delayer's delay. The block goes down when the finger lifts, only if it stayed still, so starting to drag places nothing.
- Holding a finger still for half a second breaks the block under it. Meanwhile the finger would hide anything drawn at it, so the hold shows around its cell, only after 0.2 s, so that neither a tap nor a drag of the view (which gets going sooner) ever shows it: a see-through white disc fades in far around the cell and closes in on the cell's middle, ending as large as the cell, and the block turns red, slowly at first. Where there is no block it writes a label, or edits the label there, once the finger lifts (the disc stays on the cell until then; only a field opened by the lift may bring up the on-screen keyboard); emptying its text removes it. Where the device can, it buzzes briefly once the hold has done its job.
- The **label tool** (a button in the corner) is the plain way to labels: tapped, it lights up, a message says "Tap a cell to write a label, or a label to edit it, even over a block", and the next tap writes a label there or edits the one there, also over a block. It turns off once used, and with a hotbar slot or the Select slot.
- One finger drags the view; two fingers zoom and drag it. There is no cursor, so no cell is highlighted and the view does not scroll from the screen's edges.
- A double tap on a module copy brings its template into view, as a double-click does.
- Turning the held block: tapping its slot again (its frame has the arrowheads, as with the mouse).
- Typing a label, the view moves its cell into the top quarter of the part of the screen the interface leaves clear first, so the on-screen keyboard does not cover it; the keyboard's Enter key says Done. A label starting in the right part of that clear part is brought to its left third first, so it has room to grow, and one under the strip or the drawer is brought out from under it; the field never runs past the screen's right edge or under the strip there (a longer text scrolls inside it), and the page never jumps or zooms in to it.

Selecting

- A **Select** slot at the end of the hotbar, set apart from the blocks, does what `Q` does: tapped, it is framed in blue and the next drag on the world selects a rectangle (a tap selects one cell or a whole module copy).
- With something selected, a finger on the selection moves it and a finger on its edges or corners resizes it; the edges can be grabbed from further away than with the mouse. A tap outside the selection lets go of it, and a drag outside it moves the view. Holding a finger outside the selection does nothing. There is no Ctrl+V, so Cut leaves the emptied area selected, with Paste on the action bar.
- A paste or a module in hand stays fixed in the middle of the view above the hotbar while the world is dragged under it. Its frame is green where it fits and red where it does not, and **Place** on the action bar puts it down (greyed out where it does not fit; a tap on it then says "Doesn't fit here"). A module is placed once too, as a paste is, and the copy becomes the selection: left in hand, its ghost would wait on the copy just placed, red, and leave the player wondering. Another copy is Copy and Paste of the selected one.

The interface

- Debug mode is not offered: the pause menu has no button for it, and Controls does not list it. In its place the menu has **Full screen** (Leave full screen while on it); see Full screen below.
- The corner gains **Undo** and **Redo** buttons and the label tool, before the modules button. On a phone all of them (Undo, Redo, the label tool, modules, mute, light/dark and the menu button) are a strip along the top edge (along the right edge with the phone on its side). An ear with an arrow hangs from the middle of the strip; tapping it folds the strip away but for the ear, and tapping it again brings it back. Tapping is the main way, but the strip and its ear can also be dragged, as the hotbar's drawer can. It stays open while the world is used (undo is often pressed a few times in a row), and whether it is folded is remembered. The pause menu gains **Save** and **Show whole world**.
- The hotbar shows the Select slot; the action bar shows no keys, and Place is a button there. On a phone (a touch screen narrower than 600 px or lower than 500 px) the hotbar and the action bar lie on the bottom edge as a drawer: the blocks in two rows of large slots with the Select slot beside them as tall as both, the actions in rows of at most four. The two bars do not ride one strip there, as the action bar would cross much of the screen coming from above: the bar in view slides down into the edge, its ear with it, and then the other comes up out of the edge in its place. A finger can grab the drawer anywhere (its ear has grip lines) and slide it down and up; it follows the finger and, let go, settles down or up the way the finger was moving (back where it was after a short slide, and at the nearer end if the finger turned back). Down, it is hidden below the screen but for the ear, out of which the block in hand slides (the Select slot's icon instead while that slot is armed or an area is selected); tapping the ear also hides it and brings it back. With the phone on its side the drawer lies on the left edge instead, the blocks in two columns with the Select slot below them as wide as both, the actions in one column, or two when they do not fit (the selection's); it slides left and right, its ear on its right side, and the bars swap into the left edge and out of it. It stays where it is left, but comes back by itself when an area is selected or something is taken in hand, since the action bar is needed then. With a paste or a module in hand it cannot be put away and has no ear: Place is needed to go on, and folding the drawer would move the paste, which waits in the middle of the clear part of the view.
- Controls lists the gestures and buttons instead of keys, each with its picture (a finger's mark, or the button's icon), stacked beside the action on a solid backdrop. In Worlds the rename, export and delete buttons are always shown on the cards, the line of keys under them is left out, the search field leaves out its key, and on a narrow screen it gets a row of its own under Back and Import. The modules panel's hint says how to make a module by touch.
- On a phone the modules panel fills the screen and shows one thing at a time: first the modules as cards in two columns, with Done at the top; tapping a card opens that module, with Back to the list and Done at the top, its preview, name (tapped to rename), size, uses and description, and under them Place across the width, then Template, Copies and Dissolve (shorter names than elsewhere, so they fit a small phone), with a line saying why a greyed-out one cannot be used. With the phone on its side the module's preview takes the left half at full height (modules tend to be square), and its name, size, uses, description and actions the right half, Template, Copies and Dissolve in one row. Dissolving goes back to the list.
- Dialogs and lists that scroll (About, the changelog, Controls, Worlds, the modules panel) have a thin bar at their right edge for as long as there is more to scroll, showing where the view is, because a phone shows its own scrollbar only while the content moves and a player would not know there is more below. It only shows; it is not dragged. The pause menu has none: what is cut off there is plainly a cut button.
- Worlds runs to the screen's bottom edge; its last row scrolls up clear of the home indicator.
- Tooltips and hover highlights show only where there is a real hover, so a tap does not leave them stuck. The page itself does not zoom or pull to refresh.
- The page fills the whole screen, under a phone's notch, status bar and home indicator, and its height follows what is in view between the browser's bars. Everything that must be seen or touched keeps clear of the notch and the bars: the strip and the drawer reach to the screen's edge with their buttons and slots inside the safe part, folded, their ears still reach the edge with what is on them inside the safe part (none of them has a border along the screen's edge, so their dark background seems to go on past it), and every screen, panel and dialog is laid out on that part.
- Low screens (a phone on its side): the start screen keeps a band along the top and the bottom for its corner buttons, so the logo and the menu, which shrink with the screen's height, never run into About and the version. Controls and the changelog put their title and Done in one row above the list, so the list gets the height; Worlds puts its title in the row of Back, the search and Import, with smaller cards.

Full screen

- On a phone, opening a world (Play, a world in Worlds) puts the page on the whole screen, without the browser's bars, where the browser can do that. Leaving it (the system's back) is the player's choice; the pause menu's Full screen brings it back, and Leave full screen leaves it. Tablets have the same button but do not enter the full screen by themselves; a mouse and a keyboard have none (F11 does it).
- Safari on the iPhone cannot put a page on the whole screen: there Full screen opens the Home Screen steps (see Install below). Ruda has a web app manifest, so added to the home screen of any phone it opens as an app on the whole screen, and the menu then has no Full screen button.

## Debug mode

Extra information and control over time, for understanding and testing circuits. It keeps the game's look for buttons and titles, but shows its data in a monospace font, which reads much better than the pixel font.

- Turned on and off with `/` or from the menu; bottom right, an **Exit debug** button with its `/` key cap turns it off too. The game stays fully playable while it is on.
- Top left, a block of text like a game's debug screen, headed with the game version (e.g. "Ruda 1.0.2 debug"): tick, speed, measured ticks per second, the cell under the cursor (x, y) and the block there with its state (facing, on/off, lit, delay…; a crossing shows its horizontal and vertical channel separately, horizontal first, e.g. "on / off"; a delayer its delay and the signals travelling through it, output first, e.g. "4 ticks · 0110"), and the camera's position and zoom. The box keeps its width as the values change, so it does not jump.
- At the top in the middle, time control as a row of pixel-icon buttons in the game's blocky style: **step** (one tick), **pause**, **normal speed** (10 ticks/s), **fast** (3×, 30 ticks/s) and **max** (as many ticks as the browser manages). The chosen one looks pressed in and lit. Step works only while paused; otherwise it is greyed out and its tooltip says it is available only while paused. Keys: P pauses and resumes at the chosen speed, `.` steps one tick while paused (otherwise it does nothing); both are in the tooltips, Controls and the `?` overlay. Turning debug mode off returns to normal speed.
- Bottom left, switches for panels that are hidden by default, each with its key: **I** the information text, **C** the world's contents (block counts per type). They work with the mouse as well.

Still to decide: tuning debug mode; overlays such as chunk borders and highlighted wire networks; better keys if the letters clash with the game later.

## Upcoming

Packages of work, in no particular order.

### Modules, part two

- A module's own interface: a copy smaller than its source, showing only chosen pins and lamps from inside it (a digit display built as a module), with named pins.
- Changing the size of a source that is already used.
- Mirrored copies.
- Modules travelling with copied areas and creations between worlds. No separate library of modules: worlds stay self-contained, and copy and paste carries modules from one to another.
- Faster simulation of modules used many times.

### Fill

Building many blocks at once, for quick wiring (a one cell wide strip of wire) and walls or rows of lamps, as the counterpart of deleting a selection.

- **Fill** (`F`, or its slot on the action bar) asks which block, every time, so nothing has to be remembered: the action bar slides away and the hotbar comes back in its place with "Fill with…" above it. A digit key or a click on a slot fills at once (`F`, `4` lays a strip of wire); hovering a slot shows ghost blocks in the cells it would fill; `R` turns the block first (a strip of delayers becomes a delay line); Esc or `F` again goes back to the action bar without filling.
- Only empty cells are filled, as nothing is ever replaced, and copies of modules are skipped, as they are locked; a module's source is filled like any area. The whole fill is one edit, undone at once, and the selection stays, so filling again or undoing and choosing another block is quick.
- Not planned: digit keys filling straight away while something is selected (they mean going back to building), and dragging to lay blocks other than wire along the way (dragging aims a rotatable block; only wire, which does not turn, draws lines).

### Library

Built, but **currently switched off in the app** (`LIBRARY_ENABLED` in `App.vue`; the UI and backend are complete, nothing links to it). A shared library of creations in its own tab next to **Your worlds**. It is a separate module: it exchanges only `.ruda` text with the game. Still to design: where the library and sharing a creation appear in the game. Both stay; for now the library is reachable only by its link and the built-in creations only through it.

- Browse published creations as cards with a live preview, title, author, date and description. Built-in creations ("From Ruda") come first, community creations newest first.
- **Copy to my worlds** adds a creation to the player's worlds; the copy can then be opened from the card.
- **Share a creation**: pick one of your worlds, give it a title, your name and an optional description. No accounts. Submissions wait in a queue and appear only after the admin approves them. At most 5 submissions per client and hour; a hidden field traps bots.
- Admin view at `#admin` in the Library tab: password login, preview and approve or reject waiting submissions, take down published creations.
- Built-in creations, built and tested in code: block tour, logic gates (NOT, OR, NOR, AND, NAND, XOR), clocks, light chaser, pulse tools (edge detectors, delay line), memory cell (latch), adders (half, full, 2-bit), piston switches, lamp sign.
- Backend: PHP 8.1+ with SQLite on ordinary PHP hosting (see `apps/library-api/README.md`).

## Future

Ideas, not committed:

- Keyboard shortcuts across the game, to tune: consistent keys on every screen (Import and Back in Worlds have keys but no labels on their buttons); the `?` overlay is a first step.
- Guidance when starting: a short tour (coach marks pointing at parts of the screen) so new players get to know each mode's interface.
- Czech localization (strings kept in locale files from the start). [Mby waste of time and confusing only]
  - Check that the fonts (Silkscreen, VT323) have Czech and other national characters (ř, ů, ß, …) and pick or add fallbacks where they don't; labels can already hold any text.
- images in changelog for each version, optional actually
- propper in game docs with visuals
- Sticky pistons.
- Delayer locking: a delayer powered from its side by another delayer holds its output.
- Observer, comparator and other components. (mby not needed)
- Multiplayer: one client hosts, others join (see ARCHITECTURE.md).
- Fully playable with only a keyboard or only a mouse (the default is both together).
- Debug mode on touch screens (switched off there for now: its panels and time controls do not fit a phone).
- Simulation in a Web Worker.
- Running worlds headless from a file (CLI / library use).
- A 3D flat world, multiplayer included, controlled like Minecraft (first-person movement and building).
- Cross-browser rendering checks: test the display in both Chrome and Firefox.
- Advanced wire placement, e.g. laying parallel wires at once in debug mode?
- 'holes'/portals in debug mode lets player connect a wire to the grid anywehre on the field, by specifying id [a-zA-Z0-9 and -_]
- campaign mode; learning basics of CPU architecture
- sounds do not work that well in Firefox
- spawn coords setting in debug for controlling what appears whan player loads the world
- handling the edgecases:
  - world borders
  - world tick timer overflow
  - hard simulation should be non-blocking
  - more?
- make thumbnails work better
- better Undo UX

- why it runs so bad in Firefox?
- multiple lights create yellow glow
