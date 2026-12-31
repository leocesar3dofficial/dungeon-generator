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

## Dungeon Generation Algorithm

The dungeon uses **seeded, randomized room growth**. It starts with a centered room, then repeatedly chooses an existing room and tries to attach a new room in a random direction with a straight corridor. It’s not a maze-carving algorithm; each successful addition connects one new room to one existing room, so the resulting room connections form a tree.

### Steps in pseudocode

```text
width  = clamp(user width, 20..48)
height = clamp(user height, 14..36)

seed = user seed, or generate a random seed
random = seededRandom(hash(seed))

create empty dungeon state

startRoom = standard room with independently random width and height (3 or 4)
place startRoom at the center
mark its cells occupied

area = width * height
targetRooms = clamp(round(area / densityDivisor), 7..30)
    where densityDivisor is 125, 88, or 65 depending on density

roomKinds = [standard, standard]  // standard is twice as likely
if linked rooms enabled:
    add linked-horizontal and linked-vertical
if grand rooms enabled:
    add grand

failures = 0

while room count < targetRooms
      and failures < targetRooms * 40:

    parent = randomly choose any existing room
    direction = randomly choose north, east, south, or west
    kind = randomly choose from roomKinds
    size = dimensions for kind
    gap = random integer from 1 to 5

    candidate = position new room in direction from parent,
                aligning their doors and leaving gap corridor tiles

    reject candidate if:
        parent already has a door in that direction
        candidate room crosses the map's interior boundary
        any candidate room cell is already occupied
        any corridor cell crosses the boundary or is occupied

    if rejected:
        failures += 1
        continue

    add new room
    mark its cells occupied
    carve the straight corridor and record door/corridor exits
    failures = 0

render the dungeon
```

Because the random generator is seeded, the same seed and settings reproduce the same layout. The placement and connection logic is in `makeDungeon`, with candidate validation in `candidateRoom`.