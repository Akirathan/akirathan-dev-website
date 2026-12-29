/**
 * Layout of the skill graph on /skills. Pure geometry, no DOM: positions are CSS pixels from the
 * centre of the screen, Y down. The same input gives the same layout on each visit.
 *
 * - `fullLayout()`: the full graph view. Categories on an ellipse around the CPU, the skills of a
 *   category in a fan on the side away from the CPU.
 * - `ringLayout()`: a category view. The skill cards on a ring around the CPU, in the order that
 *   the skill nodes have around their category node.
 * - `arrowsOf()`: where the wires to the hidden nodes of a category view end.
 */

export interface Size {
  w: number;
  h: number;
}

export interface Box extends Size {
  /** The centre of the box. */
  x: number;
  y: number;
  /** `relax()` does not move a fixed box. */
  fixed?: boolean;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface FullLayout {
  categories: Box[];
  /** The skill nodes of each category. */
  skills: Box[][];
}

export interface Arrow {
  kind: 'root' | 'prev' | 'next';
  /** Index of the category that the arrow goes to, or `ROOT`. */
  target: number;
  /** Direction of the wire, radians. */
  angle: number;
  /** The tip of the arrow head. */
  x: number;
  y: number;
}

/** The full graph view as a target of an arrow. */
export const ROOT = -1;

const DEG = Math.PI / 180;

export const LAYOUT = {
  /** Half axes of the ellipse of the categories: a part of the viewport, with a limit in px. */
  ellipse: { x: 0.27, maxX: 340, y: 0.3, maxY: 200 },
  /** The fan of skill nodes: degrees for each skill, and the widest fan. */
  fan: { step: 26, widest: 170 },
  /** Distance of a skill node from its category node; a large category uses two rows. */
  fanRadius: { one: 105, near: 95, far: 150, twoRowsFrom: 5 },
  /** Enlargement of the skill graph in a category view. */
  zoom: 3.2,
  /** A wire to a hidden node ends this far from the border of the screen. */
  arrowInset: 72,
  /** No skill card stands nearer than this to the direction of an arrow, degrees. */
  arrowClear: 17,
  /** Space that the label of an arrow needs, above the arrow head. */
  arrowLabel: { w: 210, h: 100, lift: 26 },
  /** Free space between a skill card and the border: sides, top and bottom. */
  ringMargin: { x: 70, y: 50 },
  /** Gap between two boxes, and between a box and the border. */
  gap: { nodes: 8, cards: 10, border: 14 },
};

function turn(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** Pushes boxes apart along the axis of the smaller overlap, then keeps them on the screen. */
export function relax(boxes: Box[], view: Viewport, gap: number, pad: number): void {
  for (let pass = 0; pass < 160; pass++) {
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        separate(boxes[i], boxes[j], gap);
      }
    }
    for (const box of boxes) {
      if (box.fixed) {
        continue;
      }
      const maxX = view.width / 2 - box.w / 2 - pad;
      const maxY = view.height / 2 - box.h / 2 - pad;
      box.x = Math.min(maxX, Math.max(-maxX, box.x));
      box.y = Math.min(maxY, Math.max(-maxY, box.y));
    }
  }
}

function separate(a: Box, b: Box, gap: number): void {
  if (a.fixed && b.fixed) {
    return;
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const overlapX = (a.w + b.w) / 2 + gap - Math.abs(dx);
  const overlapY = (a.h + b.h) / 2 + gap - Math.abs(dy);
  if (overlapX <= 0 || overlapY <= 0) {
    return;
  }
  const alongX = overlapX < overlapY;
  const amount = alongX ? overlapX : overlapY;
  const sign = (alongX ? dx : dy) < 0 ? -1 : 1;
  let shareA = 0.5;
  if (a.fixed) {
    shareA = 0;
  } else if (b.fixed) {
    shareA = 1;
  }
  const axis = alongX ? 'x' : 'y';
  a[axis] -= sign * amount * shareA;
  b[axis] += sign * amount * (1 - shareA);
}

function touches(a: Box, b: Box, gap: number): boolean {
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + gap;
}

export function overlaps(boxes: Box[]): boolean {
  return boxes.some((a, i) =>
    boxes
      .slice(i + 1)
      .some(
        (b) =>
          Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 1,
      ),
  );
}

/** The point where a ray from the centre meets the border, `inset` px inside it. */
export function borderPoint(view: Viewport, angle: number, inset: number) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const t = Math.min(
    (view.width / 2 - inset) / Math.abs(cos || 1e-6),
    (view.height / 2 - inset) / Math.abs(sin || 1e-6),
  );
  return { x: cos * t, y: sin * t };
}

/**
 * The full graph view. `cpu` is the side of the CPU package on the screen; `categories` and
 * `skills` are the sizes of the nodes; `obstacles` are fixed boxes that the nodes stay clear of.
 */
