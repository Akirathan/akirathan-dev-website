---
name: fact-check
description: Check the facts in a text of this site against primary sources, and suggest corrections as a diff.
argument-hint: '[file] [edit]'
disable-model-invocation: true
---

# Fact check

Check whether the claims in Pavel's text are true. Request: `$ARGUMENTS`

- **File**: the path in the request. Without one, take the `*.md` and `*.mdx` files under
  `src/content/` that `git status` shows as changed or untracked.
- **Mode**: _suggest_ by default, where the files stay untouched. Switch to _edit_ only when the
  request says to edit or apply.

## Steps

### 1. List the claims

Read the whole file and list every claim that a reader could look up: how a technology behaves,
names, versions, dates, numbers, and what a linked page says. Pavel's experiences, opinions,
jokes, and obvious exaggerations are his to state, so leave them off the list.

### 2. Check each claim

Use a primary source (official documentation, specification, source code, release notes), found
with a web search and opened. Memory alone settles nothing. Search for the technical claim only,
without Pavel's name or other personal details. For dates and roles in his own career, compare
with the other files in `src/content/` and report contradictions.

Give each claim one verdict:

- **correct**
- **wrong**: a source contradicts it
- **imprecise**: true only with a condition that the text omits, and the omission would mislead a
  reader. A simplification that serves the reader is correct.
- **outdated**: it was true for an older version
- **unverified**: you searched, and no good source settles it

Done when every claim on the list has a verdict, and every verdict except _unverified_ has a
source.

### 3. Report

Start with the number of claims checked and the number that are correct. Then number each claim
that is not _correct_, in file order, so that Pavel can answer "apply 1, 3". Give its line,
verdict, what the source says, and the source URL. Where a small fix solves it, add a minimal
diff with exact lines from the file:

````markdown
**1.** `src/content/articles/example.mdx:12`, outdated: the default changed in version 3.
Source: https://example.com/release-notes

```diff
- It uses the old parser by default.
+ It used the old parser by default before version 3.
```
````

A fix changes only what the source contradicts, in Pavel's casual voice. Wording and structure
belong to `/reword`. Where the right fix depends on what Pavel meant or did, ask him instead.

In _edit_ mode, or once Pavel picks corrections, apply them to the file. Run
`npx prettier --check` on it, and commit only the corrected files, with the trailer that
"Text content editing" in `CLAUDE.md` asks for. When a file already had uncommitted changes,
leave the commit to Pavel, so his text and the AI changes stay separate.
