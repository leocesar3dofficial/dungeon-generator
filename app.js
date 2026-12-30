"use strict";

const TILE_SIZE = 38;
const SVG_TILE_SIZE = 128;
const DIRECTIONS = [
  { name: "north", dx: 0, dy: -1, opposite: "south" },
  { name: "east", dx: 1, dy: 0, opposite: "west" },
  { name: "south", dx: 0, dy: 1, opposite: "north" },
  { name: "west", dx: -1, dy: 0, opposite: "east" }
];
const SVG_NS = "http://www.w3.org/2000/svg";
const canvas = document.querySelector("#dungeon-map");
const ctx = canvas.getContext("2d");
const stage = document.querySelector("#map-stage");
const seedInput = document.querySelector("#seed-input");
const widthInput = document.querySelector("#width-input");
const heightInput = document.querySelector("#height-input");
const densityInput = document.querySelector("#density-input");
const densityValue = document.querySelector("#density-value");
const doubleToggle = document.querySelector("#double-toggle");
const largeToggle = document.querySelector("#large-toggle");
const lightRadiusInput = document.querySelector("#light-radius");
const lightRadiusValue = document.querySelector("#light-radius-value");
const lightIntensityInput = document.querySelector("#light-intensity");
const lightIntensityValue = document.querySelector("#light-intensity-value");
const lightColorInput = document.querySelector("#light-color");
const placeLightButton = document.querySelector("#place-light-button");
const clearLightsButton = document.querySelector("#clear-lights-button");
const lightStatus = document.querySelector("#light-status");
const gridButton = document.querySelector("#grid-button");
const tilesetInput = document.querySelector("#tileset-input");
const tilesetStatus = document.querySelector("#tileset-status");
const clearTilesetButton = document.querySelector("#clear-tileset");
const zoomReadout = document.querySelector("#zoom-readout");
const dimensionReadout = document.querySelector("#dimension-readout");
const imageCache = new Map();
const customTileImages = new Map();

let mapState = null;
let zoom = 1;
let gridVisible = true;
let tilesetLoadId = 0;
let placingLights = false;

