/**
 * Draws the SVG of the article outline: a small CPU and the wires from the pads on its right
 * edge to the connectors in front of the items. Wires run with 45° turns, like the background
 * wires. All sizes are CSS pixels; the SVG fills the outline `nav` with a 1:1 view
 * box.
 */
import { hooks, selector } from '../dom';

const CHIP = { x: 0, width: 36, minHeight: 40, inset: 7 };
/** Vertical distance between two pads, and horizontal distance between two parallel turns. */
const PITCH = 6;
/** Size of the 45° chamfer at each turn. */
const CHAMFER = 6;
const CONNECTOR = { width: 5, height: 12 };
const SUB_CONNECTOR = { width: 4, height: 9 };

/**
 * `items` are in document order. `parents[i]` is the index of the `h2` item above an `h3` item,
 * or `null` for an `h2` item. An `h3` item hangs on a branch from the connector of its parent.
 */
export function drawOutline(
  svg: SVGSVGElement,
  nav: HTMLElement,
  items: HTMLElement[],
  parents: (number | null)[],
): void {
  const box = nav.getBoundingClientRect();
  svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);

  const targets = items.map((li) => {
    const r = (li.querySelector('a') ?? li).getBoundingClientRect();
    return { x: r.left - box.left, y: r.top - box.top + r.height / 2 };
  });
  const groups = items.map((li, i) =>
    parents[i] === null ? null : li.closest(selector(hooks.outlineGroup)),
  );
  // A group clips its items while it opens or closes. An item below the clip edge gets no wire.
  const shown = items.map((_, i) => {
    const group = groups[i];
    return !group || targets[i].y <= group.getBoundingClientRect().bottom - box.top;
  });
  const h2Items = items.flatMap((_, i) => (parents[i] === null ? [i] : []));
  if (h2Items.length === 0) {
    svg.replaceChildren();
    return;
  }

  const n = h2Items.length;
  // An `h3` item counts by the open fraction of its group, so the CPU moves without steps.
  const lastY = Math.max(
    ...targets.map((t, i) => {
      const parent = parents[i];
      const group = groups[i];
      if (parent === null || !group) {
        return t.y;
      }
      return targets[parent].y + openFraction(group) * (t.y - targets[parent].y);
    }),
  );
  const centreY = (targets[h2Items[0]].y + lastY) / 2;
  const chipHeight = Math.max(CHIP.minHeight, n * PITCH + 2 * CHIP.inset + 6);
  const chipTop = centreY - chipHeight / 2;
  const padYs = h2Items.map((_, k) => centreY + (k - (n - 1) / 2) * PITCH);
  const wireStart = CHIP.x + CHIP.width;

  // Wires that go up turn in order from the top item, wires that go down from the bottom item.
  // The outermost wire turns first, so no two wires cross.
  const upCount = h2Items.filter((h2, k) => targets[h2].y < padYs[k] - 0.5).length;
  const lanes = Math.max(upCount, n - upCount, 1);
  const free =
    Math.min(...h2Items.map((h2) => targets[h2].x)) - CONNECTOR.width - wireStart - 2 * CHAMFER - 8;
  const pitch = Math.max(2, Math.min(PITCH, free / lanes));

  const parts: string[] = [chipMarkup(chipTop, chipHeight)];
  h2Items.forEach((h2, k) => {
    const t = targets[h2];
    const y0 = padYs[k];
    const end = t.x - CONNECTOR.width;
    const rank = t.y < y0 ? k : n - 1 - k;
    const d = wirePath(wireStart, y0, wireStart + 6 + rank * pitch, end, t.y);
    parts.push(
      `<g ${hooks.outlineWires}="${h2}">` +
        `<path class="wire" d="${d}"/>` +
        `<path class="pulse" pathLength="100" d="${d}"/>` +
        `<rect class="pad" x="${wireStart - 3}" y="${y0 - 1}" width="3" height="2" rx="0.5"/>` +
        connectorMarkup(end, t.y, CONNECTOR) +
        `</g>`,
    );

    // The branches share one trunk below the connector. Each `wire` is only the part below the
    // turn of the branch above it, so the half-transparent strokes do not add up.
    const trunkX = end + CONNECTOR.width / 2;
    const trunkTop = t.y + CONNECTOR.height / 2;
    let from = trunkTop;
    items.forEach((_, i) => {
      if (parents[i] !== h2 || !shown[i]) {
        return;
      }
      const s = targets[i];
      const subEnd = s.x - SUB_CONNECTOR.width;
      const chamfer = Math.min(CHAMFER, subEnd - trunkX);
      const tail = `V${s.y - chamfer}L${trunkX + chamfer} ${s.y}H${subEnd}`;
      parts.push(
        `<g ${hooks.outlineWires}="${i}">` +
          `<path class="wire" d="M${trunkX} ${from}${tail}"/>` +
          `<path class="lit" d="M${trunkX} ${trunkTop}${tail}"/>` +
          `<path class="pulse" pathLength="100" d="${d}H${trunkX}${tail}"/>` +
          connectorMarkup(subEnd, s.y, SUB_CONNECTOR) +
          `</g>`,
      );
      from = s.y - chamfer;
    });
  });

  // innerHTML on an SVG element parses the markup in the SVG namespace.
  svg.innerHTML = parts.join('');
}

