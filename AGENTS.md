# Project instructions

## Source of truth

- Follow SPEC.md for the implemented product and technical contract.
- Before further development, read design/ROADMAP.md, design/REQUIREMENTS.md, design/DESIGN.md and design/RELEASE_CHECKLIST.md. Consult the approved reference and copy in design/references/ and design/content/ for the affected pages.
- Update design/ROADMAP.md after completing each stage with its outcome, outstanding decisions and next acceptance criteria.
- Wildberries supplies product data. Sync writes the public contract in `src/data/catalog.json`. Astro reads that file during static generation.
- Preserve the original product copy, characteristic values, photo order and public routes. Use the supplied CDN URLs.
- Verify assumptions against the existing repository.
- Consult official documentation when necessary.

## Engineering principles

- Prefer simple, idiomatic and maintainable solutions.
- Use Astro static rendering by default.
- Use strict TypeScript.
- Minimize client-side JavaScript and dependencies.
- Avoid premature abstractions and overengineering.
- Do not introduce a backend without a justified requirement.
- Preserve reproducible builds.

## Design principles

- Prioritize visual hierarchy, typography, photography and composition.
- Maintain a consistent design system.
- Avoid generic AI-generated website aesthetics.
- Design for mobile devices first.
- Use semantic HTML and accessible interactions.
- Do not invent product claims, reviews, ratings or certifications.

## Browser verification

Use Playwright MCP for visual and functional verification.

For every significant UI change:

1. Start the development server.
2. Open the affected pages in the browser.
3. Inspect desktop and mobile layouts.
4. Capture and inspect screenshots.
5. Check browser console errors and failed network requests.
6. Verify interactive elements.
7. Fix discovered defects and repeat verification.

Do not consider UI work complete based solely on source code inspection.

## Security

- Never commit secrets or API tokens.
- Keep each seller’s Wildberries token in the sync environment. Project only public fields into the catalogue. Never publish raw API responses or private seller fields.
- Use official documented APIs.
- Do not deploy or push changes without explicit approval.
- Do not modify files unrelated to the project.

## Completion criteria

Before completing an implementation task:

- Run type checking.
- Run formatting and lint checks when configured.
- Run the sync unit tests and the isolated catalogue rebuild test.
- Run the production build, verify generated routes and run Playwright against that build.
- Report actual verification results.
- Clearly disclose remaining issues and unverified assumptions.