function hashSeed(value) {
  const text = String(value);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeRandom(seed) {
  let state = seed || 1;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeed() {
  if (window.crypto && window.crypto.getRandomValues) {
    const values = new Uint32Array(1);
    window.crypto.getRandomValues(values);
    return String(100000 + (values[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

function clampInput(input, minimum, maximum) {
  const value = Number.parseInt(input.value, 10);
  const clamped = Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : minimum;
  input.value = String(clamped);
  return clamped;
}

function roomDimensions(kind, random) {
  if (kind === "grand") return { width: 4, height: 4 };
  if (kind === "linked-horizontal") return { width: 6, height: 3 };
  if (kind === "linked-vertical") return { width: 3, height: 6 };
  const width = random() < 0.5 ? 3 : 4;
  const height = random() < 0.5 ? 3 : 4;
  return { width, height };
}

function createRoom(kind, x, y, width, height, id) {
  return { kind, x, y, width, height, id, doors: [], lights: [] };
}

function portIndex(length) {
  return Math.min(length - 2, Math.max(1, Math.floor(length / 2)));
}

function oppositeRoomDoor(room, direction, lane) {
  if (direction === "east") {
    const offset = portIndex(room.height);
    return { x: room.x, y: lane, direction: "west", offset };
  }
  if (direction === "west") {
    const offset = portIndex(room.height);
    return { x: room.x + room.width - 1, y: lane, direction: "east", offset };
  }
  if (direction === "south") {
    const offset = portIndex(room.width);
    return { x: lane, y: room.y, direction: "north", offset };
  }
  const offset = portIndex(room.width);
  return { x: lane, y: room.y + room.height - 1, direction: "south", offset };
}

function getDoor(room, direction) {
  if (direction === "east") {
    const index = portIndex(room.height);
    return { x: room.x + room.width - 1, y: room.y + index, index, direction };
  }
  if (direction === "west") {
    const index = portIndex(room.height);
    return { x: room.x, y: room.y + index, index, direction };
  }
  if (direction === "south") {
    const index = portIndex(room.width);
    return { x: room.x + index, y: room.y + room.height - 1, index, direction };
  }
  const index = portIndex(room.width);
  return { x: room.x + index, y: room.y, index, direction };
}

function candidateRoom(parent, direction, kind, dimensions, gap, width, height, id) {
  if (parent.doors.some((door) => door.direction === direction)) return null;
  const room = createRoom(kind, 0, 0, dimensions.width, dimensions.height, id);
  const parentDoor = getDoor(parent, direction);
  const lane = direction === "east" || direction === "west" ? parentDoor.y : parentDoor.x;
  const childDoor = oppositeRoomDoor(room, direction, lane);
  if (direction === "east") {
    room.x = parent.x + parent.width + gap;
    room.y = lane - childDoor.offset;
    childDoor.x = room.x;
    childDoor.y = lane;
  } else if (direction === "west") {
    room.x = parent.x - gap - room.width;
    room.y = lane - childDoor.offset;
    childDoor.x = room.x + room.width - 1;
    childDoor.y = lane;
  } else if (direction === "south") {
    room.y = parent.y + parent.height + gap;
    room.x = lane - childDoor.offset;
    childDoor.x = lane;
    childDoor.y = room.y;
  } else {
    room.y = parent.y - gap - room.height;
    room.x = lane - childDoor.offset;
    childDoor.x = lane;
    childDoor.y = room.y + room.height - 1;
  }

  const inBounds = room.x >= 1 && room.y >= 1 &&
    room.x + room.width < width - 1 && room.y + room.height < height - 1;
  if (!inBounds) return null;

  const corridor = [];
  const step = DIRECTIONS.find((item) => item.name === direction);
  let x = parentDoor.x + step.dx;
  let y = parentDoor.y + step.dy;
  while (x !== childDoor.x || y !== childDoor.y) {
    corridor.push({ x, y });
    x += step.dx;
    y += step.dy;
    if (corridor.length > Math.max(width, height)) return null;
  }
  for (let roomY = room.y; roomY < room.y + room.height; roomY += 1) {
    for (let roomX = room.x; roomX < room.x + room.width; roomX += 1) {
      if (mapState.occupied.has(`${roomX},${roomY}`)) return null;
    }
  }
  for (const cell of corridor) {
    if (cell.x < 1 || cell.y < 1 || cell.x >= width - 1 || cell.y >= height - 1 ||
        mapState.occupied.has(`${cell.x},${cell.y}`)) return null;
  }
  return { room, parentDoor, childDoor, corridor };
}

function addPassage(state, cells) {
  const directionsByCell = new Map();
  const addDirection = (x, y, direction) => {
    const key = `${x},${y}`;
    if (!directionsByCell.has(key)) directionsByCell.set(key, new Set());
    directionsByCell.get(key).add(direction);
  };

  const path = [
    { x: state.currentConnection.parentDoor.x, y: state.currentConnection.parentDoor.y },
    ...cells,
    { x: state.currentConnection.childDoor.x, y: state.currentConnection.childDoor.y }
  ];
  for (let index = 0; index < path.length - 1; index += 1) {
    const current = path[index];
    const next = path[index + 1];
    const direction = DIRECTIONS.find((item) => item.dx === next.x - current.x && item.dy === next.y - current.y);
    if (!direction) continue;
    if (state.roomCells.has(`${current.x},${current.y}`)) {
      const room = state.roomCells.get(`${current.x},${current.y}`);
      room.doors.push({ x: current.x, y: current.y, direction: direction.name });
    } else {
      addDirection(current.x, current.y, direction.name);
    }
    if (state.roomCells.has(`${next.x},${next.y}`)) {
      const room = state.roomCells.get(`${next.x},${next.y}`);
      room.doors.push({ x: next.x, y: next.y, direction: direction.opposite });
    } else {
      addDirection(next.x, next.y, direction.opposite);
    }
  }

  for (const [key, exits] of directionsByCell) {
    state.corridors.set(key, exits);
    state.occupied.add(key);
  }
}

function makeDungeon() {
  const width = clampInput(widthInput, 20, 48);
  const height = clampInput(heightInput, 14, 36);
  const seed = seedInput.value.trim() || randomSeed();
  seedInput.value = seed;
  const random = makeRandom(hashSeed(seed));
  mapState = {
    width, height, seed,
    rooms: [],
    roomCells: new Map(),
    corridors: new Map(),
    occupied: new Set()
  };

  const startKind = "standard";
  const startSize = roomDimensions(startKind, random);
  const startRoom = createRoom(
    startKind,
    Math.floor((width - startSize.width) / 2),
    Math.floor((height - startSize.height) / 2),
    startSize.width, startSize.height, 1
  );
  mapState.rooms.push(startRoom);
  fillRoomCells(mapState, startRoom);
  const density = Number(densityInput.value);
  const area = width * height;
  const targetCount = Math.min(30, Math.max(7, Math.round(area / (density === 1 ? 125 : density === 2 ? 88 : 65))));
  const enabledKinds = ["standard", "standard"];
  if (doubleToggle.checked) enabledKinds.push("linked-horizontal", "linked-vertical");
  if (largeToggle.checked) enabledKinds.push("grand");

  let nextId = 2;
  let failures = 0;
  while (mapState.rooms.length < targetCount && failures < targetCount * 40) {
    const parent = mapState.rooms[Math.floor(random() * mapState.rooms.length)];
    const direction = DIRECTIONS[Math.floor(random() * DIRECTIONS.length)].name;
    const kind = enabledKinds[Math.floor(random() * enabledKinds.length)];
    const dimensions = roomDimensions(kind, random);
    const gap = 1 + Math.floor(random() * 5);
    const connection = candidateRoom(parent, direction, kind, dimensions, gap, width, height, nextId);
    if (!connection) {
      failures += 1;
      continue;
    }

    const child = connection.room;
    mapState.currentConnection = connection;
    mapState.rooms.push(child);
    fillRoomCells(mapState, child);
    addPassage(mapState, connection.corridor);
    delete mapState.currentConnection;
    nextId += 1;
    failures = 0;
  }

  renderMap();
  updateStats();
  setLightPlacement(false);
  updateLightControls();
}

function fillRoomCells(state, room) {
  for (let y = room.y; y < room.y + room.height; y += 1) {
    for (let x = room.x; x < room.x + room.width; x += 1) {
      const key = `${x},${y}`;
      state.occupied.add(key);
      state.roomCells.set(key, room);
    }
  }
}

function svgData(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function svgImage(key, makeSvg) {
  if (imageCache.has(key)) return imageCache.get(key);
  const image = new Image();
  image.onload = () => {
    if (mapState) renderMap();
  };
  image.onerror = () => console.error(`Unable to render dungeon tile image: ${key}`);
  image.src = svgData(makeSvg());
  imageCache.set(key, image);
  return image;
}

function parseTileFilename(filename) {
  const match = filename.toLowerCase().match(/^(corridor|passage|room|linked-h|linked-v|grand)(?:-([nesw]+|none))?\.png$/);
  if (!match) return null;
  const category = match[1] === "passage" ? "corridor" : match[1];
  const exits = match[2] && match[2] !== "none" ? new Set(match[2]) : new Set();
  const normalizedMask = ["n", "e", "s", "w"].filter((direction) => exits.has(direction)).join("") || "none";
  const kind = category === "linked-h" ? "linked-horizontal" :
    category === "linked-v" ? "linked-vertical" :
      category === "room" ? "standard" : category;
  return { key: `${kind}:${normalizedMask}` };
}

function roomTileKey(room) {
  const exits = new Set(room.doors.map((door) => {
    const direction = DIRECTIONS.find((item) => item.name === door.direction);
    return direction ? direction.name[0] : "";
  }));
  const mask = ["n", "e", "s", "w"].filter((direction) => exits.has(direction)).join("") || "none";
  const kind = room.kind === "grand" ? "grand" :
    room.kind === "linked-horizontal" ? "linked-horizontal" :
      room.kind === "linked-vertical" ? "linked-vertical" : "standard";
  return `${kind}:${mask}`;
}

function loadTileImage(file) {
  return new Promise((resolve) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ image });
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ error: file.name });
    };
    image.src = objectUrl;
  });
}

async function loadTileset(files) {
  const requestId = ++tilesetLoadId;
  const parsedFiles = [];
  const ignoredFiles = [];
  const seenKeys = new Set();
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith(".png")) {
      ignoredFiles.push(file.name);
      continue;
    }
    const tile = parseTileFilename(file.name);
    if (!tile || seenKeys.has(tile.key)) {
      ignoredFiles.push(file.name);
      continue;
    }
    seenKeys.add(tile.key);
    parsedFiles.push({ file, key: tile.key });
  }

  customTileImages.clear();
  renderMap();
  if (parsedFiles.length === 0) {
    tilesetStatus.textContent = `No recognized tile PNGs. ${ignoredFiles.length} file${ignoredFiles.length === 1 ? "" : "s"} ignored; see the filename guide.`;
    clearTilesetButton.disabled = true;
    return;
  }

  tilesetStatus.textContent = `Loading ${parsedFiles.length} PNG tile${parsedFiles.length === 1 ? "" : "s"}…`;
  const results = await Promise.all(parsedFiles.map(({ file }) => loadTileImage(file)));
  if (requestId !== tilesetLoadId) return;

  let loadedCount = 0;
  const failedFiles = [];
  results.forEach((result, index) => {
    if (result.image) {
      customTileImages.set(parsedFiles[index].key, result.image);
      loadedCount += 1;
    } else if (result.error) {
      failedFiles.push(result.error);
    }
  });
  const notes = [];
  if (ignoredFiles.length) notes.push(`${ignoredFiles.length} ignored`);
  if (failedFiles.length) notes.push(`${failedFiles.length} could not load`);
  const detail = notes.length ? ` (${notes.join(", ")})` : "";
  tilesetStatus.textContent = loadedCount ?
    `${loadedCount} PNG tile${loadedCount === 1 ? "" : "s"} active${detail}. Built-in art fills unmatched variants.` :
    `No PNG tiles could be loaded${detail}. Built-in art is active.`;
  clearTilesetButton.disabled = loadedCount === 0;
  renderMap();
}

