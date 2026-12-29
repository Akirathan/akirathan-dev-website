/**
 * The skill graph of /skills: the CPU, a node for each category, a node for each skill, and
 * straight wires between them. The CPU stays at the centre of the screen and marks the active
 * node; a change of view moves the graph below it.
 *
 * The markup contract, with the attribute names from `src/dom.ts`:
 *
 * - The root has `hooks.skillsView="graph"`, fills one viewport, and is `position: relative`.
 * - `hooks.graphWires`: an SVG that fills the root. A `CpuScene.astro` at the centre.
 * - `hooks.graphNode="category"`: one for each category, inside a `<section id>`; its first child
 *   is the pill, a link to `#<section id>`.
 * - `hooks.graphNode="skill"`: one for each skill, in the section of its category; it holds a
 *   `.skill-card` with the `id` of the skill. `hooks.nodeMode` says if it is a chip or a card.
 * - `hooks.graphArrow`: three links (`root`, `prev`, `next`), each with a label as first child.
 * - `hooks.viewSwitch`: the links of the view switch, which the skill cards stay clear of.
 *
 * The view is in the URL: no fragment is the full graph view, `#<section id>` a category view,
 * `#<skill id>` the category view of that skill with its card lit. Styles are in `skills.astro`.
 */
import { hooks, selector, states } from '../dom';
import type { CpuHandle, LidText, ScreenTraceEnd } from './cpu';
import {
  arrowsOf,
  borderPoint,
  fullLayout,
  LAYOUT,
  ringLayout,
  ROOT,
  type Box,
  type FullLayout,
  type Size,
  type Viewport,
} from './graphLayout';

/** The package fills this part of its canvas; the CPU is this much smaller in the full view. */
const CPU = { fill: 0.8, fullViewScale: 0.9 };
/** Spring to the rest position; `damping` is critical for `stiffness`. */
const SPRING = { stiffness: 60, damping: 15.5 };
/** The pointer pushes the small nodes inside `radius` by at most `reach` px. */
const PUSH = { radius: 110, reach: 7 };
/** The arrow head at the end of a wire: length of a barb in px, and its angle to the wire. */
const HEAD = { size: 13, barb: 0.6 };
/** A dash of `dash` px that runs at `speed` px/s; a random one starts each `wait` ms. */
const PULSE = { dash: 46, speed: 240, wait: [1500, 4000] };
/** The wires go to the trace ends of the CPU this long after a change of view. */
const SETTLE_MS = 650;
const FLASH_MS = 450;
const SVG_NS = 'http://www.w3.org/2000/svg';

interface GraphNode {
  /** The centre of the skill graph has no element. */
  el: HTMLElement | null;
  kind: 'root' | 'category' | 'skill';
  /** Index of the category, or `ROOT`. */
  category: number;
  /** The URL fragment of the node. */
  id: string;
  /** Where the node is now, px from the centre of the screen. */
  x: number;
  y: number;
  /** Velocity: how fast the node moves, px/s. */
  vx: number;
  vy: number;
  /**
   * Target: where the node comes to rest in the current view, px from the centre of the screen.
   * The layout sets it; a spring then pulls `x` and `y` to it frame by frame (`stepNodes`).
   */
  tx: number;
  ty: number;
  chip: Size;
  card: Size;
}

interface Wire {
  path: SVGPathElement;
  /** The arrow head, for a wire that can end at the border. */
  head: SVGPathElement | null;
  from: GraphNode;
  to: GraphNode;
  kind: 'root' | 'skill' | 'ring';
  /** Trace end of the CPU that the wire starts at, or -1. */
  end: number;
  /** The drawn line, and the node at its far end. */
  line: { ax: number; ay: number; bx: number; by: number };
  far: GraphNode;
}

interface Pulse {
  wire: Wire;
  path: SVGPathElement;
  start: number;
  /** Runs again and again, for the wire of the arrow under the pointer. */
  loop: boolean;
}

function newNode(el: HTMLElement | null, kind: GraphNode['kind'], category: number): GraphNode {
  const size = { w: 0, h: 0 };
  return {
    el,
    kind,
    category,
    id: '',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    chip: size,
    card: size,
  };
}

