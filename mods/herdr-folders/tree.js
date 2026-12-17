// The folder tree behind the sidebar: where each space, folder and machine
// sits, and which moves are allowed. Pure logic with no Herdr calls, so
// `node --test` covers it. Every function returns a new tree; none changes
// its input.
//
// A key names one thing: "folder:<id>", "space:<id>" or "machine:<name>".
// A parent ref names one list of children: "root", or the key of the folder
// or machine that owns the list. Spaces and machines in no list sit at the
// end of their default parent (see homeOf).

export const ROOT = "root";
export const DEFAULT_ICON = "mods/workspace-chrome/folder.svg";
export const FOLDER_LABEL = "herdr.folder";
export const FOLDER_CREATE_LABEL = "herdr.folder.create";
const GENERATED_FOLDER_ID = /^f(?=.*\d)[a-z0-9]{10,12}$/;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function emptyTree() {
  return { version: 1, folders: {}, machines: {}, children: { [ROOT]: [] } };
}

// ---- keys ----

export const kindOf = (key) => key.slice(0, key.indexOf(":"));
export const nameOf = (key) => key.slice(key.indexOf(":") + 1);
const isContainer = (key) => kindOf(key) === "folder" || kindOf(key) === "machine";

// A remote space's id is "<machine>/<id>"; a local one has no slash.
function machineOfSpace(key) {
  const id = nameOf(key);
  return id.includes("/") ? id.slice(0, id.indexOf("/")) : null;
}

// Where a space or machine sits while no list names it.
function homeOf(machine) {
  return machine ? `machine:${machine}` : ROOT;
}

// ---- where things are ----

// The ref of the list that holds `key`, or null when no list does.
function parentOf(tree, key) {
  return Object.keys(tree.children).find((ref) => tree.children[ref].includes(key)) ?? null;
}

// Where `key` is drawn: its list, else its default parent.
function placeOf(tree, key) {
  const listed = parentOf(tree, key);
  if (listed) return listed;
  return kindOf(key) === "space" ? homeOf(machineOfSpace(key)) : ROOT;
}

// The machine on the path from `ref` up to the root; null for this computer.
export function machineAt(tree, ref) {
  const seen = new Set();
  let at = ref;
  while (!seen.has(at)) {
    seen.add(at);
    if (at === ROOT) return null;
    if (kindOf(at) === "machine") return nameOf(at);
    at = placeOf(tree, at);
  }
  return null; // a loop in a damaged store
}

// Whether `ref` is `key` or inside it.
function isWithin(tree, ref, key) {
  const seen = new Set();
  let at = ref;
  while (at !== ROOT && !seen.has(at)) {
    if (at === key) return true;
    seen.add(at);
    at = placeOf(tree, at);
  }
  return false;
}

// The machines a key's path must contain: null is this computer. A folder
// takes them from what it holds; a machine's own contents settle it.
function machinesNeeded(tree, key, seen = new Set()) {
  if (kindOf(key) === "space") return new Set([machineOfSpace(key)]);
  if (kindOf(key) === "machine") return new Set([null]);
  const needed = new Set();
  if (seen.has(key)) return needed;
  seen.add(key);
  for (const child of tree.children[key] ?? []) {
    for (const machine of machinesNeeded(tree, child, seen)) needed.add(machine);
  }
  return needed;
}

// ---- moving ----

// Rules 4 to 7: a machine sits outside any machine, a space sits in its own
// machine (or none), and nothing moves into itself.
export function canMove(tree, key, ref) {
  if (isWithin(tree, ref, key)) return false;
  if (kindOf(ref) === "folder" && !(nameOf(ref) in tree.folders)) return false;
  const here = machineAt(tree, ref);
  return [...machinesNeeded(tree, key)].every((machine) => machine === here);
}

// `key` goes to position `index` of the list `ref`, counted with `key` taken
// out first. A move `canMove` refuses changes nothing.
export function move(tree, key, ref, index) {
  if (!canMove(tree, key, ref)) return tree;
  const children = {};
  for (const [at, list] of Object.entries(tree.children)) children[at] = list.filter((k) => k !== key);
  const list = [...(children[ref] ?? [])];
  list.splice(Math.min(Math.max(index, 0), list.length), 0, key);
  children[ref] = list;
  return { ...tree, children };
}

// The index to hand `move` for dropping `key` just before or after `target`.
export function slotNear(tree, ref, key, target, side) {
  const rest = (tree.children[ref] ?? []).filter((k) => k !== key);
  const at = rest.indexOf(target);
  if (at < 0) return rest.length;
  return side === "after" ? at + 1 : at;
}