/** 0 for a closed group, 1 for an open one. The items keep their full layout below the clip. */
function openFraction(group: Element): number {
  const box = group.getBoundingClientRect();
  const full = group.querySelector('li:last-child')!.getBoundingClientRect().bottom - box.top;
  return Math.min(1, box.height / full);
}

function connectorMarkup(x: number, y: number, size: { width: number; height: number }): string {
  return `<rect class="connector" x="${x}" y="${y - size.height / 2}" width="${size.width}" height="${size.height}" rx="1"/>`;
}

/** Horizontal, a 45° turn, vertical, a 45° turn back, horizontal to the connector. */
function wirePath(x0: number, y0: number, turnX: number, x1: number, y1: number): string {
  const dy = y1 - y0;
  if (Math.abs(dy) < 0.5) {
    return `M${x0} ${y0}H${x1}`;
  }
  const s = Math.sign(dy);
  const c = Math.min(CHAMFER, Math.abs(dy) / 2);
  return (
    `M${x0} ${y0}H${turnX}` +
    `L${turnX + c} ${y0 + s * c}` +
    `V${y1 - s * c}` +
    `L${turnX + 2 * c} ${y1}` +
    `H${x1}`
  );
}

/** A package seen from above: green substrate, metal lid, and a few capacitors at the edges. */
function chipMarkup(top: number, height: number): string {
  const { x, width, inset } = CHIP;
  const lid = { x: x + inset, y: top + inset, w: width - 2 * inset, h: height - 2 * inset };
  const capacitor = (cx: number, cy: number) =>
    `<rect x="${cx - 2}" y="${cy - 1}" width="4" height="2" fill="#2a2d35"/>` +
    `<rect x="${cx - 2}" y="${cy - 1}" width="1" height="2" fill="#d9b25a" opacity="0.8"/>` +
    `<rect x="${cx + 1}" y="${cy - 1}" width="1" height="2" fill="#d9b25a" opacity="0.8"/>`;
  const capY = [top + inset / 2, top + height - inset / 2];
  const capX = [x + width * 0.3, x + width * 0.7];

  return (
    `<defs>` +
    `<pattern id="outline-weave" width="3" height="3" patternUnits="userSpaceOnUse">` +
    `<path d="M0 3L3 0" stroke="#2b5246" stroke-width="0.6"/>` +
    `</pattern>` +
    `<linearGradient id="outline-lid" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="#9aa2aa"/><stop offset="1" stop-color="#5b6168"/>` +
    `</linearGradient>` +
    `</defs>` +
    `<rect x="${x}" y="${top}" width="${width}" height="${height}" rx="3" fill="#17302a" stroke="#a89b7c" stroke-opacity="0.35" stroke-width="0.75"/>` +
    `<rect x="${x}" y="${top}" width="${width}" height="${height}" rx="3" fill="url(#outline-weave)" opacity="0.6"/>` +
    capY.flatMap((cy) => capX.map((cx) => capacitor(cx, cy))).join('') +
    `<rect x="${lid.x}" y="${lid.y}" width="${lid.w}" height="${lid.h}" rx="2" fill="url(#outline-lid)" opacity="0.8" stroke="white" stroke-opacity="0.25" stroke-width="0.5"/>` +
    `<circle cx="${lid.x + 3}" cy="${lid.y + 3}" r="1" fill="#3d4248"/>`
  );
}
