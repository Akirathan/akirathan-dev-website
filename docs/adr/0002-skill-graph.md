# The skills page is a skill graph with the CPU as the active node

On wide screens with JavaScript, the skills page is a skill graph that fills one viewport: the
CPU, a node for each category, and a node for each skill, joined by straight wires. The CPU is
always at the centre of the screen and marks the active node. In the full graph view it is the
centre of the graph; in a category view the graph moves below it, the CPU takes the place of the
category node, and the skill cards of that category stand around it. We chose this over the stage
of ADR-0001 after a prototype of each: the graph shows all skill names at one time, and the CPU
stays in view and has a meaning.

The conditions of ADR-0001 stay: all skill cards are in the HTML, narrow screens and the page
without JavaScript keep the long page, and a `/skills#<slug>` link opens the category view of
that skill. The zoom is guided (a click, the keyboard, the Back button); the mouse wheel and a
drag do not change the view.

## Considered options

- **Stage** (ADR-0001): one category at a time, selected by the scroll position. Rejected: five
  categories are out of view, and the layout is two columns of cards as before.
- **Free view** (wheel and drag, as a map): not rejected, a later prototype can try it.