// The index for a new space in `ref`: after its own spaces, before its first
// folder or machine, else last.
export function newSpaceSlot(tree, ref) {
  const list = tree.children[ref] ?? [];
  const at = list.findIndex(isContainer);
  return at < 0 ? list.length : at;
}

// ---- folders ----

// A new folder goes after the last folder in `ref`, else first.
export function insertFolder(tree, ref, id, name) {
  const key = `folder:${id}`;
  const list = [...(tree.children[ref] ?? [])];
  let after = 0;
  list.forEach((k, at) => {
    if (kindOf(k) === "folder") after = at + 1;
  });
  list.splice(after, 0, key);
  return {
    ...tree,
    folders: { ...tree.folders, [id]: { name, icon: DEFAULT_ICON, color: null, folded: false } },
    children: { ...tree.children, [ref]: list, [key]: [] },
  };
}

// The folder goes; what it held takes its place in its parent.
export function deleteFolder(tree, id) {
  const key = `folder:${id}`;
  const ref = placeOf(tree, key);
  const held = tree.children[key] ?? [];
  const children = {};
  for (const [at, list] of Object.entries(tree.children)) {
    if (at !== key) children[at] = list;
  }
  const list = [...(children[ref] ?? [])];
  const at = list.indexOf(key);
  if (at < 0) list.push(...held);
  else list.splice(at, 1, ...held);
  children[ref] = list;
  const folders = { ...tree.folders };
  delete folders[id];
  return { ...tree, folders, children };
}

export function updateFolder(tree, id, patch) {
  if (!(id in tree.folders)) return tree;
  return { ...tree, folders: { ...tree.folders, [id]: { ...tree.folders[id], ...patch } } };
}

// Folds or unfolds a folder or a machine.
export function setFolded(tree, key, folded) {
  if (kindOf(key) === "folder") return updateFolder(tree, nameOf(key), { folded });
  const name = nameOf(key);
  return { ...tree, machines: { ...tree.machines, [name]: { ...tree.machines[name], folded } } };
}

export function isFolded(tree, key) {
  if (kindOf(key) === "folder") return tree.folders[nameOf(key)]?.folded === true;
  return tree.machines[nameOf(key)]?.folded === true;
}

function folderChildren(tree, ref) {
  return (tree.children[ref] ?? []).filter((k) => kindOf(k) === "folder" && nameOf(k) in tree.folders);
}

function matchFolder(tree, keys, target) {
  const exact = keys.find((k) => tree.folders[nameOf(k)].name === target);
  if (exact) return exact;
  const lower = target.toLowerCase();
  return keys.find((k) => tree.folders[nameOf(k)].name.toLowerCase() === lower) ?? null;
}

function defaultFolderId(tree) {
  let id;
  do id = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  while (id in tree.folders);
  return id;
}

// Resolves a folder key in `machine`'s scope by id, slash-separated path, or name.
export function findFolder(tree, machine, query) {
  if (typeof query !== "string") return null;
  const raw = query.trim();
  if (!raw) return null;
  const scope = machine || null;
  if (raw in tree.folders && machineAt(tree, `folder:${raw}`) === scope) return `folder:${raw}`;

  const start = homeOf(scope);
  if (raw.includes("/")) {
    const parts = raw.split("/").map((p) => p.trim()).filter(Boolean);
    if (!parts.length) return null;
    let ref = start;
    for (const part of parts) {
      ref = matchFolder(tree, folderChildren(tree, ref), part);
      if (!ref) return null;
    }
    return ref;
  }

  // Single name: BFS from the machine's root so top-level matches win over deeper ones.
  const ordered = [];
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const ref = queue.shift();
    for (const key of folderChildren(tree, ref)) {
      if (seen.has(key)) continue;
      seen.add(key);
      ordered.push(key);
      queue.push(key);
    }
  }
  if (scope === null) {
    for (const id of Object.keys(tree.folders)) {
      const key = `folder:${id}`;
      if (!seen.has(key) && machineAt(tree, key) === null) ordered.push(key);
    }
  }
  return matchFolder(tree, ordered, raw);
}

// Resolves a folder in `machine`'s scope or creates missing path segments under the machine's root.
export function ensureFolder(tree, machine, query, nextId = defaultFolderId) {
  const existing = findFolder(tree, machine, query);
  if (existing) return { tree, key: existing };
  if (typeof query !== "string") return { tree, key: null };
  const raw = query.trim();
  if (!raw || GENERATED_FOLDER_ID.test(raw)) return { tree, key: null };
  const parts = raw.split("/").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { tree, key: null };
  let next = tree;
  let ref = homeOf(machine || null);
  for (const part of parts) {
    const found = matchFolder(next, folderChildren(next, ref), part);
    if (found) {
      ref = found;
    } else {
      const id = nextId(next);
      next = insertFolder(next, ref, id, part);
      ref = `folder:${id}`;
    }
  }
  return { tree: next, key: ref };
}

