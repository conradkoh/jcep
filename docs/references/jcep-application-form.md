# RR Outpost 1 - Junior Commander Exposure Programme 2025 Application

## Complete Form Specification Document

---

## **SECTION 1 OF 4** — programme content (live data)

The heading, the Royal Rangers Motto, the Pledge, the eight ordered Code entries and the
acknowledgement paragraph are **stored data**, not documentation. `/apply` renders the published
revision of `programmeApplicationContent`, and a submitted application records the generation the
applicant saw (`programmeContentGeneration`). Read the live values with the operator CLI:

```bash
pnpm -s jcep programme-content list --dev --json     # published revisions, newest generation first
pnpm -s jcep programme-content show 1 --dev --json   # one revision by generation
```

This document deliberately does not reproduce that text; a change to the programme wording is a
content revision, made through the content command surface, not an edit here.

The introductory paragraph ("We are delighted that you are interested to consider Royal Rangers…")
is not part of the content revision: it remains structural copy in
`apps/webapp/src/app/apply/page.tsx`.

---

## **SECTION 2 OF 4**

### Personal Particulars

**Personal Particulars**

Your personal particulars will be used to add you to group chats and will be shared with your assigned mentor.

---

### Field: Full Name

**Full Name** *

_Field Type:_ Short-answer text

_Required:_ Yes

---

### Field: Contact Number

**Contact Number** *

_Field Type:_ Short-answer text

_Required:_ Yes

---

## **SECTION 3 OF 4**

### Serving Preferences

**Serving Preferences**

As part of the programme, you will have at least one rotation where an age group will be pre-assigned. Later on, there will be opportunities to also serve in an age group of your choice. Do take some time to pray before filling in this section.

Note: Your mentors and / or the JCEP team may reach out to you to discuss to see if you are willing to consider another age group if needs arise, or to discuss suitability.

This section's introductory copy remains structural in `apps/webapp/src/app/apply/page.tsx`; the option labels and descriptions are live `ageGroupOptions` rows.

---

### Field: Age Group Choice 1

**Age Group Choice 1** *

_Field Type:_ Radio buttons (single choice)

_Required:_ Yes

_Options:_

- RK
- DR
- AR
- ER

---

### Field: Reason for Choice 1

**Reason for Choice 1** *

_Field Type:_ Long-answer text

_Required:_ Yes

---

### Field: Age Group Choice 2

**Age Group Choice 2**

_Field Type:_ Radio buttons (single choice)

_Required:_ No

_Options:_

- RK
- DR
- AR
- ER

---

### Field: Reason for Choice 2

**Reason for Choice 2**

_Field Type:_ Long-answer text

_Required:_ No

---

## **SECTION 4 OF 4**

_[Section 4 not provided in images]_

---

## Form Metadata

- **Total Sections:** 4
- **Sections Documented:** 3
- **Required Fields:** 4 (Full Name, Contact Number, Age Group Choice 1, Reason for Choice 1)
- **Optional Fields:** 2 (Age Group Choice 2, Reason for Choice 2)

## Age Group Abbreviations

Age-group codes and their order (RK, DR, AR, ER) are protocol. The displayed labels and application descriptions are rows in `ageGroupOptions` — read them with `pnpm -s jcep age-groups list --dev --json`. The review label and the application description can differ for the same code (RK is "Ranger Kids" in review surfaces and "Rangers Kids" on the application), and both spellings are intentional.

## Field Specifications Summary

| Section | Field Name          | Type              | Required | Validation       |
| ------- | ------------------- | ----------------- | -------- | ---------------- |
| 2       | Full Name           | Short-answer text | Yes      | Text input       |
| 2       | Contact Number      | Short-answer text | Yes      | Text input       |
| 3       | Age Group Choice 1  | Radio buttons     | Yes      | Single selection |
| 3       | Reason for Choice 1 | Long-answer text  | Yes      | Text area        |
| 3       | Age Group Choice 2  | Radio buttons     | No       | Single selection |
| 3       | Reason for Choice 2 | Long-answer text  | No       | Text area        |