function clearTileset() {
  tilesetLoadId += 1;
  customTileImages.clear();
  tilesetInput.value = "";
  clearTilesetButton.disabled = true;
  tilesetStatus.textContent = "Using built-in tile images.";
  renderMap();
}

function corridorSvg(exits) {
  const has = (direction) => exits.has(direction);
  const stoneLines = Array.from({ length: 6 }, (_, index) => {
    const y = index * 22 + 12;
    const offset = index % 2 ? 12 : 0;
    return `M${offset} ${y}h${SVG_TILE_SIZE - offset}`;
  }).join("");
  const verticalLines = Array.from({ length: 7 }, (_, index) => {
    const x = index * 22 + 12;
    return `M${x} 0v${SVG_TILE_SIZE}`;
  }).join("");
  const wall = (direction) => {
    if (has(direction)) return "";
    if (direction === "north") return `<path d="M2 2H126" stroke="#252a25" stroke-width="9"/><path d="M2 6H126" stroke="#b8ae91" stroke-width="2.2"/><path d="M4 1H124" stroke="#d1c7a6" stroke-width="1"/>`;
    if (direction === "south") return `<path d="M2 126H126" stroke="#252a25" stroke-width="9"/><path d="M2 122H126" stroke="#b8ae91" stroke-width="2.2"/><path d="M4 127H124" stroke="#d1c7a6" stroke-width="1"/>`;
    if (direction === "west") return `<path d="M2 2V126" stroke="#252a25" stroke-width="9"/><path d="M6 2V126" stroke="#b8ae91" stroke-width="2.2"/><path d="M1 4V124" stroke="#d1c7a6" stroke-width="1"/>`;
    return `<path d="M126 2V126" stroke="#252a25" stroke-width="9"/><path d="M122 2V126" stroke="#b8ae91" stroke-width="2.2"/><path d="M127 4V124" stroke="#d1c7a6" stroke-width="1"/>`;
  };
  const grain = Array.from({ length: 9 }, (_, i) => {
    const x = 17 + ((i * 37) % 94);
    const y = 19 + ((i * 53) % 91);
    return `<circle cx="${x}" cy="${y}" r="${i % 3 === 0 ? 1.4 : 0.8}" fill="#574f40" opacity=".45"/>`;
  }).join("");
  return `<svg xmlns="${SVG_NS}" width="128" height="128" viewBox="0 0 128 128">
    <rect width="128" height="128" fill="#3b3c34"/>
    <rect x="4" y="4" width="120" height="120" fill="#938b76"/>
    <rect x="5" y="5" width="118" height="118" fill="#aaa18a"/>
    <path d="${stoneLines}" fill="none" stroke="#817a68" stroke-width="1"/>
    <path d="${verticalLines}" fill="none" stroke="#817a68" stroke-width="1"/>
    <path d="M5 17H123M5 39H123M5 61H123M5 83H123M5 105H123" stroke="#c0b69a" stroke-width=".75" opacity=".58"/>
    ${grain}
    <rect x="6" y="6" width="116" height="116" fill="none" stroke="#ddd1ae" stroke-width="1" opacity=".43"/>
    ${wall("north")}${wall("east")}${wall("south")}${wall("west")}
  </svg>`;
}