const isTruthyLabel = (value) => value === "1" || value?.toLowerCase() === "true";

// Applies `herdr.folder` terminal labels onto the tree once per terminal+value.
// When `herdr.folder.create=1` (or `true`) is also set, missing folders/paths are created.
// Returns `{ tree, changed, clear, applied }` where `clear` lists `{ address, labels }`
// to remove from herdr-core.
export function adoptFolderLabels(tree, spaces, panes, terminals, applied = new Map(), nextId = defaultFolderId) {
  const byTab = new Map();
  for (const s of spaces) for (const tab of s.tabs ?? []) byTab.set(tab.id, s);
  const byAddr = new Map();
  for (const t of terminals) byAddr.set(t.address, t);

  const nextApplied = new Map(applied);
  const seen = new Set();
  const clear = [];
  let next = tree;
  let changed = false;

  for (const p of panes) {
    if (!p.terminal) continue;
    const s = byTab.get(p.tab);
    if (!s) continue;
    const labels = byAddr.get(p.terminal)?.labels;
    const raw = labels?.[FOLDER_LABEL]?.trim();
    if (!raw) continue;
    seen.add(p.terminal);
    const create = isTruthyLabel(labels?.[FOLDER_CREATE_LABEL]?.trim());
    const token = `${raw}\0${create ? "1" : "0"}`;
    if (nextApplied.get(p.terminal) === token) continue;
    let ref;
    if (create) {
      const ensured = ensureFolder(next, s.machine ?? null, raw, nextId);
      if (ensured.tree !== next) {
        next = ensured.tree;
        changed = true;
      }
      ref = ensured.key;
    } else {
      ref = findFolder(next, s.machine ?? null, raw);
    }
    if (!ref) continue;
    const key = `space:${s.id}`;
    if (!(next.children[ref] ?? []).includes(key)) {
      next = move(next, key, ref, newSpaceSlot(next, ref));
      changed = true;
    }
    nextApplied.set(p.terminal, token);
    const toClear = [FOLDER_LABEL];
    if (FOLDER_CREATE_LABEL in labels) toClear.push(FOLDER_CREATE_LABEL);
    clear.push({ address: p.terminal, labels: toClear });
  }

  for (const addr of nextApplied.keys()) if (!seen.has(addr)) nextApplied.delete(addr);
  return { tree: next, changed, clear, applied: nextApplied };
}

// ---- drawing ----

// `known`: { spaces: [{ id, machine }], machines: [name] }, what exists now.
// Puts each in a list: this computer's spaces first, then machines, at the
// end of the root; a remote space at the end of its machine.
export function settle(tree, known) {
  const children = {};
  for (const [ref, list] of Object.entries(tree.children)) children[ref] = [...list];
  const placed = new Set(Object.values(children).flat());
  const place = (key, ref) => {
    if (placed.has(key)) return;
    placed.add(key);
    (children[ref] ??= []).push(key);
  };
  for (const id of Object.keys(tree.folders)) place(`folder:${id}`, ROOT);
  for (const space of known.spaces) if (!space.machine) place(`space:${space.id}`, ROOT);
  for (const name of known.machines) place(`machine:${name}`, ROOT);
  for (const space of known.spaces) if (space.machine) place(`space:${space.id}`, homeOf(space.machine));
  return { ...tree, children };
}

// The draw list: one node per thing to show, parents before their children,
// with its depth and its parent ref. A folded
// node's children are left out. Keys for what no longer exists are skipped
// and stay in the store (a machine can come back).
export function rowsOf(tree, known) {
  const full = settle(tree, known);
  const present = new Set([
    ...known.spaces.map((space) => `space:${space.id}`),
    ...known.machines.map((name) => `machine:${name}`),
  ]);
  const exists = (key) => (kindOf(key) === "folder" ? nameOf(key) in tree.folders : present.has(key));
  const visited = new Set();

  const walk = (ref, depth, out) => {
    for (const key of full.children[ref] ?? []) {
      if (!exists(key)) continue;
      const node = { key, kind: kindOf(key), depth, parent: ref };
      out.push(node);
      if (!isContainer(key) || visited.has(key)) continue;
      visited.add(key);
      node.folded = isFolded(full, key);
      const inside = [];
      walk(key, depth + 1, inside);
      node.empty = inside.length === 0;
      if (!node.folded) out.push(...inside);
    }
  };

  const nodes = [];
  walk(ROOT, 0, nodes);
  return nodes;
}

// ---- colors ----

export function isHex(text) {
  return typeof text === "string" && HEX_COLOR.test(text);
}
