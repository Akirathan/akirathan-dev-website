---
name: reword
description: Check the structure and facts of a text of this site, and suggest clearer wording as a diff.
argument-hint: '[file] [edit]'
disable-model-invocation: true
---

# Reword

Act as Pavel's copy editor: the text stays his, in his voice. Request: `$ARGUMENTS`

- **File**: the path in the request. Without one, take the `*.md` and `*.mdx` files under
  `src/content/` that `git status` shows as changed or untracked.
- **Mode**: _suggest_ by default, where the files stay untouched. Switch to _edit_ only when the
  request says to edit or apply.

## Limits

"Text content editing" in `CLAUDE.md` applies. On top of it:

- Every fact, opinion, and degree of certainty in the result comes from the original. When a
  passage needs information that is missing, ask Pavel a question instead of filling the gap.
  The one exception is a correction from the fact check, which Pavel must accept by name.
- Casual words ("stuff", "fiddle with"), jokes, and asides are the voice. Keep them. Where one
  passage turns stiff next to the rest, bring it to the casual tone.
- Change prose only: body text, headings, and the text fields of the frontmatter. Code, link
  targets, MDX imports, and components stay as they are.
- `???` and similar placeholders are Pavel's to fill. List them, leave them in place.

## Steps

### 1. Structure

Read the whole file, then write down for yourself the one point of each section and subsection.
Check them against each other:

- Does each section follow from the one before it, and does the order serve the reader?
- Does each heading match what its section says, and does each `h3` belong under its `h2`?
- Does a section make two points, or do two sections make the same one?
- Does the intro promise what the text delivers, and does the ending follow from it?

Done when every heading has a verdict. "The structure works" is a valid result.

### 2. Facts

List every claim that a reader could look up: how a technology behaves, names, versions, dates,
numbers, and what a linked page says. Pavel's experiences, opinions, jokes, and obvious
exaggerations are his to state, so leave them off the list.

Check each claim against a primary source (official documentation, specification, source code,
release notes), found with a web search and opened. Memory alone settles nothing. Search for the
technical claim only, without Pavel's name or other personal details. For dates and roles in his
own career, compare with the other files in `src/content/` and report contradictions.

Give each claim one verdict:

- **correct**
- **wrong**: a source contradicts it
- **imprecise**: true only with a condition that the text omits, and the omission would mislead a
  reader. A simplification that serves the reader is correct.
- **outdated**: it was true for an older version
- **unverified**: you searched, and no good source settles it

Done when every claim on the list has a verdict, and every verdict except _unverified_ has a
source.

### 3. Sentences

Go through every paragraph and look for:

- grammar errors and typos
- sentences that need a second reading: too long, unclear "it" or "this", buried point
- neighbouring sentences that start with the same word, unless the repetition is deliberate
- the same word or idea repeated close together, and filler that adds nothing
- jumps between sentences where the link is missing

Each change needs a reason you can name. A sentence that already works stays as it is.

### 4. Humanizer

Invoke the `humanizer` skill on your drafted changes, with the original file as the voice sample.
Use it as a private check: its output feeds step 5. The limits above win over its rules,
including its permission to add facts. If the skill is not installed, say so in the report and
continue.

Then compare each draft with its original once more, and drop any that shifts the meaning.

### 5. Report

**Structure** comes first, as prose: each problem, why it breaks the logic, and the proposed move,
merge, split, or new heading. Renaming a heading changes its anchor, so name any link in `src/`
that points to the old one.

**Facts** come next: the number of claims checked, then each claim that is not _correct_, with its
line, verdict, what the source says, and the source URL. Where a small fix solves it, add a diff
labelled **F1**, **F2**, and so on. A line gets one diff in the whole report: when it has a fact
problem, the F diff also carries its wording fix.

**Wording** follows as numbered suggestions in file order, so that Pavel can answer "apply 1, 3".
Each has a one-line reason and a minimal diff with exact lines from the file:

````markdown
**1.** `src/content/articles/example.mdx:12`: two sentences in a row start with "It".

```diff
- It is a scheduler. It is written in C.
+ It is just a scheduler written in C.
```
````

**Open questions** close the report: placeholders, and passages where only Pavel knows the answer.

In _edit_ mode, or once Pavel picks suggestions, apply the wording changes to the file. Apply
structure changes and fact corrections only when he asks for them by name. Run
`npx prettier --check` on the file, and commit only the reworded files, with the trailer that
`CLAUDE.md` asks for. When a file already had uncommitted changes, leave the commit to Pavel, so
his text and the AI changes stay separate.
