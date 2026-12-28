---
status: superseded by ADR-0002
---

# The skills page shows one category at a time on a stage

On wide screens with JavaScript, the skills page shows the skill cards of one category at a time
on a pinned stage around the CPU, and the scroll position selects the category. We chose this
over one long page with all categories below each other, because the long page was a plain grid
of cards and the stage gives the page one strong, interactive picture.

The cost is that five of the six categories are out of view, which goes against the rule that
content must be easy to reach. We accept it under these conditions: all skill cards stay in the
HTML (for bots and for the page without JavaScript), narrow screens keep the long page, and a
`/skills#<slug>` link opens the stage at the category of that skill.

## Considered options

- **Long page, sticky CPU**: all categories below each other, the CPU stays in view and wires go
  to the category in view. Rejected: the owner preferred the stage; the scan promise matters
  most for bots, and the HTML keeps it.
- **Stage without a scroll link (tabs)**: rejected, because a scroll must change the category.