export function fullLayout(
  view: Viewport,
  cpu: number,
  categories: Size[],
  skills: Size[][],
  obstacles: Box[] = [],
): FullLayout {
  const { ellipse, fan, fanRadius } = LAYOUT;
  const rx = Math.min(view.width * ellipse.x, ellipse.maxX);
  const ry = Math.min(view.height * ellipse.y, ellipse.maxY);
  const layout: FullLayout = { categories: [], skills: [] };
  categories.forEach((size, k) => {
    // The first category stands at the top left, the others follow clockwise.
    const angle = (k * (360 / categories.length) - 120) * DEG;
    const x = rx * Math.cos(angle);
    const y = ry * Math.sin(angle);
    layout.categories.push({ x, y, ...size });
    const out = Math.atan2(y, x);
    const mine = skills[k];
    const spread = Math.min(fan.widest, mine.length * fan.step) * DEG;
    layout.skills.push(
      mine.map((skill, i) => {
        const at = out + (mine.length === 1 ? 0 : (i / (mine.length - 1) - 0.5) * spread);
        let radius = fanRadius.one;
        if (mine.length >= fanRadius.twoRowsFrom) {
          radius = i % 2 === 0 ? fanRadius.near : fanRadius.far;
        }
        return { x: x + radius * Math.cos(at), y: y + radius * Math.sin(at), ...skill };
      }),
    );
  });
  const chip: Box = { x: 0, y: 0, w: cpu, h: cpu, fixed: true };
  relax(
    [
      chip,
      ...obstacles.map((box) => ({ ...box, fixed: true })),
      ...layout.categories,
      ...layout.skills.flat(),
    ],
    view,
    LAYOUT.gap.nodes,
    LAYOUT.gap.nodes,
  );
  return layout;
}

/** The three arrows of the category view of `k`: to the centre and to the two neighbours. */
export function arrowsOf(view: Viewport, full: FullLayout, k: number): Arrow[] {
  const here = full.categories[k];
  const count = full.categories.length;
  const prev = (k + count - 1) % count;
  const next = (k + 1) % count;
  const targets: [Arrow['kind'], number, { x: number; y: number }][] = [
    ['root', ROOT, { x: 0, y: 0 }],
    ['prev', prev, full.categories[prev]],
    ['next', next, full.categories[next]],
  ];
  return targets.map(([kind, target, to]) => {
    const angle = Math.atan2(to.y - here.y, to.x - here.x);
    return { kind, target, angle, ...borderPoint(view, angle, LAYOUT.arrowInset) };
  });
}

/**
 * The skill cards of category `k` on a ring around the CPU, one box for each skill. `cpu` is the
 * side of the CPU package; `obstacles` are other fixed boxes that the cards must stay clear of.
 */
export function ringLayout(
  view: Viewport,
  full: FullLayout,
  k: number,
  cards: Size[],
  cpu: number,
  obstacles: Box[] = [],
): Box[] {
  const { ringMargin, arrowLabel, gap } = LAYOUT;
  const arrows = arrowsOf(view, full, k);
  const a = view.width / 2 - cards[0].w / 2 - ringMargin.x;
  const b = view.height / 2 - cards[0].h / 2 - ringMargin.y;

  // Points of the ring with their length along it, without the directions of the arrows. The
  // length counts in cards: a card needs more of the ring along the top than along a side.
  const tallest = Math.max(...cards.map((card) => card.h));
  const samples: { x: number; y: number; at: number }[] = [];
  const steps = 720;
  let length = 0;
  for (let i = 0; i < steps; i++) {
    const t = -Math.PI + (i / steps) * Math.PI * 2;
    const x = a * Math.cos(t);
    let y = b * Math.sin(t);
    // Below an obstacle at the top border, the ring goes around it.
    for (const box of obstacles) {
      if (touches({ x, y, ...cards[0] }, box, gap.cards)) {
        y = box.y + (box.h + tallest) / 2 + gap.cards;
      }
    }
    const angle = Math.atan2(y, x);
    if (arrows.some((arrow) => Math.abs(turn(angle - arrow.angle)) < LAYOUT.arrowClear * DEG)) {
      continue;
    }
    const last = samples[samples.length - 1];
    if (last) {
      const step =
        Math.abs(x - last.x) / (cards[0].w + gap.cards) +
        Math.abs(y - last.y) / (tallest + gap.cards);
      // A step over a left-out direction counts as a short step.
      length += Math.min(step, 0.08);
    }
    samples.push({ x, y, at: length });
  }
  const slots = cards.map((_, i) => {
    const want = ((i + 0.5) / cards.length) * length;
    return samples.find((sample) => sample.at >= want) ?? samples[samples.length - 1];
  });

  // The cards keep the order of the skill nodes around their category node, and the ring turns
  // to the place where the nodes move the least.
  const centre = full.categories[k];
  const out = Math.atan2(centre.y, centre.x);
  const offsets = full.skills[k].map((skill) =>
    turn(Math.atan2(skill.y - centre.y, skill.x - centre.x) - out),
  );
  const order = offsets.map((_, i) => i).sort((i, j) => offsets[i] - offsets[j]);
  function cost(shift: number): number {
    return order.reduce((sum, skill, i) => {
      const slot = slots[(i + shift) % slots.length];
      return sum + Math.abs(turn(Math.atan2(slot.y, slot.x) - out - offsets[skill]));
    }, 0);
  }
  let shift = 0;
  for (let candidate = 1; candidate < slots.length; candidate++) {
    if (cost(candidate) < cost(shift)) {
      shift = candidate;
    }
  }
  const boxes: Box[] = new Array(cards.length);
  order.forEach((skill, i) => {
    const slot = slots[(i + shift) % slots.length];
    boxes[skill] = { x: slot.x, y: slot.y, ...cards[skill] };
  });

  const fixed: Box[] = [
    { x: 0, y: 0, w: cpu, h: cpu, fixed: true },
    ...arrows.map((arrow) => ({
      x: arrow.x,
      y: arrow.y - arrowLabel.lift,
      w: arrowLabel.w,
      h: arrowLabel.h,
      fixed: true,
    })),
    ...obstacles.map((box) => ({ ...box, fixed: true })),
  ];
  relax([...boxes, ...fixed], view, gap.cards, gap.border);
  return boxes;
}
