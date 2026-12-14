# Issue tracker: GitHub

Repository: Gopalzz-work/pi-context

Use GitHub Issues for specifications, tickets and decisions
that require discussion. Use the gh CLI for all operations.

## Conventions

- Create: `gh issue create --title "..." --body "..."`
- Read: `gh issue view <number> --json number,title,body,labels,comments`
- List: `gh issue list --state open`
- Comment: `gh issue comment <number> --body "..."`
- Label: `gh issue edit <number> --add-label "..."`
- Remove label: `gh issue edit <number> --remove-label "..."`
- Close: Post an explanation before you close an issue.

## Dependencies

Use native GitHub sub-issues and issue dependencies.
A ticket is ready when all its blockers are closed.

## Repository safety

Check the repository with `gh repo view --json nameWithOwner`
before you create the first issue in a session.

Create issues only in Gopalzz-work/pi-context.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## Publishing and retrieval

Publish specifications and tickets as GitHub issues.
Read the relevant issue and its comments before implementation.

## Wayfinding

Use one issue with the `wayfinder:map` label as the project map.
Link child tickets as GitHub sub-issues.

Use these ticket labels:

- `wayfinder:research`
- `wayfinder:prototype`
- `wayfinder:grilling`
- `wayfinder:task`

Select the first unassigned child without open blockers.
Assign it to the current developer before work starts.
Record the result before closing the ticket.
Update the map with the decision and issue link.