/** The title of a category on the lid: two lines of about the same length. */
function lidText(title: string): LidText {
  const words = title.split(' ');
  if (words.length === 1) {
    return [title];
  }
  function gap(at: number): number {
    return Math.abs(words.slice(0, at).join(' ').length - words.slice(at).join(' ').length);
  }
  let best = 1;
  for (let i = 2; i < words.length; i++) {
    if (gap(i) < gap(best)) {
      best = i;
    }
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
}

/** All parts and the state of one running skill graph. */
interface Graph {
  root: HTMLElement;
  svg: SVGSVGElement;
  canvas: HTMLCanvasElement | null;
  /** The element of the CPU scene, which changes its scale with the view. */
  cpuEl: HTMLElement | null;
  arrowEls: HTMLAnchorElement[];
  switchEl: Element | null;
  reducedMotion: boolean;
  /** The lid text of the full graph view. */
  rootText: LidText;

  centre: GraphNode;
  categories: GraphNode[];
  skills: GraphNode[];
  nodes: GraphNode[];
  /** The title of each category. */
  titles: string[];
  wires: Wire[];

  disposed: boolean;
  /** Index of the category in view, or `ROOT`. */
  view: number;
  viewport: Viewport;
  full: FullLayout;
  /** The node under the pointer or in focus, and the skill of the URL, which stays lit. */
  lit: GraphNode | null;
  pinned: GraphNode | null;
  /** The wire of the arrow under the pointer. */
  hotWire: Wire | null;
  cpu: CpuHandle | null;
  screenEnds: ScreenTraceEnd[] | null;
  /** 0: the wires start at the centre of the CPU. 1: they start at their trace ends. */
  blend: number;
  blendTarget: number;
  settleTimer: number;
  pulseTimer: number;
  pulses: Pulse[];
  /** The arrow link that goes to a hidden node, in a category view. */
  arrowOf: Map<GraphNode, HTMLAnchorElement>;
  /** Pointer position, px from the centre of the screen. */
  pointer: { x: number; y: number; active: boolean };
  /** The pending animation frame, or 0 while the loop sleeps; and the time of the last frame. */
  frameId: number;
  last: number;
}

function cardOf(node: GraphNode): HTMLElement | null {
  return node.el?.querySelector<HTMLElement>('.skill-card') ?? null;
}

function skillsOf(g: Graph, k: number): GraphNode[] {
  return g.skills.filter((node) => node.category === k);
}

/** The node that the CPU stands for in the current view. */
function cpuNode(g: Graph): GraphNode {
  return g.view === ROOT ? g.centre : g.categories[g.view];
}

function cpuScale(g: Graph): number {
  return g.view === ROOT ? CPU.fullViewScale : 1;
}

function cpuSide(g: Graph): number {
  return (g.canvas?.clientWidth || 288) * CPU.fill;
}

// ---- build ----

function svgPath(svg: SVGSVGElement, className: string): SVGPathElement {
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('class', className);
  svg.append(path);
  return path;
}

function readNodes(root: HTMLElement): Pick<Graph, 'centre' | 'categories' | 'skills'> {
  const sections: (Element | null)[] = [];
  const categories: GraphNode[] = [];
  const skills: GraphNode[] = [];
  for (const el of root.querySelectorAll<HTMLElement>(selector(hooks.graphNode))) {
    const section = el.closest('section');
    if (el.getAttribute(hooks.graphNode) === 'category') {
      const node = newNode(el, 'category', categories.length);
      node.id = section?.id ?? '';
      categories.push(node);
      sections.push(section);
    } else {
      const node = newNode(el, 'skill', sections.indexOf(section));
      node.id = cardOf(node)?.id ?? '';
      skills.push(node);
    }
  }
  return { centre: newNode(null, 'root', ROOT), categories, skills };
}

/** One wire from the centre to each category, from a category to each skill, and the ring. */
function createWires(
  svg: SVGSVGElement,
  { centre, categories, skills }: Pick<Graph, 'centre' | 'categories' | 'skills'>,
): Wire[] {
  function addWire(from: GraphNode, to: GraphNode, kind: Wire['kind']): Wire {
    const path = svgPath(svg, 'wire');
    const head = kind === 'skill' ? null : svgPath(svg, 'wire head');
    return { path, head, from, to, kind, end: -1, line: { ax: 0, ay: 0, bx: 0, by: 0 }, far: to };
  }
  return [
    ...categories.map((category) => addWire(centre, category, 'root')),
    ...skills.map((skill) => addWire(categories[skill.category], skill, 'skill')),
    ...categories.map((category, k) =>
      addWire(category, categories[(k + 1) % categories.length], 'ring'),
    ),
  ];
}

function createGraph(root: HTMLElement): Graph {
  const svg = root.querySelector<SVGSVGElement>(selector(hooks.graphWires, 'svg'))!;
  const canvas = root.querySelector<HTMLCanvasElement>(selector(hooks.cpuScene, 'canvas'));
  const parts = readNodes(root);
  return {
    root,
    svg,
    canvas,
    cpuEl: canvas?.parentElement ?? null,
    arrowEls: [...root.querySelectorAll<HTMLAnchorElement>(selector(hooks.graphArrow, 'a'))],
    switchEl: root.querySelector(selector(hooks.viewSwitch))?.parentElement ?? null,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    rootText: JSON.parse(canvas?.getAttribute(hooks.cpuText) ?? '["Skills"]'),
    ...parts,
    nodes: [parts.centre, ...parts.categories, ...parts.skills],
    titles: parts.categories.map((node) => node.el!.textContent!.trim()),
    wires: createWires(svg, parts),
    disposed: false,
    view: ROOT,
    viewport: { width: 0, height: 0 },
    full: { categories: [], skills: [] },
    lit: null,
    pinned: null,
    hotWire: null,
    cpu: null,
    screenEnds: null,
    blend: 0,
    blendTarget: 0,
    settleTimer: 0,
    pulseTimer: 0,
    pulses: [],
    arrowOf: new Map(),
    pointer: { x: 0, y: 0, active: false },
    frameId: 0,
    last: 0,
  };
}

// ---- wires ----

/** Gives each wire of the CPU the free trace end that is nearest to its direction. */
function assignEnds(g: Graph) {
  for (const wire of g.wires) {
    wire.end = -1;
  }
  if (!g.screenEnds || !g.canvas) {
    return;
  }
  const half = g.canvas.clientWidth / 2;
  const angles = g.screenEnds.map((end) => Math.atan2(end.y - half, end.x - half));
  const used = new Set<number>();
  const here = cpuNode(g);
  for (const wire of g.wires) {
    if (wire.from !== here && wire.to !== here) {
      continue;
    }
    const other = wire.from === here ? wire.to : wire.from;
    const want = Math.atan2(other.ty, other.tx);
    let best = -1;
    let bestGap = Infinity;
    angles.forEach((angle, i) => {
      const gap = Math.abs(Math.atan2(Math.sin(angle - want), Math.cos(angle - want)));
      if (!used.has(i) && gap < bestGap) {
        best = i;
        bestGap = gap;
      }
    });
    wire.end = best;
    used.add(best);
  }
}

/**
 * In a category view, a wire to a hidden node ends at the border, in an arrow head. Draws the
 * head, moves the arrow link there, and returns the end of the wire.
 */
function drawHead(g: Graph, wire: Wire, to: GraphNode): { x: number; y: number } {
  let { x, y } = to;
  const angle = Math.atan2(y, x);
  const tip = borderPoint(g.viewport, angle, LAYOUT.arrowInset);
  if (Math.hypot(tip.x, tip.y) < Math.hypot(x, y)) {
    x = tip.x;
    y = tip.y;
  }
  const barbs = [-1, 1].map((side) => {
    const at = angle + Math.PI + side * HEAD.barb;
    return `${x + HEAD.size * Math.cos(at)} ${y + HEAD.size * Math.sin(at)}`;
  });
  wire.head!.setAttribute('d', `M${barbs[0]}L${x} ${y}L${barbs[1]}`);
  const arrow = g.arrowOf.get(to);
  if (arrow) {
    arrow.style.translate = `${x}px ${y}px`;
  }
  return { x, y };
}

function drawWire(g: Graph, wire: Wire) {
  const here = cpuNode(g);
  // A wire of the CPU runs away from the CPU, so that a pulse on it runs to the border.
  const reversed = wire.to === here;
  const a = reversed ? wire.to : wire.from;
  const b = reversed ? wire.from : wire.to;
  const mine = a === here;
  let ax = a.x;
  let ay = a.y;
  let bx = b.x;
  let by = b.y;
  const end = g.screenEnds?.[wire.end];
  if (mine && end) {
    const half = (g.canvas?.clientWidth ?? 0) / 2;
    ax += (end.x - half) * cpuScale(g) * g.blend;
    ay += (end.y - half) * cpuScale(g) * g.blend;
  }
  const toArrow = mine && g.view !== ROOT && wire.head !== null;
  if (toArrow) {
    ({ x: bx, y: by } = drawHead(g, wire, b));
  }
  wire.line = { ax, ay, bx, by };
  wire.far = b;
  const on = wire === g.hotWire || (g.lit !== null && (a === g.lit || b === g.lit));
  const gone = g.view === ROOT ? wire.kind === 'ring' : !mine;
  wire.path.setAttribute('d', `M${ax} ${ay}L${bx} ${by}`);
  wire.path.classList.toggle('nav', toArrow);
  wire.path.toggleAttribute(states.on, on);
  wire.path.toggleAttribute(states.gone, gone);
  wire.head?.classList.toggle('nav', toArrow);
  wire.head?.toggleAttribute(states.on, on);
  wire.head?.toggleAttribute(states.gone, !toArrow);
}

function drawWires(g: Graph) {
  for (const wire of g.wires) {
    drawWire(g, wire);
  }
}

// ---- pulses ----

function startPulse(g: Graph, wire: Wire, loop = false) {
  const path = svgPath(g.svg, 'pulse');
  path.setAttribute('pathLength', '1');
  g.pulses.push({ wire, path, start: performance.now(), loop });
  wake(g);
}

function endPulse(g: Graph, pulse: Pulse) {
  pulse.path.remove();
  g.pulses = g.pulses.filter((other) => other !== pulse);
}

function flash(node: GraphNode) {
  const el = node.el;
  if (!el) {
    return;
  }
  el.toggleAttribute(states.flash, false);
  // A read of the layout between the two changes starts the animation again.
  void el.offsetWidth;
  el.toggleAttribute(states.flash, true);
  window.setTimeout(() => el.toggleAttribute(states.flash, false), FLASH_MS);
}

/** At a category node, the pulse continues on a random wire to one of its skills. */
function arrive(g: Graph, wire: Wire) {
  const node = wire.far;
  flash(node);
  if (g.view !== ROOT || node.kind !== 'category') {
    return;
  }
  const onward = g.wires.filter((next) => next.kind === 'skill' && next.from === node);
  if (onward.length > 0) {
    startPulse(g, onward[Math.floor(Math.random() * onward.length)]);
  }
}

function stepPulses(g: Graph, now: number) {
  for (const pulse of [...g.pulses]) {
    const { ax, ay, bx, by } = pulse.wire.line;
    const length = Math.hypot(bx - ax, by - ay) || 1;
    const dash = Math.min(0.5, PULSE.dash / length);
    let t = (now - pulse.start) / (((length + PULSE.dash) / PULSE.speed) * 1000);
    if (t >= 1 && !pulse.loop) {
      endPulse(g, pulse);
      arrive(g, pulse.wire);
      continue;
    }
    if (t >= 1) {
      pulse.start = now;
      t = 0;
    }
    pulse.path.setAttribute('d', `M${ax} ${ay}L${bx} ${by}`);
    pulse.path.style.strokeDasharray = `${dash} 2`;
    pulse.path.style.strokeDashoffset = `${dash - t * (1 + dash)}`;
  }
}

/** One pulse at a time leaves the CPU, on a random wire to a node that is in view. */
function randomPulse(g: Graph) {
  const running = g.pulses.some((pulse) => !pulse.loop);
  if (document.hidden || !g.root.hasAttribute(states.settled) || running) {
    return;
  }
  const here = cpuNode(g);
  const from = g.wires.filter((wire) =>
    g.view === ROOT ? wire.kind === 'root' : wire.kind === 'skill' && wire.from === here,
  );
  if (from.length > 0) {
    startPulse(g, from[Math.floor(Math.random() * from.length)]);
  }
}

function schedulePulse(g: Graph) {
  if (g.reducedMotion) {
    return;
  }
  const [shortest, longest] = PULSE.wait;
  g.pulseTimer = window.setTimeout(
    () => {
      randomPulse(g);
      schedulePulse(g);
    },
    shortest + Math.random() * (longest - shortest),
  );
}

/** The pulse that runs again and again on the wire of the arrow under the pointer. */
function setHotWire(g: Graph, hot: Wire | null) {
  if (hot === g.hotWire) {
    return;
  }
  for (const pulse of g.pulses.filter((other) => other.loop)) {
    endPulse(g, pulse);
  }
  g.hotWire = hot;
  if (hot && !g.reducedMotion) {
    startPulse(g, hot, true);
  }
}

// ---- layout ----

/** The view switch as a box that the nodes and the skill cards stay clear of. */
function obstacles(g: Graph): Box[] {
  if (!g.switchEl) {
    return [];
  }
  const box = g.root.getBoundingClientRect();
  const rect = g.switchEl.getBoundingClientRect();
  return [
    {
      x: rect.left + rect.width / 2 - box.left - box.width / 2,
      y: rect.top + rect.height / 2 - box.top - box.height / 2,
      w: rect.width + 16,
      h: rect.height + 16,
    },
  ];
}

/** A skill has a fixed size in each mode, so that the size can change with a transition. */
function measureSkill(node: GraphNode) {
  const el = node.el!;
  const card = cardOf(node)!;
  const mode = el.getAttribute(hooks.nodeMode) ?? 'chip';
  el.setAttribute(hooks.nodeMode, 'chip');
  node.chip = { w: card.offsetWidth, h: card.offsetHeight };
  el.setAttribute(hooks.nodeMode, 'card');
  node.card = { w: card.offsetWidth, h: card.offsetHeight };
  el.setAttribute(hooks.nodeMode, mode);
  el.style.setProperty('--chip-w', `${node.chip.w}px`);
  el.style.setProperty('--chip-h', `${node.chip.h}px`);
  el.style.setProperty('--card-w', `${node.card.w}px`);
  el.style.setProperty('--card-h', `${node.card.h}px`);
}

/** Reads the size of the screen and of each node, then makes the layout of the full graph view. */
function measure(g: Graph) {
  g.viewport = { width: g.root.clientWidth, height: g.root.clientHeight };
  const { width, height } = g.viewport;
  g.svg.setAttribute('viewBox', `${-width / 2} ${-height / 2} ${width} ${height}`);
  g.root.toggleAttribute(states.measure, true);
  for (const node of g.categories) {
    const pill = node.el!.firstElementChild as HTMLElement;
    node.chip = { w: pill.offsetWidth, h: pill.offsetHeight };
  }
  g.skills.forEach(measureSkill);
  g.root.toggleAttribute(states.measure, false);
  g.full = fullLayout(
    g.viewport,
    cpuSide(g) * CPU.fullViewScale,
    g.categories.map((node) => node.chip),
    g.categories.map((_, k) => skillsOf(g, k).map((node) => node.chip)),
    obstacles(g),
  );
}

/** Gives each arrow link of the current view its target, its label, and its node. */
function setArrows(g: Graph) {
  g.arrowOf.clear();
  for (const el of g.arrowEls) {
    el.toggleAttribute(states.gone, true);
  }
  if (g.view === ROOT) {
    return;
  }
  for (const arrow of arrowsOf(g.viewport, g.full, g.view)) {
    const el = g.arrowEls.find((other) => other.getAttribute(hooks.graphArrow) === arrow.kind);
    if (!el) {
      continue;
    }
    const label = el.firstElementChild as HTMLElement;
    if (arrow.target !== ROOT) {
      el.href = `#${g.categories[arrow.target].id}`;
      label.textContent = g.titles[arrow.target];
    }
    // Keeps the label on the screen when the arrow is near the left or right border.
    const reach = g.viewport.width / 2 - 12 - label.offsetWidth / 2;
    const shift = Math.min(reach, Math.max(-reach, arrow.x)) - arrow.x;
    el.style.setProperty('--shift', `${shift}px`);
    g.arrowOf.set(arrow.target === ROOT ? g.centre : g.categories[arrow.target], el);
  }
}

/** The rest position of a point of the full layout: the graph moves and grows below the CPU. */
function place(g: Graph, node: GraphNode, box: { x: number; y: number }) {
  const origin = g.view === ROOT ? { x: 0, y: 0 } : g.full.categories[g.view];
  const zoom = g.view === ROOT ? 1 : LAYOUT.zoom;
  node.tx = (box.x - origin.x) * zoom;
  node.ty = (box.y - origin.y) * zoom;
}

/** The skills of category `k`: cards on the ring in the view of `k`, small nodes if not. */
function layoutSkills(g: Graph, k: number) {
  const mine = skillsOf(g, k);
  let ring: Box[] | null = null;
  if (k === g.view) {
    ring = ringLayout(
      g.viewport,
      g.full,
      k,
      mine.map((skill) => skill.card),
      cpuSide(g),
      obstacles(g),
    );
  }
  mine.forEach((skill, i) => {
    if (ring) {
      skill.tx = ring[i].x;
      skill.ty = ring[i].y;
    } else {
      place(g, skill, g.full.skills[k][i]);
    }
    skill.el!.setAttribute(hooks.nodeMode, ring ? 'card' : 'chip');
    skill.el!.toggleAttribute(states.gone, g.view !== ROOT && !ring);
    // The links inside a card are not in use while the skill is a small node.
    cardOf(skill)!.inert = !ring;
  });
}

/** Sets the rest position and the mode of each node for the current view. */
function applyLayout(g: Graph) {
  place(g, g.centre, { x: 0, y: 0 });
  g.categories.forEach((node, k) => {
    place(g, node, g.full.categories[k]);
    node.el!.toggleAttribute(states.gone, g.view !== ROOT);
    layoutSkills(g, k);
  });
  if (g.reducedMotion) {
    for (const node of g.nodes) {
      node.x = node.tx;
      node.y = node.ty;
    }
  }
  if (g.cpuEl) {
    g.cpuEl.style.scale = `${cpuScale(g)}`;
  }
  setArrows(g);
}

/** A new layout from new sizes, with no motion: at the start and after a change of size. */
function relayout(g: Graph) {
  measure(g);
  applyLayout(g);
  for (const node of g.nodes) {
    node.x = node.tx;
    node.y = node.ty;
    node.vx = 0;
    node.vy = 0;
  }
  window.clearTimeout(g.settleTimer);
  g.settleTimer = window.setTimeout(() => settle(g), 0);
  wake(g);
}

// ---- views ----

function markLit(g: Graph) {
  for (const node of g.nodes) {
    node.el?.toggleAttribute(states.on, node === g.lit);
  }
  g.cpu?.lean(g.lit ? { x: g.lit.tx / 220, y: g.lit.ty / 220 } : null);
}

/** The end of a change of view: the wires go to the trace ends and the arrows show. */
function settle(g: Graph) {
  assignEnds(g);
  g.blendTarget = 1;
  if (g.reducedMotion) {
    g.blend = 1;
  }
  g.root.toggleAttribute(states.settled, true);
  for (const el of g.arrowOf.values()) {
    el.toggleAttribute(states.gone, false);
  }
  g.lit = g.pinned;
  markLit(g);
  wake(g);
}

function show(g: Graph, next: number, skill: GraphNode | null) {
  g.view = next;
  g.pinned = skill;
  g.lit = null;
  g.hotWire = null;
  for (const pulse of g.pulses) {
    endPulse(g, pulse);
  }
  markLit(g);
  g.blend = 0;
  g.blendTarget = 0;
  g.root.toggleAttribute(states.settled, false);
  applyLayout(g);
  const text = g.view === ROOT ? g.rootText : lidText(g.titles[g.view]);
  const flipMs = g.cpu?.flip(() => g.cpu?.setText(text)) ?? 0;
  if (flipMs === 0) {
    g.cpu?.setText(text);
  }
  window.clearTimeout(g.settleTimer);
  g.settleTimer = window.setTimeout(
    () => settle(g),
    g.reducedMotion ? 0 : Math.max(flipMs, SETTLE_MS),
  );
  wake(g);
}

function parseLocation(g: Graph): { view: number; skill: GraphNode | null } {
  const hash = decodeURIComponent(location.hash.slice(1));
  const category = g.categories.find((node) => node.id === hash);
  if (hash && category) {
    return { view: category.category, skill: null };
  }
  const skill = g.skills.find((node) => node.id === hash);
  if (hash && skill) {
    return { view: skill.category, skill };
  }
  return { view: ROOT, skill: null };
}

/** Shows the view of the URL. */
function sync(g: Graph) {
  const target = parseLocation(g);
  if (target.view !== g.view) {
    show(g, target.view, target.skill);
  } else if (target.skill !== g.pinned) {
    g.pinned = target.skill;
    g.lit = g.pinned;
    markLit(g);
  }
}

/**
 * The view lives in the URL, so that the Back button of the browser zooms out. The router of
 * Astro leaves a history entry without a state alone, and loads the page again for one with a
 * state. Thus the new entry has no state, and the entry that it comes from loses its state.
 */
function navigate(g: Graph, hash: string) {
  if (location.hash.slice(1) !== hash) {
    if (history.state !== null) {
      history.replaceState(null, '');
    }
    history.pushState(null, '', hash ? `#${hash}` : location.pathname + location.search);
  }
  sync(g);
}

// ---- pointer and keyboard ----

function onClick(g: Graph, event: MouseEvent) {
  const link = (event.target as Element).closest('a');
  if (!link || !g.root.contains(link) || event.defaultPrevented) {
    return;
  }
  const isArrow = link.hasAttribute(hooks.graphArrow);
  const samePage = link.pathname === location.pathname && link.search === location.search;
  // Only the links of the graph itself: a fragment on this page, or the arrow to the centre.
  if (!samePage || (!link.hash && !isArrow) || link.hasAttribute(hooks.viewSwitch)) {
    return;
  }
  event.preventDefault();
  navigate(g, decodeURIComponent(link.hash.slice(1)));
}

/** The wire that ends in the arrow link `arrow`. */
function wireOfArrow(g: Graph, arrow: Element | null): Wire | null {
  const here = cpuNode(g);
  return (
    g.wires.find(
      (wire) =>
        arrow !== null &&
        wire.head !== null &&
        (wire.from === here || wire.to === here) &&
        arrow === g.arrowOf.get(wire.from === here ? wire.to : wire.from),
    ) ?? null
  );
}

function onOver(g: Graph, event: Event) {
  const target = event.target as Element | null;
  setHotWire(g, wireOfArrow(g, target?.closest?.(selector(hooks.graphArrow)) ?? null));
  const el = target?.closest?.(selector(hooks.graphNode)) ?? null;
  const node = g.nodes.find((other) => other.el !== null && other.el === el) ?? g.pinned;
  if (node !== g.lit && g.root.hasAttribute(states.settled)) {
    g.lit = node;
    markLit(g);
  }
  wake(g);
}

function onMove(g: Graph, event: PointerEvent) {
  const box = g.root.getBoundingClientRect();
  g.pointer.x = event.clientX - box.left - box.width / 2;
  g.pointer.y = event.clientY - box.top - box.height / 2;
  g.pointer.active = event.pointerType === 'mouse';
  wake(g);
}

function onKey(g: Graph, event: KeyboardEvent) {
  if (g.view === ROOT || event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }
  const count = g.categories.length;
  if (event.key === 'Escape') {
    navigate(g, '');
  } else if (event.key === 'ArrowLeft') {
    navigate(g, g.categories[(g.view + count - 1) % count].id);
  } else if (event.key === 'ArrowRight') {
    navigate(g, g.categories[(g.view + 1) % count].id);
  }
}

// ---- frame loop: runs only while something moves ----

/** The force of the pointer on a small node. */
function pushOf(g: Graph, node: GraphNode): { x: number; y: number } {
  const isCard = node.el?.getAttribute(hooks.nodeMode) === 'card';
  if (!g.pointer.active || g.reducedMotion || node.el === null || isCard) {
    return { x: 0, y: 0 };
  }
  const dx = node.x - g.pointer.x;
  const dy = node.y - g.pointer.y;
  const distance = Math.hypot(dx, dy);
  if (distance >= PUSH.radius || distance < 1) {
    return { x: 0, y: 0 };
  }
  // No push under the pointer itself, so that a node does not run from a click.
  const force = Math.sin((Math.PI * distance) / PUSH.radius) * PUSH.reach * SPRING.stiffness;
  return { x: (dx / distance) * force, y: (dy / distance) * force };
}

/** Moves the nodes one step. Returns true while a node is not at rest. */
function stepNodes(g: Graph, dt: number): boolean {
  let moving = false;
  for (const node of g.nodes) {
    const push = pushOf(g, node);
    node.vx += (SPRING.stiffness * (node.tx - node.x) - SPRING.damping * node.vx + push.x) * dt;
    node.vy += (SPRING.stiffness * (node.ty - node.y) - SPRING.damping * node.vy + push.y) * dt;
    node.x += node.vx * dt;
    node.y += node.vy * dt;
    const atRest =
      push.x === 0 &&
      push.y === 0 &&
      Math.hypot(node.vx, node.vy) < 2 &&
      Math.hypot(node.tx - node.x, node.ty - node.y) < 0.3;
    if (atRest) {
      node.x = node.tx;
      node.y = node.ty;
      node.vx = 0;
      node.vy = 0;
    } else {
      moving = true;
    }
    if (node.el) {
      node.el.style.translate = `${node.x}px ${node.y}px`;
    }
  }
  return moving;
}

function frame(g: Graph, now: number) {
  g.frameId = 0;
  const dt = Math.min(0.033, (now - g.last) / 1000);
  g.last = now;
  let busy = stepNodes(g, dt);
  g.blend += (g.blendTarget - g.blend) * Math.min(1, dt * 7);
  if (Math.abs(g.blendTarget - g.blend) < 0.002) {
    g.blend = g.blendTarget;
  } else {
    busy = true;
  }
  drawWires(g);
  stepPulses(g, now);
  if (busy || g.pulses.length > 0) {
    wake(g);
  }
}

function wake(g: Graph) {
  if (g.frameId === 0 && !g.disposed) {
    g.last = performance.now();
    g.frameId = requestAnimationFrame((now) => frame(g, now));
  }
}

// ---- start and stop ----

/** Takes the handle of the CPU scene when it is ready. Returns the function that lets it go. */
function connectCpu(g: Graph): () => void {
  let unsubscribe: (() => void) | null = null;
  function onReady(event: Event) {
    g.cpu = (event as CustomEvent<CpuHandle>).detail;
    if (g.view !== ROOT) {
      g.cpu.setText(lidText(g.titles[g.view]));
    }
    unsubscribe = g.cpu.onFrameChange((screen) => {
      g.screenEnds = screen;
      // The CPU tilts with the pointer; its wires follow also while the nodes are at rest.
      if (g.frameId === 0) {
        drawWires(g);
      }
    });
    assignEnds(g);
    markLit(g);
  }
  g.canvas?.addEventListener('cpu:ready', onReady, { once: true });
  return () => {
    g.canvas?.removeEventListener('cpu:ready', onReady);
    unsubscribe?.();
    g.cpu?.lean(null);
  };
}

/** Adds the listeners of the graph. Returns the function that removes them. */
function listen(g: Graph): () => void {
  const resize = new ResizeObserver(() => {
    const { width, height } = g.viewport;
    if (g.root.clientWidth !== width || g.root.clientHeight !== height) {
      relayout(g);
    }
  });
  resize.observe(g.root);
  const listeners: [EventTarget, string, (event: Event) => void][] = [
    [g.root, 'click', (event) => onClick(g, event as MouseEvent)],
    [g.root, 'pointerover', (event) => onOver(g, event)],
    [g.root, 'focusin', (event) => onOver(g, event)],
    [g.root, 'pointermove', (event) => onMove(g, event as PointerEvent)],
    [g.root, 'pointerleave', () => (g.pointer.active = false)],
    [window, 'popstate', () => sync(g)],
    [window, 'hashchange', () => sync(g)],
    [window, 'keydown', (event) => onKey(g, event as KeyboardEvent)],
  ];
  for (const [target, type, listener] of listeners) {
    target.addEventListener(type, listener);
  }
  return () => {
    resize.disconnect();
    for (const [target, type, listener] of listeners) {
      target.removeEventListener(type, listener);
    }
  };
}

/** The same elements are the list view: gives them back without the styles of the graph. */
function resetElements(g: Graph) {
  g.svg.replaceChildren();
  g.root.toggleAttribute(states.settled, false);
  for (const node of g.nodes) {
    const el = node.el;
    if (!el) {
      continue;
    }
    el.style.translate = '';
    for (const name of ['--chip-w', '--chip-h', '--card-w', '--card-h']) {
      el.style.removeProperty(name);
    }
    el.removeAttribute(hooks.nodeMode);
    el.toggleAttribute(states.gone, false);
    el.toggleAttribute(states.on, false);
    const card = cardOf(node);
    if (card) {
      card.inert = false;
    }
  }
  for (const el of g.arrowEls) {
    el.style.translate = '';
  }
  if (g.cpuEl) {
    g.cpuEl.style.scale = '';
    g.cpuEl.style.transition = '';
  }
}

/** Starts the skill graph in `root`. Returns the function that stops it. */
export function startSkillGraph(root: HTMLElement): () => void {
  const g = createGraph(root);
  if (g.cpuEl) {
    g.cpuEl.style.transition = g.reducedMotion ? '' : 'scale 650ms cubic-bezier(0.3, 0.7, 0.3, 1)';
  }
  const first = parseLocation(g);
  g.view = first.view;
  g.pinned = first.skill;
  relayout(g);
  void document.fonts.ready.then(() => {
    if (!g.disposed) {
      relayout(g);
    }
  });
  const disconnectCpu = connectCpu(g);
  const unlisten = listen(g);
  schedulePulse(g);

  return () => {
    g.disposed = true;
    cancelAnimationFrame(g.frameId);
    window.clearTimeout(g.settleTimer);
    window.clearTimeout(g.pulseTimer);
    disconnectCpu();
    unlisten();
    resetElements(g);
  };
}
