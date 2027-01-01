/**
 * Attribute names that tie markup to client scripts. Markup sets them with `attr()`, scripts
 * find elements with `selector()` and read values with `getAttribute()`.
 *
 * `states` are set by scripts and read by styles. Tailwind variants (`data-ready:`,
 * `group-data-wired:`) and CSS cannot import these constants, so the same names also appear
 * literally in class names and in `global.css`.
 */
export const hooks = {
  /** The canvas of `CpuScene.astro`. */
  cpuScene: 'data-cpu-scene',
  /** Lid print of a CPU scene, as JSON. */
  cpuText: 'data-cpu-text',
  /** The root of a wired board (`src/gfx/wiredBoard.ts`). */
  wiredBoard: 'data-wired-board',
  /** Media query from which a wired board draws its wires. */
  wiresFrom: 'data-wires-from',
  /** The SVG that holds the wires of a board. */
  boardWires: 'data-board-wires',
  /** A card on a wired board: `left`, `right`, or `bottom` of the chip. */
  wireSide: 'data-wire-side',
  /** The root of the skills page; its value is the view, `graph` or `list`. */
  skillsView: 'data-skills-view',
  /** The SVG that holds the wires of the skill graph. */
  graphWires: 'data-graph-wires',
  /** A node of the skill graph: `category` or `skill`. */
  graphNode: 'data-graph-node',
  /** A skill node: `chip` (small) or `card` (full skill card). */
  nodeMode: 'data-node-mode',
  /** An arrow of a category view: `root`, `prev`, or `next`. */
  graphArrow: 'data-graph-arrow',
  /** A link of the view switch: `graph` or `list`. */
  viewSwitch: 'data-view-switch',
  /** The `nav` of the article outline (`Outline.astro`). */
  outline: 'data-outline',
  /** The `h3` items of one `h2` item of the outline. */
  outlineGroup: 'data-outline-group',
  /** The wires of one outline item in the SVG; its value is the index of the item. */
  outlineWires: 'data-outline-wires',
  /** The article text in `ArticleLayout.astro`. */
  articleText: 'data-article-text',
} as const;

export const states = {
  /** A canvas has drawn its first frame. */
  ready: 'data-ready',
  /** A wired board has drawn its wires. */
  wired: 'data-wired',
  /** The active card of a wired board or item of the outline, and its wire. */
  on: 'data-on',
  /** An outline group whose section is in view. */
  open: 'data-open',
  /** The `h2` item of the outline above the `h3` item that is on, and its wire. */
  trail: 'data-trail',
  /** The skill graph is at rest after a change of view. */
  settled: 'data-settled',
  /** A node, wire, or arrow of the skill graph that is out of view. */
  gone: 'data-gone',
  /** A pulse arrived at this node of the skill graph. */
  flash: 'data-flash',
  /** The skill graph reads the natural sizes of its nodes. */
  measure: 'data-measure',
  /** The target heading: the hash of the URL points to it. */
  target: 'data-target',
  /** The pulse below the target heading runs. */
  pulse: 'data-pulse',
} as const;

type Hook = (typeof hooks)[keyof typeof hooks];

/** Spread into markup: `<div {...attr(hooks.wiredBoard)} />`. */
export function attr(name: Hook, value = ''): Record<string, string> {
  return { [name]: value };
}

export function selector(name: Hook | (typeof states)[keyof typeof states], tag = ''): string {
  return `${tag}[${name}]`;
}
