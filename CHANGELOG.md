# Changelog

Every release of Ruda, patch releases included. The changelog inside the game (opened by the version label on the start screen) lists only the minor versions, the ones players notice; see [docs/UPDATE_GUIDE.md](docs/UPDATE_GUIDE.md).

## 1.4.4 (2026-12-25)

- Phones: the hotbar and the action bar swap through the drawer's edge: one slides down into it (on its side, into the left edge), then the other comes up out of it, instead of the action bar sliding in over the world.
- Phones: with the Select slot armed, the folded drawer's ear shows the Select icon, not the block.

## 1.4.3 (2026-12-25)

- New icons: the favicon is the power block as it looks in the game, and on a home screen it leans a little on the light stone floor, so it looks right where tablets and Android round or crop the icon.
- Phones and tablets: an Install button on the start screen puts Ruda on the home screen; on an iPhone or iPad it shows the steps (Share, then Add to Home Screen). After a save, Ruda asks the browser to keep the worlds for good.
- Buttons and slots show they were pressed, also on touch screens.
- The browser's bars take the floor's colour, light by day and dark at night.
- The browser tab names the open world, with a dot while it has unsaved changes.
- A yellow dot on the version label until the new version's changelog is opened.
- Phones: the drawer stays out while a paste or module is in hand, so the paste no longer jumps.
- Narrow phones: the start screen's tagline wraps centred and stays on the screen.
- Phones and tablets: dialogs and lists that scroll show a thin bar at their edge while there is more to see, so they no longer hide what is below.
- Phones: the Select slot stays inside the hotbar's frame.
- Phones on their side: the pause menu no longer scrolls a few pixels when all of it is in view.
- Phones on their side: Worlds runs to the screen's bottom edge, its last row scrolling clear of the home indicator.
- A new picture where a link to Ruda is shared: a small circuit from the game at night under the logo, which also survives a square crop.

## 1.4.2 (2026-12-24)

- Phones on their side: the modules panel shows a module beside its large preview, with smaller buttons.
- Touch screens: holding a finger on a block shows a disc closing in on it around the finger, and the block turns red, instead of a small ring hidden under the finger.
- Phones on their side: a paste or module in hand has its actions in one column; Controls, the changelog and Worlds give their lists the height; the start screen's About and version never cover the menu.
- Phones: the modules panel's buttons say Template and Copies, which fit a small phone.

## 1.4.1 (2026-12-24)

- Sounds are rendered once when audio starts and then only played back, so they cost less and are no longer cut short or lost in Firefox.
- With a wire in hand, dragging draws a straight line of wire, also on from a wire already there; it stops at the first block in the way.
- The held block's hotbar slot shows that clicking it again turns the block, as on touch screens.
- The action bar writes its keys short: ^C, ^X, ^V, Del.
- Phones: the hotbar drawer and the folded strip's ear have no border along the screen's edge, so their dark background seems to go on past it.
- Phones: after turning the phone upright, the hotbar drawer's ear sticks out as far as it should.
- Touch screens: Cut leaves the emptied area selected, so Paste stays on the action bar.
- Touch screens: a double tap no longer selects the hotbar's text.
- Safari: an empty floor no longer stands still while the view moves.

## 1.4 – Touch update (2026-12-23)

- Touch screens: Ruda plays on phones and tablets. Tap to place or use a block, hold to break it (or to write a label on an empty cell), drag to move the view and pinch to zoom. A label button writes a label with the next tap, also over a block. A module in hand is placed once, like a paste. Tapping the held block's slot again turns it. A Select slot in the hotbar selects areas; a paste or module in hand waits in the middle of the view, green where it fits, until Place. Undo and redo buttons in the corner, Save and Show whole world in the pause menu, and Controls lists the gestures. On a phone the hotbar is a drawer on the bottom edge that can be slid out of the way, the drawer follows a finger, the corner buttons are a strip along the top edge folded by its arrow (on its side the hotbar moves to the left edge and the strip to the right one), a world opens on the full screen (or, on an iPhone, the menu says how to add Ruda to the Home Screen), nothing hides under the notch or the browser bars, and the modules panel fills the screen, a list first and then the module tapped. The notice that Ruda needs a mouse and a keyboard is gone.
- Clicking the hotbar slot already chosen turns its block, as `R` does.
- Without a cursor over the world, a paste waits in the middle of the view above the hotbar rather than of the whole screen.
- The start screen says "Now Touchable!".

