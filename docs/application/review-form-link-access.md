# Decision: Review form access links need no login

Status: accepted (product decision by the user)

## Decision

A review form access link is a bearer credential. Anyone who holds the link can open and fill the form. Participants need no account and no login.

An administrator creates every review form. Creation needs the `reviews:manage` permission. The administrator picks the Junior Commander contact and the buddy commander contact from the contact directory. The form records both contact links, and the recorded names come from the directory. A participant still fills the form with only the link. The system does not check a name or a contact against an account at fill time.

This model matches sharing an open Google Doc. JCs and buddies can enter their details just by having the link.

## Where the code implements this

- Page: `apps/webapp/src/app/review/token/[token]/page.tsx`
- Hook: `apps/webapp/src/modules/review/hooks/useReviewFormAccess.ts`
- Endpoints: `getReviewFormByToken` and the `*ByToken` mutations in `services/backend/convex/reviewForms.ts`
- Token check helper: `_validateTokenAccess` in `services/backend/convex/reviewForms.ts`
- Creation page: `apps/webapp/src/app/app/review/create/page.tsx`
- Creation mutation: `createReviewForm` in `services/backend/convex/reviewForms.ts`

## Accepted by design

These two behaviours are intended. Do not report them as defects.

1. The form read endpoints return both role tokens (buddy and JC). Reason: a link holder already holds a bearer credential for the form. The tokens add no new trust boundary under this model.
2. A link holder can see the other participant's submitted state. Reason: both participants work on one shared form, as in a shared document.

## Settled: form creation needs `reviews:manage`

This section replaces an earlier open question. The coordinator decided on 2026-12-06 that every creation path needs `reviews:manage`.

- `createReviewForm` refuses a caller without `reviews:manage` on every path.
- Every new form records the Junior Commander contact and a buddy contact with the commander stage.
- Self-service creation by other signed-in users is removed. A directory-only self-service flow needs a later product decision.
- The bearer-link access model above does not change.

## Guidance for future reviewers

Do not tighten these behaviours without a product decision. This includes adding a login, hiding role tokens, or hiding submitted state. Raise it as a product question, not as a defect.

Evidence: review `mn7dp90tm23f6zs0qf7yx9rzmx8kecch@1`.

## Token route: contact names are read-only

The Buddy and Junior Commander names on `/review/token/[token]` are owned by the contact directory. They are read-only on the token route (PRD R8, D12).

- The token page shows no commander picker, no member ID, and no directory data.
- `updateParticularsByToken` refuses `buddyName` and `juniorCommanderName` arguments and leaves the form unchanged.
- The token read payload carries no contact links and no member IDs. `toTokenForm` omits both contact link fields.
- Rotation, age group, and evaluation date stay editable for an unexpired token on an unsubmitted form.

Signed-in editors with form edit authority and `directory:manage` change both names through the contact picker or create-and-link flow in `updateParticularsContact`.
