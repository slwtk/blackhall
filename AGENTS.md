# Project instructions

## Source of truth

- Follow SPEC.md for product and implementation requirements.
- Treat existing product images as valuable project assets.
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
- Never expose Wildberries credentials to the browser.
- Use official documented APIs.
- Do not deploy or push changes without explicit approval.
- Do not modify files unrelated to the project.

## Completion criteria

Before completing an implementation task:

- Run type checking.
- Run formatting and lint checks when configured.
- Run relevant automated tests.
- Run the production build.
- Report actual verification results.
- Clearly disclose remaining issues and unverified assumptions.
