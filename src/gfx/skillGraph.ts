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
  /** Position, speed, and rest position, px from the centre of the screen. */
  x: number;
  y: number;
  vx: number;
  vy: number;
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

export function startSkillGraph(root: HTMLElement): () => void {
  const svg = root.querySelector<SVGSVGElement>(selector(hooks.graphWires, 'svg'))!;
  const canvas = root.querySelector<HTMLCanvasElement>(selector(hooks.cpuScene, 'canvas'));
  const cpuEl = canvas?.parentElement ?? null;
  const arrowEls = [...root.querySelectorAll<HTMLAnchorElement>(selector(hooks.graphArrow, 'a'))];
  const switchEl = root.querySelector(selector(hooks.viewSwitch))?.parentElement ?? null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rootText: LidText = JSON.parse(canvas?.getAttribute(hooks.cpuText) ?? '["Skills"]');

  // ---- nodes ----

  const centre = newNode(null, 'root', ROOT);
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
  const nodes = [centre, ...categories, ...skills];
  const titles = categories.map((node) => node.el!.textContent!.trim());

  function cardOf(node: GraphNode): HTMLElement | null {
    return node.el?.querySelector<HTMLElement>('.skill-card') ?? null;
  }

  function skillsOf(k: number): GraphNode[] {
    return skills.filter((node) => node.category === k);
  }

  // ---- state ----

  let disposed = false;
  let view = ROOT;
  let viewport: Viewport = { width: 0, height: 0 };
  let full: FullLayout = { categories: [], skills: [] };
  /** The node under the pointer or in focus, and the skill of the URL, which stays lit. */
  let lit: GraphNode | null = null;
  let pinned: GraphNode | null = null;
  let hotWire: Wire | null = null;
  let cpu: CpuHandle | null = null;
  let screenEnds: ScreenTraceEnd[] | null = null;
  /** 0: the wires start at the centre of the CPU. 1: they start at their trace ends. */
  let blend = 0;
  let blendTarget = 0;
  let settleTimer = 0;
  let pulseTimer = 0;
  let pulses: Pulse[] = [];
  const arrowOf = new Map<GraphNode, HTMLAnchorElement>();
  const pointer = { x: 0, y: 0, active: false };

  function cpuNode(): GraphNode {
    return view === ROOT ? centre : categories[view];
  }

  function cpuScale(): number {
    return view === ROOT ? CPU.fullViewScale : 1;
  }

  function cpuSide(): number {
    return (canvas?.clientWidth || 288) * CPU.fill;
  }

  // ---- wires ----

  function svgPath(className: string): SVGPathElement {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', className);
    svg.append(path);
    return path;
  }

  function addWire(from: GraphNode, to: GraphNode, kind: Wire['kind']): Wire {
    const path = svgPath('wire');
    const head = kind === 'skill' ? null : svgPath('wire head');
    return { path, head, from, to, kind, end: -1, line: { ax: 0, ay: 0, bx: 0, by: 0 }, far: to };
  }

  const wires: Wire[] = [
    ...categories.map((category) => addWire(centre, category, 'root')),
    ...skills.map((skill) => addWire(categories[skill.category], skill, 'skill')),
    ...categories.map((category, k) =>
      addWire(category, categories[(k + 1) % categories.length], 'ring'),
    ),
  ];

  /** Gives each wire of the CPU the free trace end that is nearest to its direction. */
  function assignEnds() {
    for (const wire of wires) {
      wire.end = -1;
    }
    if (!screenEnds || !canvas) {
      return;
    }
    const half = canvas.clientWidth / 2;
    const angles = screenEnds.map((end) => Math.atan2(end.y - half, end.x - half));
    const used = new Set<number>();
    const here = cpuNode();
    for (const wire of wires) {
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

  function drawWires() {
    const half = (canvas?.clientWidth ?? 0) / 2;
    const scale = cpuScale();
    const here = cpuNode();
    for (const wire of wires) {
      // A wire of the CPU runs away from the CPU, so that a pulse on it runs to the border.
      const reversed = wire.to === here;
      const a = reversed ? wire.to : wire.from;
      const b = reversed ? wire.from : wire.to;
      const mine = a === here;
      let ax = a.x;
      let ay = a.y;
      let bx = b.x;
      let by = b.y;
      const end = screenEnds?.[wire.end];
      if (mine && end) {
        ax += (end.x - half) * scale * blend;
        ay += (end.y - half) * scale * blend;
      }
      // In a category view, a wire to a hidden node ends at the border, in an arrow head.
      const toArrow = mine && view !== ROOT && wire.head !== null;
      if (toArrow) {
        const angle = Math.atan2(by, bx);
        const tip = borderPoint(viewport, angle, LAYOUT.arrowInset);
        if (Math.hypot(tip.x, tip.y) < Math.hypot(bx, by)) {
          bx = tip.x;
          by = tip.y;
        }
        const barbs = [-1, 1].map((side) => {
          const at = angle + Math.PI + side * HEAD.barb;
          return `${bx + HEAD.size * Math.cos(at)} ${by + HEAD.size * Math.sin(at)}`;
        });
        wire.head!.setAttribute('d', `M${barbs[0]}L${bx} ${by}L${barbs[1]}`);
        const arrow = arrowOf.get(b);
        if (arrow) {
          arrow.style.translate = `${bx}px ${by}px`;
        }
      }
      wire.line = { ax, ay, bx, by };
      wire.far = b;
      const on = wire === hotWire || (lit !== null && (a === lit || b === lit));
      const gone = view === ROOT ? wire.kind === 'ring' : !mine;
      wire.path.setAttribute('d', `M${ax} ${ay}L${bx} ${by}`);
      wire.path.classList.toggle('nav', toArrow);
      wire.path.toggleAttribute(states.on, on);
      wire.path.toggleAttribute(states.gone, gone);
      wire.head?.classList.toggle('nav', toArrow);
      wire.head?.toggleAttribute(states.on, on);
      wire.head?.toggleAttribute(states.gone, !toArrow);
    }
  }

  // ---- pulses ----

  function startPulse(wire: Wire, loop = false) {
    const path = svgPath('pulse');
    path.setAttribute('pathLength', '1');
    pulses.push({ wire, path, start: performance.now(), loop });
    wake();
  }

  function endPulse(pulse: Pulse) {
    pulse.path.remove();
    pulses = pulses.filter((other) => other !== pulse);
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
  function arrive(wire: Wire) {
    const node = wire.far;
    flash(node);
    if (view !== ROOT || node.kind !== 'category') {
      return;
    }
    const onward = wires.filter((next) => next.kind === 'skill' && next.from === node);
    if (onward.length > 0) {
      startPulse(onward[Math.floor(Math.random() * onward.length)]);
    }
  }

  function stepPulses(now: number) {
    for (const pulse of [...pulses]) {
      const { ax, ay, bx, by } = pulse.wire.line;
      const length = Math.hypot(bx - ax, by - ay) || 1;
      const dash = Math.min(0.5, PULSE.dash / length);
      let t = (now - pulse.start) / (((length + PULSE.dash) / PULSE.speed) * 1000);
      if (t >= 1 && !pulse.loop) {
        endPulse(pulse);
        arrive(pulse.wire);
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
  function randomPulse() {
    const running = pulses.some((pulse) => !pulse.loop);
    if (document.hidden || !root.hasAttribute(states.settled) || running) {
      return;
    }
    const here = cpuNode();
    const from = wires.filter((wire) =>
      view === ROOT ? wire.kind === 'root' : wire.kind === 'skill' && wire.from === here,
    );
    if (from.length > 0) {
      startPulse(from[Math.floor(Math.random() * from.length)]);
    }
  }

  function schedulePulse() {
    if (reducedMotion) {
      return;
    }
    const [shortest, longest] = PULSE.wait;
    pulseTimer = window.setTimeout(
      () => {
        randomPulse();
        schedulePulse();
      },
      shortest + Math.random() * (longest - shortest),
    );
  }

  // ---- layout ----

  /** A skill has a fixed size in each mode, so that the size can change with a transition. */
  function measure() {
    viewport = { width: root.clientWidth, height: root.clientHeight };
    const { width, height } = viewport;
    svg.setAttribute('viewBox', `${-width / 2} ${-height / 2} ${width} ${height}`);
    root.toggleAttribute(states.measure, true);
    for (const node of categories) {
      const pill = node.el!.firstElementChild as HTMLElement;
      node.chip = { w: pill.offsetWidth, h: pill.offsetHeight };
    }
    for (const node of skills) {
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
    root.toggleAttribute(states.measure, false);
    full = fullLayout(
      viewport,
      cpuSide() * CPU.fullViewScale,
      categories.map((node) => node.chip),
      categories.map((_, k) => skillsOf(k).map((node) => node.chip)),
      obstacles(),
    );
  }

  /** The view switch as a box that the skill cards stay clear of. */
  function obstacles(): Box[] {
    if (!switchEl) {
      return [];
    }
    const box = root.getBoundingClientRect();
    const rect = switchEl.getBoundingClientRect();
    return [
      {
        x: rect.left + rect.width / 2 - box.left - box.width / 2,
        y: rect.top + rect.height / 2 - box.top - box.height / 2,
        w: rect.width + 16,
        h: rect.height + 16,
      },
    ];
  }

  function setArrows() {
    arrowOf.clear();
    for (const el of arrowEls) {
      el.toggleAttribute(states.gone, true);
    }
    if (view === ROOT) {
      return;
    }
    for (const arrow of arrowsOf(viewport, full, view)) {
      const el = arrowEls.find((other) => other.getAttribute(hooks.graphArrow) === arrow.kind);
      if (!el) {
        continue;
      }
      const label = el.firstElementChild as HTMLElement;
      if (arrow.target !== ROOT) {
        el.href = `#${categories[arrow.target].id}`;
        label.textContent = titles[arrow.target];
      }
      // Keeps the label on the screen when the arrow is near the left or right border.
      const reach = viewport.width / 2 - 12 - label.offsetWidth / 2;
      const shift = Math.min(reach, Math.max(-reach, arrow.x)) - arrow.x;
      el.style.setProperty('--shift', `${shift}px`);
      arrowOf.set(arrow.target === ROOT ? centre : categories[arrow.target], el);
    }
  }

  /** Sets the rest position and the mode of each node for the current view. */
  function applyLayout() {
    const origin = view === ROOT ? { x: 0, y: 0 } : full.categories[view];
    const zoom = view === ROOT ? 1 : LAYOUT.zoom;
    function place(node: GraphNode, box: { x: number; y: number }) {
      node.tx = (box.x - origin.x) * zoom;
      node.ty = (box.y - origin.y) * zoom;
    }
    place(centre, { x: 0, y: 0 });
    categories.forEach((node, k) => {
      place(node, full.categories[k]);
      node.el!.toggleAttribute(states.gone, view !== ROOT);
      const mine = skillsOf(k);
      let ring: Box[] | null = null;
      if (k === view) {
        ring = ringLayout(
          viewport,
          full,
          k,
          mine.map((skill) => skill.card),
          cpuSide(),
          obstacles(),
        );
      }
      mine.forEach((skill, i) => {
        if (ring) {
          skill.tx = ring[i].x;
          skill.ty = ring[i].y;
        } else {
          place(skill, full.skills[k][i]);
        }
        skill.el!.setAttribute(hooks.nodeMode, ring ? 'card' : 'chip');
        skill.el!.toggleAttribute(states.gone, view !== ROOT && !ring);
        // The links inside a card are not in use while the skill is a small node.
        cardOf(skill)!.inert = !ring;
      });
    });
    if (reducedMotion) {
      for (const node of nodes) {
        node.x = node.tx;
        node.y = node.ty;
      }
    }
    if (cpuEl) {
      cpuEl.style.scale = `${cpuScale()}`;
    }
    setArrows();
  }

  // ---- views ----

  function markLit() {
    for (const node of nodes) {
      node.el?.toggleAttribute(states.on, node === lit);
    }
    cpu?.lean(lit ? { x: lit.tx / 220, y: lit.ty / 220 } : null);
  }

  function settle() {
    assignEnds();
    blendTarget = 1;
    if (reducedMotion) {
      blend = 1;
    }
    root.toggleAttribute(states.settled, true);
    for (const el of arrowOf.values()) {
      el.toggleAttribute(states.gone, false);
    }
    lit = pinned;
    markLit();
    wake();
  }

  function show(next: number, skill: GraphNode | null, animate: boolean) {
    view = next;
    pinned = skill;
    lit = null;
    hotWire = null;
    for (const pulse of pulses) {
      endPulse(pulse);
    }
    markLit();
    blend = 0;
    blendTarget = 0;
    root.toggleAttribute(states.settled, false);
    applyLayout();
    const text = view === ROOT ? rootText : lidText(titles[view]);
    const flipMs = animate ? (cpu?.flip(() => cpu?.setText(text)) ?? 0) : 0;
    if (flipMs === 0) {
      cpu?.setText(text);
    }
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(
      settle,
      animate && !reducedMotion ? Math.max(flipMs, SETTLE_MS) : 0,
    );
    wake();
  }

  function parseLocation(): { view: number; skill: GraphNode | null } {
    const hash = decodeURIComponent(location.hash.slice(1));
    const category = categories.find((node) => node.id === hash);
    if (hash && category) {
      return { view: category.category, skill: null };
    }
    const skill = skills.find((node) => node.id === hash);
    if (hash && skill) {
      return { view: skill.category, skill };
    }
    return { view: ROOT, skill: null };
  }

  function sync() {
    const target = parseLocation();
    if (target.view !== view) {
      show(target.view, target.skill, true);
    } else if (target.skill !== pinned) {
      pinned = target.skill;
      lit = pinned;
      markLit();
    }
  }

  /**
   * The view lives in the URL, so that the Back button of the browser zooms out. The router of
   * Astro leaves a history entry without a state alone, and loads the page again for one with a
   * state. Thus the new entry has no state, and the entry that it comes from loses its state.
   */
  function navigate(hash: string) {
    if (location.hash.slice(1) !== hash) {
      if (history.state !== null) {
        history.replaceState(null, '');
      }
      history.pushState(null, '', hash ? `#${hash}` : location.pathname + location.search);
    }
    sync();
  }

  // ---- pointer and keyboard ----

  function nodeOf(target: EventTarget | null): GraphNode | null {
    const el = (target as Element | null)?.closest?.(selector(hooks.graphNode)) ?? null;
    return nodes.find((node) => node.el !== null && node.el === el) ?? null;
  }

  function onClick(event: MouseEvent) {
    const link = (event.target as Element).closest('a');
    if (!link || !root.contains(link) || event.defaultPrevented) {
      return;
    }
    const isArrow = link.hasAttribute(hooks.graphArrow);
    const samePage = link.pathname === location.pathname && link.search === location.search;
    // Only the links of the graph itself: a fragment on this page, or the arrow to the centre.
    if (!samePage || (!link.hash && !isArrow) || link.hasAttribute(hooks.viewSwitch)) {
      return;
    }
    event.preventDefault();
    navigate(decodeURIComponent(link.hash.slice(1)));
  }

  function onOver(event: Event) {
    const arrow = (event.target as Element).closest?.(selector(hooks.graphArrow)) ?? null;
    const here = cpuNode();
    const hot =
      wires.find(
        (wire) =>
          arrow !== null &&
          wire.head !== null &&
          (wire.from === here || wire.to === here) &&
          arrow === arrowOf.get(wire.from === here ? wire.to : wire.from),
      ) ?? null;
    if (hot !== hotWire) {
      for (const pulse of pulses.filter((other) => other.loop)) {
        endPulse(pulse);
      }
      hotWire = hot;
      if (hot && !reducedMotion) {
        startPulse(hot, true);
      }
    }
    const node = nodeOf(event.target) ?? pinned;
    if (node !== lit && root.hasAttribute(states.settled)) {
      lit = node;
      markLit();
    }
    wake();
  }

  function onMove(event: PointerEvent) {
    const box = root.getBoundingClientRect();
    pointer.x = event.clientX - box.left - box.width / 2;
    pointer.y = event.clientY - box.top - box.height / 2;
    pointer.active = event.pointerType === 'mouse';
    wake();
  }

  function onLeave() {
    pointer.active = false;
  }

  function onKey(event: KeyboardEvent) {
    if (view === ROOT || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const count = categories.length;
    if (event.key === 'Escape') {
      navigate('');
    } else if (event.key === 'ArrowLeft') {
      navigate(categories[(view + count - 1) % count].id);
    } else if (event.key === 'ArrowRight') {
      navigate(categories[(view + 1) % count].id);
    }
  }

  // ---- frame loop: runs only while something moves ----

  function pushOf(node: GraphNode): { x: number; y: number } {
    const isCard = node.el?.getAttribute(hooks.nodeMode) === 'card';
    if (!pointer.active || reducedMotion || node.el === null || isCard) {
      return { x: 0, y: 0 };
    }
    const dx = node.x - pointer.x;
    const dy = node.y - pointer.y;
    const distance = Math.hypot(dx, dy);
    if (distance >= PUSH.radius || distance < 1) {
      return { x: 0, y: 0 };
    }
    // No push under the pointer itself, so that a node does not run from a click.
    const force = Math.sin((Math.PI * distance) / PUSH.radius) * PUSH.reach * SPRING.stiffness;
    return { x: (dx / distance) * force, y: (dy / distance) * force };
  }

  /** Moves the nodes one step. Returns true while a node is not at rest. */
  function stepNodes(dt: number): boolean {
    let moving = false;
    for (const node of nodes) {
      const push = pushOf(node);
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

  let frameId = 0;
  let last = 0;
  function frame(now: number) {
    frameId = 0;
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    let busy = stepNodes(dt);
    blend += (blendTarget - blend) * Math.min(1, dt * 7);
    if (Math.abs(blendTarget - blend) < 0.002) {
      blend = blendTarget;
    } else {
      busy = true;
    }
    drawWires();
    stepPulses(now);
    if (busy || pulses.length > 0) {
      wake();
    }
  }

  function wake() {
    if (frameId === 0 && !disposed) {
      last = performance.now();
      frameId = requestAnimationFrame(frame);
    }
  }

  // ---- start ----

  function relayout() {
    measure();
    applyLayout();
    for (const node of nodes) {
      node.x = node.tx;
      node.y = node.ty;
      node.vx = 0;
      node.vy = 0;
    }
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(settle, 0);
    wake();
  }

  if (cpuEl) {
    cpuEl.style.transition = reducedMotion ? '' : 'scale 650ms cubic-bezier(0.3, 0.7, 0.3, 1)';
  }
  const first = parseLocation();
  view = first.view;
  pinned = first.skill;
  relayout();
  void document.fonts.ready.then(() => {
    if (!disposed) {
      relayout();
    }
  });

  let unsubscribe: (() => void) | null = null;
  function onReady(event: Event) {
    cpu = (event as CustomEvent<CpuHandle>).detail;
    if (view !== ROOT) {
      cpu.setText(lidText(titles[view]));
    }
    unsubscribe = cpu.onFrameChange((screen) => {
      screenEnds = screen;
      // The CPU tilts with the pointer; its wires follow also while the nodes are at rest.
      if (frameId === 0) {
        drawWires();
      }
    });
    assignEnds();
    markLit();
  }
  canvas?.addEventListener('cpu:ready', onReady, { once: true });

  const resize = new ResizeObserver(() => {
    if (root.clientWidth !== viewport.width || root.clientHeight !== viewport.height) {
      relayout();
    }
  });
  resize.observe(root);
  root.addEventListener('click', onClick);
  root.addEventListener('pointerover', onOver);
  root.addEventListener('focusin', onOver);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerleave', onLeave);
  window.addEventListener('popstate', sync);
  window.addEventListener('hashchange', sync);
  window.addEventListener('keydown', onKey);
  schedulePulse();

  return () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    window.clearTimeout(settleTimer);
    window.clearTimeout(pulseTimer);
    unsubscribe?.();
    cpu?.lean(null);
    resize.disconnect();
    canvas?.removeEventListener('cpu:ready', onReady);
    root.removeEventListener('click', onClick);
    root.removeEventListener('pointerover', onOver);
    root.removeEventListener('focusin', onOver);
    root.removeEventListener('pointermove', onMove);
    root.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('popstate', sync);
    window.removeEventListener('hashchange', sync);
    window.removeEventListener('keydown', onKey);
    // The same elements are the list view: give them back without the styles of the graph.
    svg.replaceChildren();
    root.toggleAttribute(states.settled, false);
    for (const node of nodes) {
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
    for (const el of arrowEls) {
      el.style.translate = '';
    }
    if (cpuEl) {
      cpuEl.style.scale = '';
      cpuEl.style.transition = '';
    }
  };
}
