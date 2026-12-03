import { v } from 'convex/values';

/** Application copy blocks (design A14/A15). Text only: no markup or HTML crosses this boundary. */
export const programmeApplicationCopyValidator = v.object({
  heading: v.string(),
  motto: v.object({
    title: v.string(),
    emphasis: v.string(),
    body: v.string(),
  }),
  pledge: v.object({
    title: v.string(),
    body: v.string(),
  }),
  code: v.object({
    title: v.string(),
    entries: v.array(
      v.object({
        label: v.string(),
        body: v.string(),
      })
    ),
  }),
  acknowledgement: v.string(),
});