## 1.3 – Modular update (2026-12-03)

- Selecting with Shift + drag, with no mode to switch: drag the selection to move it, drag its edges to resize it, and copy, cut, paste, rotate or delete it with Ctrl+C, Ctrl+X, Ctrl+V, `R` and Delete. While something is selected or in hand, the hotbar slides away and an action bar shows what can be done, with its keys. Pasted areas follow the cursor as a ghost, red where they don't fit. The clipboard works across worlds.
- Modules: make a named module from a selection (`M`); its name is the label in its top left cell, and no two modules share one. `E` opens the modules panel to rename modules, write their descriptions, show where they are used and take them in hand; a module in hand places copy after copy. Copies are locked except their levers and buttons, and every change to the source happens in all of them at once. Modules can be nested, never inside themselves; one that is used can't be deleted. The modules panel shows a module's template or all its copies, and dissolves unused modules back into plain blocks. Double-clicking a copy jumps to its template.
- `Q` turns the cursor into the select cursor for the next click or drag, for selecting with one hand. Shift+F zooms to show the whole world.
- Undo and redo (Z, Shift+Z) work outside debug mode too. Undoing an area edit selects what it left; one the world has changed since is dropped with a warning instead of quietly undoing an earlier edit.
- Debug mode shows the selection and the module under the cursor. Its minimap is gone: zooming out shows more.
- File format version 3 (adds modules and instances). Older files still open.
- The start screen says "Now with modules!".
- The in-game changelog opens at the newest version, and its Done button stays in view below the list.

## 1.2 – Sound update (2026-11-29)

- Sounds: placing and breaking blocks, levers, buttons, delayers and labels, plus pistons, torches and buttons popping back up in running circuits. Only what is on screen sounds, circuits fade out when zoomed out, and busy circuits are held back so they don't turn into noise. Menu buttons click.
- Sound volume in the pause menu and a mute button next to the light/dark switch, remembered in the browser.
- The pause menu no longer has Save and Worlds… buttons: save with Ctrl+S, and reach Worlds… from the start screen.
- Controls… is only in the pause menu, no longer on the start screen.
- The start screen says "Now with sound!".

## 1.1.1 (2026-11-29)

- Zoomed out below 25 %, where a single cell is too small to aim at, clicks no longer place, break or use blocks, and no cell is highlighted under the cursor.

## 1.1 – Text update (2026-11-22)

- Labels: `T` writes a one-line note in the cell under the cursor, or edits the label there. Holding the left mouse button still for 1.5 s does the same without the keyboard. Labels scale with the zoom, hide when zoomed out below 50 %, are saved with the world and can be undone.
- Mouse buttons swapped: the left button places and uses blocks, the right button breaks them. Space and Delete click like them at the cursor.
- Debug mode pauses with `P` instead of Space.
- File format version 2 (adds labels and the time a world was created). Version 1 files still open; Ruda 1.0 rejects version 2 files as too new.
- The keys overlay scrolls with the arrow and page keys; the keys overlay, Worlds and the changelog use the game's own scrollbar.
- Errors when opening or importing a world are shown in a dialog, before any loading screen.
- Importing a world adds it to the list instead of opening it.
- Worlds from an older version are tagged in Worlds, and opening one asks before updating it.
- Firefox shows the game's scrollbar colours.
- In-game changelog entries get an icon.

## 1.0.3 (2026-11-20)

- Debug mode: undo and redo (Z, Shift+Z), time keys (Space to pause, `.` to step), a redesigned time bar and info box.
- The `?` keys overlay on every screen.
- A piston broken while the game is paused no longer leaves its head behind.
- The About and version buttons on the start screen show their focus ring in light mode.

## 1.0.2 (2026-11-19)

- A world with no blocks opens at 300 % zoom.

## 1.0.1 (2026-11-19)

- The site enforces HTTPS (the game needs a secure context) and its main host name.

## 1.0 (2026-11-18)

- First release: an endless 2D world with wires, crossings, levers, buttons, torches, delayers, lamps, power blocks, stone and pistons; worlds saved in the browser and exported as `.ruda` files; a blocky interface with light and dark looks.
