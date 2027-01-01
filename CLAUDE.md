# akirathan.dev

Personal portfolio website of Pavel Marek, served at https://akirathan.dev.

The site exists to support a job search, so it should stand out: customized visuals, GPU-driven
animations (Three.js with WebGPU), and interactions that do not look like a template portfolio.
Visual ambition matters, but it must never cost content, accessibility, or first-load performance.

## Design direction

The reference for the _amount_ of motion is https://www.shopify.com/editions/fall2026. That is the
ceiling, not the floor. Game-like portfolios (3D worlds, corridors, loading screens) are explicitly
not wanted: text content must always be one click away and easy to read.

- Landing page: short texts with bullets, more effects than text. Long, article-like texts live on
  detail pages reached by click-through.
- One stable background. The background may react (pointer, scroll) and may shift colour between
  sections, but only subtly. No drastic per-section colour changes.
- Colours: subtle and elegant, dark base, never a clear white background, nothing that screams.
  No flashing or strobing of any kind.
- Fonts: "Baloo 2" for headings, Montserrat for body text (self-hosted via `@fontsource-variable`).
  Do not introduce other display fonts for running text.
- No audio. Never add sound effects, music, or autoplay media with sound.

## Stack

- **Astro 7**, static output only (`output: 'static'`, the default). No SSR, no server endpoints:
  the host is GitHub Pages.
- **TypeScript** in strict mode (`astro/tsconfigs/strict`).
- **Tailwind CSS v4** via `@tailwindcss/vite`. Theme tokens live in `src/styles/global.css`
  under `@theme`. There is no `tailwind.config.*` file.
- **@astrojs/sitemap** generates `sitemap-index.xml` from `site` in `astro.config.mjs`.
- **Three.js** (`three`, `@types/three`) for GPU visuals, loaded lazily on the client only.
- **Fonts:** `@fontsource-variable/baloo-2` and `@fontsource-variable/montserrat`, imported in
  `global.css`; exposed as `font-heading` and `font-sans` utilities through `@theme`.
- **Prettier** with `prettier-plugin-astro` and `prettier-plugin-tailwindcss` (sorts classes).
- Node.js 24 (`.nvmrc`). Astro 7 needs Node >= 22.23.4.

## Commands

Run `nvm use` first: the shell default Node may be too old for Astro.

```sh
npm run dev           # dev server on localhost:4321
npm run build         # static build to dist/
npm run preview       # serve dist/
npm run check         # astro check (type errors in .astro and .ts)
npm run format        # prettier --write .
npm run format:check
```

When starting the dev server as an agent, use background mode: `npx astro dev --background`,
then manage it with `npx astro dev stop | status | logs`.

To test the site in a browser, use the Orca browser through the `orca-cli` skill. It supports
WebGPU, so GPU visuals can be checked there too. Do not use Chrome (`mcp__claude-in-chrome__*`)
unless the owner asks for it. If the Orca browser is not available or cannot do the check, say so
and do not switch to Chrome silently.

When you use Chrome and must resize its window, record the window size first (`window.outerWidth`
and `window.outerHeight`). Set the window back to that size when you are done, also if the check
failed.

Before considering a change done, run `npm run check` and `npm run build`. There is no CI, so
these local runs are the only check.

## Structure

```text
cad/                 FeatureScript sources of CAD models (Onshape); cad/export/ = raw exports
scripts/             build helpers run by hand (model:cpu)
public/              static files copied as-is (favicon, CNAME)
src/
  pages/             routes (file-based routing)
  layouts/           page shells; BaseLayout.astro holds <head>, meta, global CSS
  components/        Astro components (and framework islands, if one is added)
  styles/global.css  Tailwind import, @theme tokens, base layer
  assets/            images imported by components; assets/skills/<slug>.png = skill icons
  content/           MDX texts (experience/, articles/, skills/), validated by src/content.config.ts
  data/skills.ts     skills as keywords; experience tags must match a skill label exactly
  gfx/               Three.js / shader code, loaded lazily on the client
  dom.ts             attribute names shared by markup and client scripts (hooks, states)
```

Every page that uses `ArticleLayout.astro` shows the authorship note (`AuthorshipNote.astro`,
term in `GLOSSARY.md`) below the title and the meta line. Only `/about` turns it off
(`authorshipNote={false}`), because it holds the full statement. The note and the footer link
share their target (`src/data/authorship.ts`). The text of the note is Pavel's.

