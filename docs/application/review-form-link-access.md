# Decision: Review form access links need no login

Status: accepted (product decision by the user)

## Decision

A review form access link is a bearer credential. Anyone who holds the link can open and fill the form. Participants need no account and no login.

JC (Junior Commander) and buddy names are entered by hand in the form. The system does not check them against an account.

This model matches sharing an open Google Doc. JCs and buddies can enter their details just by having the link.

## Where the code implements this

- Page: `apps/webapp/src/app/review/token/[token]/page.tsx`
- Hook: `apps/webapp/src/modules/review/hooks/useReviewFormAccess.ts`
- Endpoints: `getReviewFormByToken` and the `*ByToken` mutations in `services/backend/convex/reviewForms.ts`
- Token check helper: `_validateTokenAccess` in `services/backend/convex/reviewForms.ts`

## Accepted by design

These two behaviours are intended. Do not report them as defects.

1. The form read endpoints return both role tokens (buddy and JC). Reason: a link holder already holds a bearer credential for the form. The tokens add no new trust boundary under this model.
2. A link holder can see the other participant's submitted state. Reason: both participants work on one shared form, as in a shared document.

## Open question (not covered by this decision)

The `createReviewForm` permission for managed rotation slots is undecided. This note does not accept or reject it. Ask the user before you change it.

## Guidance for future reviewers

Do not tighten these behaviours without a product decision. This includes adding a login, hiding role tokens, or hiding submitted state. Raise it as a product question, not as a defect.

Evidence: review `mn7dp90tm23f6zs0qf7yx9rzmx8kecch@1`.
