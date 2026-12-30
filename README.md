# Underkeep — Dungeon Generator

Underkeep is a browser-based dungeon map generator. It runs locally and has no build step or external dependencies.

## Run

Open `index.html` in a browser. Alternatively, serve the project directory locally:

```sh
python3 -m http.server 8000
```

Then visit <http://localhost:8000>.

## Use

- Set a dungeon seed to reproduce a map, or generate a random seed.
- Choose map dimensions from 20 × 14 to 48 × 36 tiles.
- Adjust room density and enable or disable linked and grand chambers.
- Use the grid and zoom controls to inspect the map, then select **Export PNG** to save it.
- Add point lights by setting their radius (1–8 tiles), intensity (10–100%), and color. Select **Place light**, then click inside a room. Repeat to add more; **Clear** removes all lights. Lights are included in PNG exports and reset when a new dungeon is generated.

## Custom tile images

Select a folder of PNG tiles with **Choose PNG folder**. Filenames identify the tile type and optional room exits:

```text
corridor-ns.png
room-ew.png
linked-h-ns.png
linked-v-ew.png
grand-nesw.png
```

Exit letters are `n`, `e`, `s`, and `w` in any order; use `none` or omit the exit suffix for no exits. Unmatched variants use the built-in art.