`/skills` has two views of the same markup (`hooks.skillsView` on the root, terms in
`GLOSSARY.md`, decision in `docs/adr/0002-skill-graph.md`). The list view shows every skill as a
card (`SkillCard.astro`) grouped by category, with the work entries that use it. The skill graph
shows on wide screens with JavaScript: `src/gfx/skillGraph.ts` lays the same elements out around
the CPU (geometry in `src/gfx/graphLayout.ts`, styles in the global block of `skills.astro`), and
the view lives in the URL hash (`#cat-<category slug>`, `#<skill slug>`). The view switch,
`?view=list`, and `localStorage` (`skills-view`) choose the view; an inline script sets it before
the first paint. Elsewhere a skill is a small chip (`SkillChip.astro`). Experience tags
render as chips that link to `/skills#<slug>`; an unknown tag fails the build (`skillByLabel`
throws). A skill gets a skill article (long-form text) by adding
`src/content/skills/<slug>.mdx`: the chip then links to `/skills/<slug>` from everywhere. A
skill gets an icon by adding `src/assets/skills/<slug>.png` (256 px, transparent; official
logos only). A skill article whose file name matches no slug fails the build. A skill links to
an article under `/articles` instead when `article` (the URL, `/articles/<id>`) is set in
`skills.ts`; an unknown URL, or a skill with both, fails the build. A skill gets an expertise
meter in its card on `/skills` by setting `expertise` (integer 1-10) in `skills.ts`; in the list
view the segments fill with a CSS animation when the card comes into view (an
`IntersectionObserver` in `skills.astro` sets `data-inview` on the list item; the cards rise on
the same signal), in the skill graph they fill when a skill node becomes a skill card.

The looking-for page (`/looking-for`, `src/pages/looking-for.astro`) reads one MDX file,
`src/content/looking-for.mdx`, in the standard article layout: the short facts are a list at the
top of the body, and the motivation comes after them. The status (`Status.astro`, in the footer and in the
hero of the landing page) links to it and holds the status text.

Article pages with two or more `h2` headings get an outline in the left gutter from the `lg`
breakpoint (`Outline.astro`, drawn by `src/gfx/outline.ts`): an SVG CPU with one wire per `h2`,
45° turns. The `h3` items of an `h2` form a group (`hooks.outlineGroup`) that is open
(`data-open`) only while that section is in view; each hangs on a branch from the connector of
its `h2`. Deeper headings stay out (`src/markdown/outlineSections.ts`). The item of the section in view, or under
the pointer, gets `data-on`, and the parent of an `h3` item that is on gets `data-trail`; CSS
lights the wires, runs the pulses, and plays the shared `trace-border` (also used by
`SkillCard.astro`, defined in `global.css`).
Every `h2` in an article links to itself (permalink, a gray `¶` on hover): the hast plugin
`src/markdown/headingAnchors.ts`, registered on the `satteri()` processor in `astro.config.mjs`.
The `h2` or `h3` that the hash of the URL points to is the target heading (`GLOSSARY.md`):
`src/gfx/targetHeading.ts`, started in `ArticleLayout.astro`, sets `data-target` on it and, on
each arrival, `data-pulse` when it is in view and the scroll is at rest. CSS in `global.css` runs
one pulse below the heading text and keeps the section mark of an `h2` visible.

`cad/*.fs` is the source of truth for custom features in the owner's Onshape documents.
FeatureScript runs only on Onshape servers: compile it with the `onshape-fs` MCP server
(`test_feature`, one API call per run, from a yearly allocation of 2 500), then the owner pastes
the file into the Feature Studio by hand and exports glTF from the Part Studio. Do not spend
API calls on bookkeeping tools when a test is all that is needed.

CPU model pipeline: the owner exports the Part Studio as glTF to `cad/export/CPU.gltf`
(git-ignored, 13 MB). `npm run model:cpu` (`scripts/build-cpu-model.mjs`) drops the pins and the
`TraceEnd` marker parts, merges primitives, compresses with meshopt, and writes
`public/models/cpu.glb` (about 60 KB) plus `src/data/cpu-model.json` (trace end points, metres,
Z up). `src/gfx/cpu.ts` loads the GLB, assigns TSL materials by part name (Substrate, Lid,
Traces, Capacitors), projects the lid print and the substrate weave from position (CAD meshes
have no UVs), and draws
the pins as one instanced mesh. The `CAD` constant there mirrors the feature's defaults.