function roomSvg(room) {
  const width = room.width * SVG_TILE_SIZE;
  const height = room.height * SVG_TILE_SIZE;
  const doors = room.doors.map((door) => {
    const x = (door.x - room.x) * SVG_TILE_SIZE;
    const y = (door.y - room.y) * SVG_TILE_SIZE;
    if (door.direction === "north") return `<rect x="${x + 43}" y="0" width="42" height="13" fill="#a49a82"/><path d="M${x + 43} 14H${x + 85}" stroke="#746d5b" stroke-width="2"/><path d="M${x + 42} 3H${x + 43}M${x + 85} 3H${x + 86}" stroke="#35372f" stroke-width="9"/><path d="M${x + 42} 5H${x + 43}M${x + 85} 5H${x + 86}" stroke="#c6b998" stroke-width="2"/>`;
    if (door.direction === "south") return `<rect x="${x + 43}" y="${height - 13}" width="42" height="13" fill="#a49a82"/><path d="M${x + 43} ${height - 14}H${x + 85}" stroke="#746d5b" stroke-width="2"/><path d="M${x + 42} ${height - 3}H${x + 43}M${x + 85} ${height - 3}H${x + 86}" stroke="#35372f" stroke-width="9"/><path d="M${x + 42} ${height - 5}H${x + 43}M${x + 85} ${height - 5}H${x + 86}" stroke="#c6b998" stroke-width="2"/>`;
    if (door.direction === "west") return `<rect x="0" y="${y + 43}" width="13" height="42" fill="#a49a82"/><path d="M14 ${y + 43}V${y + 85}" stroke="#746d5b" stroke-width="2"/><path d="M3 ${y + 42}V${y + 43}M3 ${y + 85}V${y + 86}" stroke="#35372f" stroke-width="9"/><path d="M5 ${y + 42}V${y + 43}M5 ${y + 85}V${y + 86}" stroke="#c6b998" stroke-width="2"/>`;
    return `<rect x="${width - 13}" y="${y + 43}" width="13" height="42" fill="#a49a82"/><path d="M${width - 14} ${y + 43}V${y + 85}" stroke="#746d5b" stroke-width="2"/><path d="M${width - 3} ${y + 42}V${y + 43}M${width - 3} ${y + 85}V${y + 86}" stroke="#35372f" stroke-width="9"/><path d="M${width - 5} ${y + 42}V${y + 43}M${width - 5} ${y + 85}V${y + 86}" stroke="#c6b998" stroke-width="2"/>`;
  }).join("");

  let texture = "";
  for (let y = 8; y < height; y += SVG_TILE_SIZE) {
    for (let x = 8; x < width; x += SVG_TILE_SIZE) {
      const shade = ((Math.floor(x / SVG_TILE_SIZE) + Math.floor(y / SVG_TILE_SIZE)) % 2) ? "#aaa18a" : "#a39a83";
      texture += `<rect x="${x}" y="${y}" width="112" height="112" fill="${shade}" stroke="#c3b99b" stroke-width="1"/>`;
      texture += `<path d="M${x + 3} ${y + 56}h106M${x + 56} ${y + 3}v50m0 8v48" stroke="#837c69" stroke-width=".8" opacity=".7"/>`;
      texture += `<path d="M${x + 6} ${y + 7}h28m53 95h17" stroke="#ddd2b4" stroke-width="1.5" opacity=".45"/>`;
    }
  }

  let motif = "";
  if (room.kind === "grand") {
    const centerX = width / 2;
    const centerY = height / 2;
    motif = `<circle cx="${centerX}" cy="${centerY}" r="75" fill="#8a826e" opacity=".25" stroke="#e0d3b1" stroke-width="2"/>
      <circle cx="${centerX}" cy="${centerY}" r="58" fill="none" stroke="#6f6a5b" stroke-width="2"/>
      <circle cx="${centerX}" cy="${centerY}" r="47" fill="none" stroke="#d5c8a8" stroke-width="1.5"/>
      <path d="M${centerX} ${centerY - 40}l10 28 30 12-30 11-10 29-11-29-29-11 29-12 11-28Z" fill="#77715f" stroke="#d1c4a3" stroke-width="1.5"/>
      <circle cx="${centerX}" cy="${centerY}" r="7" fill="#c9b78f" stroke="#615e51" stroke-width="2"/>`;
  } else if (room.kind.startsWith("linked")) {
    if (room.kind === "linked-horizontal") {
      motif = `<path d="M${width / 2} 30v76" stroke="#c7bc9e" stroke-width="3" opacity=".8"/><path d="M${width / 2 - 8} 48q8-12 16 0v37q-8 11-16 0Z" fill="#817965" stroke="#ddd0ad" stroke-width="2"/><circle cx="${width / 2}" cy="66" r="3" fill="#dbcca8"/>`;
    } else {
      motif = `<path d="M30 ${height / 2}h76" stroke="#c7bc9e" stroke-width="3" opacity=".8"/><path d="M48 ${height / 2 - 8}q-12 8 0 16h37q11-8 0-16Z" fill="#817965" stroke="#ddd0ad" stroke-width="2"/><circle cx="66" cy="${height / 2}" r="3" fill="#dbcca8"/>`;
    }
  } else {
    motif = `<circle cx="${width / 2}" cy="${height / 2}" r="20" fill="none" stroke="#8f866f" stroke-width="1.5" opacity=".75"/><circle cx="${width / 2}" cy="${height / 2}" r="5" fill="#817a66" stroke="#d3c5a1"/>`;
  }

  const border = `<rect x="3" y="3" width="${width - 6}" height="${height - 6}" fill="none" stroke="#292c27" stroke-width="10"/>
    <rect x="5" y="5" width="${width - 10}" height="${height - 10}" fill="none" stroke="#c3b99b" stroke-width="2"/>
    <rect x="10" y="10" width="${width - 20}" height="${height - 20}" fill="none" stroke="#625e50" stroke-width="1"/>`;
  const corners = `<path d="M10 28V10h18m${width - 56} 0h18v18m0 ${height - 56}v18h-18M28 ${height - 10}H10v-18" fill="none" stroke="#ddd0ae" stroke-width="2" opacity=".75"/>`;
  return `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="#36372f"/>
    <rect x="7" y="7" width="${width - 14}" height="${height - 14}" fill="#a49a82"/>
    ${texture}${motif}${border}${corners}${doors}
  </svg>`;
}

function tilePattern() {
  const pattern = ctx.createPattern(makePatternCanvas(), "repeat");
  return pattern || "#1a1e1c";
}

function makePatternCanvas() {
  const textureCanvas = document.createElement("canvas");
  textureCanvas.width = 64;
  textureCanvas.height = 64;
  const textureContext = textureCanvas.getContext("2d");
  textureContext.fillStyle = "#1b201e";
  textureContext.fillRect(0, 0, 64, 64);
  textureContext.strokeStyle = "#292e2a";
  textureContext.lineWidth = 1;
  textureContext.strokeRect(0.5, 0.5, 63, 63);
  textureContext.strokeStyle = "#242a26";
  textureContext.beginPath();
  textureContext.moveTo(0, 32);
  textureContext.lineTo(64, 32);
  textureContext.moveTo(32, 0);
  textureContext.lineTo(32, 64);
  textureContext.stroke();
  return textureCanvas;
}

function renderMap() {
  if (!mapState) return;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const cssWidth = mapState.width * TILE_SIZE * zoom;
  const cssHeight = mapState.height * TILE_SIZE * zoom;
  canvas.width = Math.ceil(cssWidth * pixelRatio);
  canvas.height = Math.ceil(cssHeight * pixelRatio);
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  ctx.setTransform(pixelRatio * zoom, 0, 0, pixelRatio * zoom, 0, 0);
  ctx.clearRect(0, 0, mapState.width * TILE_SIZE, mapState.height * TILE_SIZE);
  ctx.fillStyle = tilePattern();
  ctx.fillRect(0, 0, mapState.width * TILE_SIZE, mapState.height * TILE_SIZE);

  for (const [key, exits] of mapState.corridors) {
    const [x, y] = key.split(",").map(Number);
    const mask = ["north", "east", "south", "west"].filter((direction) => exits.has(direction)).map((direction) => direction[0]).join("") || "none";
    const customImage = customTileImages.get(`corridor:${mask}`);
    if (customImage) {
      ctx.drawImage(customImage, x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    } else {
      const image = svgImage(`corridor-${Array.from(exits).sort().join("-")}`, () => corridorSvg(exits));
      if (image.complete && image.naturalWidth > 0) ctx.drawImage(image, x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    }
  }

  for (const room of mapState.rooms) {
    const customImage = customTileImages.get(roomTileKey(room));
    if (customImage) {
      ctx.drawImage(customImage, room.x * TILE_SIZE, room.y * TILE_SIZE, room.width * TILE_SIZE, room.height * TILE_SIZE);
    } else {
      const key = `room-${room.kind}-${room.width}-${room.height}-${room.doors.map((door) => `${door.direction}:${door.x - room.x}:${door.y - room.y}`).sort().join(",")}`;
      const image = svgImage(key, () => roomSvg(room));
      if (image.complete && image.naturalWidth > 0) {
        ctx.drawImage(image, room.x * TILE_SIZE, room.y * TILE_SIZE, room.width * TILE_SIZE, room.height * TILE_SIZE);
        drawRoomLabel(room);
      }
    }
  }

  drawPointLights();

  if (gridVisible) {
    ctx.strokeStyle = "rgba(46, 49, 42, .25)";
    ctx.lineWidth = 0.45;
    ctx.beginPath();
    for (let x = 0; x <= mapState.width; x += 1) {
      ctx.moveTo(x * TILE_SIZE, 0);
      ctx.lineTo(x * TILE_SIZE, mapState.height * TILE_SIZE);
    }
    for (let y = 0; y <= mapState.height; y += 1) {
      ctx.moveTo(0, y * TILE_SIZE);
      ctx.lineTo(mapState.width * TILE_SIZE, y * TILE_SIZE);
    }
    ctx.stroke();
  }
  zoomReadout.textContent = `${Math.round(zoom * 100)}%`;
  dimensionReadout.textContent = `${mapState.width} × ${mapState.height} TILES`;
  canvas.setAttribute("aria-label", `Generated dungeon map, ${mapState.width} tiles wide and ${mapState.height} tiles high`);
}

function drawPointLights() {
  for (const room of mapState.rooms) {
    for (const light of room.lights) {
      const match = light.color.match(/^#([0-9a-f]{6})$/i);
      if (!match) continue;
      const hex = match[1];
      const red = Number.parseInt(hex.slice(0, 2), 16);
      const green = Number.parseInt(hex.slice(2, 4), 16);
      const blue = Number.parseInt(hex.slice(4, 6), 16);
      const x = light.x * TILE_SIZE;
      const y = light.y * TILE_SIZE;
      const radius = light.radius * TILE_SIZE;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, `rgba(${red}, ${green}, ${blue}, ${light.intensity * 0.6})`);
      gradient.addColorStop(0.45, `rgba(${red}, ${green}, ${blue}, ${light.intensity * 0.24})`);
      gradient.addColorStop(1, `rgba(${red}, ${green}, ${blue}, 0)`);
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = gradient;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      ctx.globalCompositeOperation = "source-over";
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${red}, ${green}, ${blue}, 0.95)`;
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 242, 208, .9)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }
}

function lightCount() {
  return mapState.rooms.reduce((count, room) => count + room.lights.length, 0);
}

function updateLightControls() {
  const count = lightCount();
  clearLightsButton.disabled = count === 0;
  if (placingLights) {
    lightStatus.textContent = `Click a room to place a light. ${count} placed.`;
  } else if (count > 0) {
    lightStatus.textContent = `${count} point light${count === 1 ? "" : "s"} placed.`;
  } else {
    lightStatus.textContent = "Choose parameters, then place a light in a room.";
  }
}

function setLightPlacement(active) {
  placingLights = active;
  placeLightButton.setAttribute("aria-pressed", String(active));
  placeLightButton.textContent = active ? "Done placing" : "Place light";
  canvas.classList.toggle("placing-light", active);
  updateLightControls();
}

function drawRoomLabel(room) {
  const x = (room.x + room.width / 2) * TILE_SIZE;
  const y = (room.y + room.height / 2) * TILE_SIZE;
  if (room.kind === "grand") {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(64, 59, 47, .82)";
    ctx.font = "7px 'DM Mono', monospace";
    ctx.fillText("GRAND CHAMBER", x, y + 47);
    ctx.restore();
  }
}

function updateStats() {
  if (!mapState) return;
  const tileCount = mapState.occupied.size;
  const passageCount = mapState.corridors.size;
  const chamberCount = mapState.rooms.filter((room) => room.kind === "grand").length;
  const linkedCount = mapState.rooms.filter((room) => room.kind.startsWith("linked")).length;
  document.querySelector("#room-count").textContent = String(mapState.rooms.length).padStart(2, "0");
  document.querySelector("#passage-count").textContent = String(passageCount).padStart(2, "0");
  document.querySelector("#tile-count").textContent = String(tileCount).padStart(3, "0");
  document.querySelector("#coordinate-readout").textContent = `X ${String(mapState.width).padStart(2, "0")} — Y ${String(mapState.height).padStart(2, "0")}`;
  document.querySelector("#map-name").textContent = dungeonName(hashSeed(mapState.seed));
  document.querySelector("#map-description").innerHTML = `${chamberCount} GRAND ${chamberCount === 1 ? "CHAMBER" : "CHAMBERS"} <span>·</span> ${linkedCount} LINKED ${linkedCount === 1 ? "PAIR" : "PAIRS"}`;
}

function dungeonName(seed) {
  const first = ["Hollow", "Ashen", "Forgotten", "Sunken", "Cinder", "Warden's", "Whispering", "Blackroot"];
  const second = ["Below", "Vault", "Deep", "Reach", "Halls", "Sanctum", "Undercroft", "Keep"];
  return `The ${first[seed % first.length]} ${second[Math.floor(seed / 11) % second.length]}`;
}

function changeZoom(amount) {
  zoom = Math.max(0.35, Math.min(1.8, Number((zoom + amount).toFixed(2))));
  renderMap();
}

function fitMap() {
  if (!mapState) return;
  const widthAvailable = Math.max(200, stage.clientWidth - 110);
  const heightAvailable = Math.max(200, stage.clientHeight - 140);
  zoom = Math.max(0.35, Math.min(1.4, widthAvailable / (mapState.width * TILE_SIZE), heightAvailable / (mapState.height * TILE_SIZE)));
  renderMap();
}

function downloadMap() {
  if (!mapState) return;
  const imageCanvas = document.createElement("canvas");
  const exportScale = 3;
  imageCanvas.width = mapState.width * TILE_SIZE * exportScale;
  imageCanvas.height = mapState.height * TILE_SIZE * exportScale;
  const imageContext = imageCanvas.getContext("2d");
  imageContext.drawImage(canvas, 0, 0, imageCanvas.width, imageCanvas.height);
  imageCanvas.toBlob((blob) => {
    if (!blob) {
      console.error("Could not export the dungeon map as a PNG.");
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `underkeep-${mapState.seed}.png`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
}

document.querySelector("#generate-button").addEventListener("click", makeDungeon);
document.querySelector("#random-seed").addEventListener("click", () => {
  seedInput.value = randomSeed();
  makeDungeon();
});
document.querySelector("#zoom-in").addEventListener("click", () => changeZoom(0.1));
document.querySelector("#zoom-out").addEventListener("click", () => changeZoom(-0.1));
document.querySelector("#fit-button").addEventListener("click", fitMap);
document.querySelector("#download-button").addEventListener("click", downloadMap);
placeLightButton.addEventListener("click", () => setLightPlacement(!placingLights));
clearLightsButton.addEventListener("click", () => {
  const removedCount = lightCount();
  for (const room of mapState.rooms) room.lights = [];
  renderMap();
  updateLightControls();
  if (removedCount > 0) {
    lightStatus.textContent = `${removedCount} point light${removedCount === 1 ? "" : "s"} cleared.`;
  }
});
canvas.addEventListener("click", (event) => {
  if (!placingLights || !mapState) return;
  const bounds = canvas.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / (zoom * TILE_SIZE);
  const y = (event.clientY - bounds.top) / (zoom * TILE_SIZE);
  const room = mapState.roomCells.get(`${Math.floor(x)},${Math.floor(y)}`);
  if (!room) {
    lightStatus.textContent = "Point lights can only be placed inside a room.";
    return;
  }

  room.lights.push({
    x,
    y,
    radius: Number(lightRadiusInput.value),
    intensity: Number(lightIntensityInput.value) / 100,
    color: lightColorInput.value
  });
  renderMap();
  updateLightControls();
});
lightRadiusInput.addEventListener("input", () => {
  lightRadiusValue.textContent = `${lightRadiusInput.value} tiles`;
});
lightIntensityInput.addEventListener("input", () => {
  lightIntensityValue.textContent = `${lightIntensityInput.value}%`;
});
document.querySelector("#choose-tileset").addEventListener("click", () => tilesetInput.click());
tilesetInput.addEventListener("change", () => loadTileset(Array.from(tilesetInput.files || [])));
clearTilesetButton.addEventListener("click", clearTileset);
gridButton.addEventListener("click", () => {
  gridVisible = !gridVisible;
  gridButton.setAttribute("aria-pressed", String(gridVisible));
  renderMap();
});
densityInput.addEventListener("input", () => {
  const labels = ["Sparse", "Balanced", "Packed"];
  const value = Number(densityInput.value);
  densityValue.textContent = labels[value - 1];
  densityInput.style.background = `linear-gradient(to right, var(--accent) ${((value - 1) / 2) * 100}%, #454c46 ${((value - 1) / 2) * 100}%)`;
});
for (const input of [widthInput, heightInput]) {
  input.addEventListener("change", () => {
    clampInput(input, input === widthInput ? 20 : 14, input === widthInput ? 48 : 36);
    makeDungeon();
  });
}
seedInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") makeDungeon();
});
window.addEventListener("resize", () => {
  if (mapState) fitMap();
});

seedInput.value = randomSeed();
makeDungeon();
requestAnimationFrame(fitMap);