## Text content editing

This section documents how an agent should interact with the content (text) provided by Pavel.
Relevant files:

- Pretty much all `*.mdx` and `*.md` files.
  - With the obvious exception of `CLAUDE.md`.
- Other source files that contain text (not code) provided by Pavel.

One of the promises of this project is that **vast majority, if not all, text was created by Pavel
from his own experiences and opinions**.
Unless told otherwise, an agent can only:

- Fix typos and grammar.
- Reword sentences and paragraphs if the text retains its meaning.
- An agent can, for example, split a sentence into multiple sentences, or vice versa, if the underlying meaning is retained.

Whenever making changes to the text content, you can commit, but ensure that the commit contains
"Co-Authored by Claude". I want all the AI text changes to be traceable.

## Conventions

- Style with Tailwind utility classes in markup. Add custom CSS only for what utilities cannot
  express (keyframes, `@property`, scroll-driven animations, complex selectors), and keep it in
  `global.css` or a component `<style>` block.
- Prefer Astro components and zero client JavaScript. Add a UI framework island only when a
  component genuinely needs client state; discuss before adding one.
- Prefer CSS (transitions, `@keyframes`, `animation-timeline`, `@starting-style`) for UI motion.
  Use JavaScript only when CSS cannot do it.
- The site uses Astro's `<ClientRouter />` (client-side navigation). A component `<script>`
  therefore runs once per visit, not once per page: start work in an `astro:page-load` listener
  and dispose it in `astro:before-swap`. See `PhotoSwipe.astro`. `Background.astro` is the
  exception: its canvas has `transition:persist`, so the wires (`src/gfx/wires.ts`) run across
  navigations; `<body data-background="full|quiet">` picks the mode per page, and every
  navigation plays the wire burst (`astro:before-preparation`). Page content uses Astro's
  default cross-fade.
- Content (text, project entries, links) belongs in content collections, not hard-coded deep
  inside visual components. Long texts are **MDX** files in `src/content/experience/` and
  `src/content/articles/`, validated by the schemas in `src/content.config.ts`. MDX lets a
  text import Astro components (for example from `src/components/mdx/`) for custom layout or
  effects inside the text. In MDX, `{`, `}` and `<` in prose must be escaped or put in code spans.

## Graphics and animation rules

Heavy visuals are progressive enhancement. The page must be complete and readable without them.

- Feature-detect before loading GPU code: WebGPU (`navigator.gpu`), then a WebGL2 fallback, then
  a static fallback (image, gradient, or nothing).
- Never put Three.js or shader code in the initial bundle. Load it with dynamic `import()` after
  the page is interactive (or when the element enters the viewport).
- Pause render loops when the canvas is off-screen (`IntersectionObserver`) and when the tab is
  hidden (`visibilitychange`).
- Respect `prefers-reduced-motion`: show a still frame or a calmer variant, never full motion.
- GPU canvases are decorative: `aria-hidden="true"`, `pointer-events: none` unless interactive,
  and never the only place important content appears.
- Cap device pixel ratio for full-screen canvases (around 2) and test on a mid-range phone.

## Deployment

- The site is not published yet, and GitHub Pages is off. Do not enable it until the owner asks.
- Do not add GitHub Actions workflows (no CI, no deploy workflow): the owner's Actions quota is
  limited. Deployment will be decided at launch.
- Custom domain `akirathan.dev` (registered at Cloudflare). `public/CNAME` must keep containing
  exactly `akirathan.dev`. DNS: apex `A` records to the GitHub Pages IPs (185.199.108.153,
  185.199.109.153, 185.199.110.153, 185.199.111.153), and `www` as a `CNAME` to
  `<user>.github.io`.
- The repository is public. Never commit secrets, `.env` files, or private personal data.

## Documentation

- Astro: https://docs.astro.build (routing, components, content collections, styling)
- Tailwind CSS v4: https://tailwindcss.com/docs
- Three.js WebGPU renderer and TSL: https://threejs.org/docs

```

```

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues of this repository, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
