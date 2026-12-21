import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

import { REFERENCE_SEED_KEY } from './migrationData/auditedDataV1';
import {
  contactRoleValidator,
  contactStageValidator,
  contactStatusValidator,
} from '../application/directory/contract';
import { lifecycleValidator } from '../application/lifecycle';
import { ageGroupValidator } from '../application/programme/ageGroups';
import { programmeApplicationCopyValidator } from '../application/programme/applicationContent';
import { questionsValidator, reviewStatusValidator } from '../application/review/contract';

/**
 * Database schema definition for the application.
 * Defines all tables, their fields, and indexes for optimal querying.
 *
 * DEPRECATED FIELDS: a deprecated field carries an `@deprecated` comment naming its replacement.
 * The sessions fields `expiresAt` and `expiresAtLabel` stay only for migration compatibility.
 */
export default defineSchema({
  /**
   * Application metadata and version tracking.
   */
  appInfo: defineTable({
    latestVersion: v.string(),
  }),

  /**
   * Presentation state management for real-time presentation controls.
   * Tracks current slide and active presenter information.
   */
  presentationState: defineTable({
    key: v.string(), // The presentation key that identifies this presentation
    currentSlide: v.number(), // The current slide number
    lastUpdated: v.number(), // Timestamp of last update
    activePresentation: v.optional(
      v.object({
        presenterId: v.string(), // Session ID of the current presenter
      })
    ), // Optional object containing presenter information
  }).index('by_key', ['key']),

  /**
   * Discussion state management for collaborative discussions.
   * Tracks discussion lifecycle, conclusions, and metadata.
   */
  discussionState: defineTable({
    key: v.string(), // Unique identifier for the discussion
    title: v.string(), // Title of the discussion
    isActive: v.boolean(), // Whether the discussion is active or concluded
    createdAt: v.number(), // When the discussion was created
    conclusions: v.optional(
      v.array(
        v.object({
          text: v.string(), // The conclusion text
          tags: v.array(v.string()), // Optional tags for categorizing the conclusion (e.g., "task", "decision", "action", etc.)
        })
      )
    ), // Conclusions for this discussion
    concludedAt: v.optional(v.number()), // When the discussion was concluded
    concludedBy: v.optional(v.string()), // Session ID of who concluded the discussion
  }).index('by_key', ['key']),

  /**
   * Individual messages within discussions.
   * Stores message content, sender information, and timestamps.
   */
  discussionMessages: defineTable({
    discussionKey: v.string(), // The discussion this message belongs to
    name: v.string(), // Name of the person who wrote the message
    message: v.string(), // The content of the message
    timestamp: v.number(), // When the message was sent
    sessionId: v.optional(v.string()), // Session ID of the sender (optional)
  }).index('by_discussion', ['discussionKey']),

  /**
   * Checklist state management for collaborative task tracking.
   * Tracks checklist lifecycle and metadata.
   */
  checklistState: defineTable({
    key: v.string(), // Unique identifier for the checklist
    title: v.string(), // Title of the checklist
    isActive: v.boolean(), // Whether the checklist is active or concluded
    createdAt: v.number(), // When the checklist was created
    concludedAt: v.optional(v.number()), // When the checklist was concluded
    concludedBy: v.optional(v.string()), // Session ID of who concluded the checklist
  }).index('by_key', ['key']),

  /**
   * Individual items within checklists.
   * Stores item content, completion status, ordering, and audit trail.
   */
  checklistItems: defineTable({
    checklistKey: v.string(), // The checklist this item belongs to
    text: v.string(), // The item text/description
    isCompleted: v.boolean(), // Whether the item is completed
    order: v.number(), // Display order
    createdAt: v.number(), // When the item was created
    completedAt: v.optional(v.number()), // When the item was completed
    createdBy: v.optional(v.string()), // Session ID of who created the item
    completedBy: v.optional(v.string()), // Session ID of who completed the item
  })
    .index('by_checklist', ['checklistKey'])
    .index('by_checklist_order', ['checklistKey', 'order']),

  /**
   * Attendance tracking for events and meetings.
   * Records attendance status, reasons, and participant information.
   */
  attendanceRecords: defineTable({
    attendanceKey: v.string(), // The attendance session key (hardcoded)
    timestamp: v.number(), // When the attendance was recorded
    userId: v.optional(v.id('users')), // Optional user ID (for authenticated users)
    name: v.optional(v.string()), // Name (required for anonymous users)
    status: v.optional(v.union(v.literal('attending'), v.literal('not_attending'))), // Attendance status
    reason: v.optional(v.string()), // Optional reason for not attending
    remarks: v.optional(v.string()), // Optional remarks for attending
    isManuallyJoined: v.optional(v.boolean()), // Whether this person manually joined the list (vs being in expected list)
  })
    .index('by_attendance', ['attendanceKey'])
    .index('by_name_attendance', ['attendanceKey', 'name'])
    .index('by_user_attendance', ['attendanceKey', 'userId']),

  /**
   * User accounts supporting authenticated, anonymous, and Google OAuth users.
   * Stores user credentials, names, and recovery information.
   */
  users: defineTable(
    v.union(
      v.object({
        type: v.literal('full'),
        name: v.string(),
        username: v.optional(v.string()),
        email: v.string(),
        recoveryCode: v.optional(v.string()),
        accessLevel: v.optional(v.union(v.literal('user'), v.literal('system_admin'))),
        roleNames: v.optional(v.array(v.string())),
        google: v.optional(
          v.object({
            id: v.string(),
            email: v.string(),
            verified_email: v.optional(v.boolean()),
            name: v.string(),
            given_name: v.optional(v.string()),
            family_name: v.optional(v.string()),
            picture: v.optional(v.string()),
            locale: v.optional(v.string()),
            hd: v.optional(v.string()),
          })
        ),
        invitedByInviteId: v.optional(v.id('invites')),
      }),
      v.object({
        type: v.literal('anonymous'),
        name: v.string(), //system generated name
        recoveryCode: v.optional(v.string()),
        accessLevel: v.optional(v.union(v.literal('user'), v.literal('system_admin'))),
        roleNames: v.optional(v.array(v.string())),
      })
    )
  )
    .index('by_username', ['username'])
    .index('by_email', ['email'])
    .index('by_name', ['name'])
    .index('by_googleId', ['google.id'])
    .searchIndex('search_name', { searchField: 'name', filterFields: ['type'] }),

  /**
   * User sessions for authentication and state management.
   * Links session IDs to user accounts with creation timestamps.
   */
  sessions: defineTable({
    sessionId: v.string(), //this is provided by the client
    userId: v.optional(v.id('users')), // undefined for pre-auth invite sessions
    pendingInviteId: v.optional(v.id('invites')),
    createdAt: v.number(),
    authMethod: v.optional(
      v.union(
        v.literal('google'), // Authenticated via Google OAuth
        v.literal('login_code'), // Authenticated via login code
        v.literal('recovery_code'), // Authenticated via recovery code
        v.literal('anonymous'), // Anonymous session
        v.literal('username_password') // Traditional username/password (for future use)
      )
    ), // How the user authenticated for this session
    /** @deprecated No longer used for session expiry; kept for migration compatibility. */
    expiresAt: v.optional(v.number()),
    /** @deprecated No longer used for session expiry; kept for migration compatibility. */
    expiresAtLabel: v.optional(v.string()),
    // Device and activity tracking for session management
    lastActivityAt: v.optional(v.number()), // Timestamp of last activity
    deviceInfo: v.optional(
      v.object({
        userAgent: v.optional(v.string()), // Raw user agent string
        browser: v.optional(v.string()), // Browser name (e.g., "Chrome", "Firefox")
        os: v.optional(v.string()), // Operating system (e.g., "Windows", "macOS", "iOS")
        device: v.optional(v.string()), // Device type (e.g., "Desktop", "Mobile", "Tablet")
      })
    ),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_userId', ['userId']),

  /**
   * High-frequency session activity projection.
   * Stores the latest activity timestamp per session outside the `sessions`
   * row to avoid invalidating session reads on every heartbeat.
   *
   * `sessions.lastActivityAt` is retained as the migration/rolling-deploy
   * compatibility mirror: it is dual-written alongside this projection, and
   * reads fall back to it while projection rows are incomplete or absent
   * (e.g. after deploy-before-migrate or backfill failure).
   */
  sessionActivity: defineTable({
    sessionId: v.id('sessions'),
    lastActivityAt: v.number(),
  }).index('by_sessionId', ['sessionId']),

  /**
   * Temporary login codes for cross-device authentication.
   * Stores time-limited codes for secure device-to-device login.
   */
  loginCodes: defineTable({
    code: v.string(), // The 8-letter login code
    userId: v.id('users'), // The user who generated this code
    createdAt: v.number(), // When the code was created
    expiresAt: v.number(), // When the code expires (1 minute after creation)
  }).index('by_code', ['code']),

  /**
   * Rate limiting for login attempts to prevent brute force attacks.
   * Tracks failed login attempts per session with automatic lockout.
   */
  loginAttempts: defineTable({
    sessionId: v.string(), // The session making the attempt
    attemptCount: v.number(), // Number of failed attempts in the window
    lastAttemptAt: v.number(), // Timestamp of the last attempt
    lockedUntil: v.optional(v.number()), // If locked out, when the lockout expires
  }).index('by_sessionId', ['sessionId']),

  /**
   * Authentication provider configuration for dynamic auth provider setup.
   * Supports multiple auth providers (Google, GitHub, etc.) with unified structure.
   */
  auth_providerConfigs: defineTable({
    type: v.union(v.literal('google')), // Auth provider type (extensible for future providers)
    enabled: v.boolean(), // Whether this auth provider is enabled
    projectId: v.optional(v.string()), // Google Cloud Project ID (optional, for convenience links)
    clientId: v.optional(v.string()), // OAuth client ID
    clientSecret: v.optional(v.string()), // OAuth client secret (encrypted storage recommended)
    redirectUris: v.array(v.string()), // Allowed redirect URIs for OAuth
    configuredBy: v.id('users'), // User who configured this (must be system_admin)
    configuredAt: v.number(), // When this configuration was created/updated
  }).index('by_type', ['type']),

  /**
   * Login requests for authentication provider flows (e.g., Google OAuth).
   * Tracks the state of a login attempt and links to sessions and users.
   */
  auth_loginRequests: defineTable({
    sessionId: v.string(), // Session initiating the login
    status: v.union(v.literal('pending'), v.literal('completed'), v.literal('failed')), // Status of the login request
    error: v.optional(v.string()), // Error message if failed
    createdAt: v.number(), // Timestamp of creation
    completedAt: v.optional(v.number()), // Timestamp of completion
    provider: v.union(v.literal('google')), // e.g., 'google'
    expiresAt: v.number(), // When this login request expires (15 minutes from creation)
    redirectUri: v.string(), // The OAuth redirect URI used for this login request
  }),

  /**
   * Connect requests for authentication provider account linking flows (e.g., Google OAuth).
   * Tracks the state of a connect attempt and links to sessions and users.
   * Separate from login requests to make flow types explicit and ensure proper validation.
   */
  /**
   * Invite codes for controlled signup via invite-only registration.
   */
  invites: defineTable({
    code: v.string(),
    inviteeName: v.string(),
    inviteeEmail: v.string(),
    createdBy: v.id('users'),
    createdAt: v.number(),
    expiresAt: v.optional(v.number()), // undefined = indefinite
    disabled: v.boolean(),
    usedAt: v.optional(v.number()),
    usedByUserId: v.optional(v.id('users')),
  })
    .index('by_code', ['code'])
    .index('by_createdBy', ['createdBy']),

  auth_connectRequests: defineTable({
    sessionId: v.string(), // Session initiating the connect
    status: v.union(v.literal('pending'), v.literal('completed'), v.literal('failed')), // Status of the connect request
    error: v.optional(v.string()), // Error message if failed
    createdAt: v.number(), // Timestamp of creation
    completedAt: v.optional(v.number()), // Timestamp of completion
    provider: v.union(v.literal('google')), // e.g., 'google'
    expiresAt: v.number(), // When this connect request expires (15 minutes from creation)
    redirectUri: v.string(), // The OAuth redirect URI used for this connect request
  }),

  /**
   * JCEP Review Forms for tracking Junior Commander rotation evaluations.
   * Supports multi-stage collaborative form completion between Buddies and Junior Commanders.
   * Each form captures particulars, buddy evaluation, JC reflection, and JC feedback sections.
   */
  reviewForms: defineTable({
    // Schema version for data migration and UI routing
    schemaVersion: v.number(),
    /** Pinned wording revision; a row without the field reads as generation 1 (design A3). */
    questionBankGeneration: v.optional(v.number()),

    // V2: Secret access tokens for anonymous access
    buddyAccessToken: v.string(), // Cryptographically secure token for buddy access
    jcAccessToken: v.string(), // Cryptographically secure token for JC access
    tokenExpiresAt: v.union(v.number(), v.null()), // Optional token expiry timestamp

    // V2: Response visibility control
    buddyResponsesVisibleToJC: v.boolean(), // Whether JC can see buddy's responses
    jcResponsesVisibleToBuddy: v.boolean(), // Whether buddy can see JC's responses
    visibilityChangedAt: v.union(v.number(), v.null()), // When visibility was last changed
    visibilityChangedBy: v.union(v.id('users'), v.null()), // Who changed visibility

    // Particulars
    rotationYear: v.number(), // For indexing by year (e.g., 2025)
    rotationNumber: v.number(), // Rotation number within the year (1-4)
    /** @deprecated Use `rotationNumber`. Kept for forms created before rotation numbers. */
    rotationQuarter: v.optional(v.number()),
    buddyUserId: v.union(v.id('users'), v.null()), // Null when buddy is text-only (token access)
    buddyName: v.string(), // Buddy's display name
    juniorCommanderUserId: v.union(v.id('users'), v.null()), // Null if JC not registered
    juniorCommanderName: v.string(), // JC's display name
    /** Link to the Junior Commander contact. Absent on legacy forms. */
    juniorCommanderContactId: v.optional(v.id('contacts')),
    /** Link to the buddy contact (always a commander when written). Absent on legacy forms. */
    buddyContactId: v.optional(v.id('contacts')),
    ageGroup: v.union(v.literal('RK'), v.literal('DR'), v.literal('AR'), v.literal('ER')), // Age group rotation
    evaluationDate: v.number(), // Timestamp of evaluation
    rotationId: v.optional(v.id('rotations')),
    rotationParticipantId: v.optional(v.id('rotationParticipants')),

    // Next rotation preference (filled by JC)
    nextRotationPreference: v.union(
      v.literal('RK'),
      v.literal('DR'),
      v.literal('AR'),
      v.literal('ER'),
      v.null()
    ),

    // Buddy Evaluation Section (with question text captured)
    buddyEvaluation: v.union(
      v.object({
        tasksParticipated: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        strengths: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        areasForImprovement: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        wordsOfEncouragement: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        completedAt: v.union(v.number(), v.null()),
        completedBy: v.union(v.id('users'), v.null()),
      }),
      v.null()
    ),

    // Junior Commander Reflection Section (with question text captured)
    jcReflection: v.union(
      v.object({
        activitiesParticipated: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        learningsFromJCEP: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        whatToDoDifferently: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        goalsForNextRotation: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        completedAt: v.union(v.number(), v.null()),
        completedBy: v.union(v.id('users'), v.null()),
      }),
      v.null()
    ),

    // Junior Commander Feedback Section (with question text captured)
    jcFeedback: v.union(
      v.object({
        gratitudeToBuddy: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        programFeedback: v.object({
          questionText: v.string(),
          answer: v.string(),
        }),
        completedAt: v.union(v.number(), v.null()),
        completedBy: v.union(v.id('users'), v.null()),
      }),
      v.null()
    ),

    // Meta
    status: reviewStatusValidator,
    submittedAt: v.union(v.number(), v.null()),
    submittedBy: v.union(v.id('users'), v.null()),
    createdBy: v.id('users'),

    // Archive metadata (admin feature)
    archivedAt: v.optional(v.union(v.number(), v.null())),
    archivedBy: v.optional(v.union(v.id('users'), v.null())),
  })
    .index('by_schema_version', ['schemaVersion'])
    .index('by_rotation_year', ['rotationYear'])
    .index('by_rotation_year_number', ['rotationYear', 'rotationNumber'])
    .index('by_buddy', ['buddyUserId'])
    .index('by_junior_commander', ['juniorCommanderUserId'])
    .index('by_year_and_buddy', ['rotationYear', 'buddyUserId'])
    .index('by_year_and_jc', ['rotationYear', 'juniorCommanderUserId'])
    .index('by_year_number_and_buddy', ['rotationYear', 'rotationNumber', 'buddyUserId'])
    .index('by_year_number_and_jc', ['rotationYear', 'rotationNumber', 'juniorCommanderUserId'])
    .index('by_year_and_status', ['rotationYear', 'status'])
    .index('by_year_number_and_status', ['rotationYear', 'rotationNumber', 'status'])
    .index('by_status', ['status'])
    .index('by_buddy_access_token', ['buddyAccessToken'])
    .index('by_jc_access_token', ['jcAccessToken'])
    .index('by_rotation', ['rotationId'])
    .index('by_jc_contact', ['juniorCommanderContactId'])
    .index('by_buddy_contact', ['buddyContactId'])
    .index('by_year_and_jc_contact', ['rotationYear', 'juniorCommanderContactId'])
    .index('by_year_and_buddy_contact', ['rotationYear', 'buddyContactId']),

  /**
   * JCEP Application Forms for public application submissions.
   * Does not require authentication - public applicants can submit.
   * If user is logged in, their userId is associated with the submission.
   */
  jcepApplications: defineTable({
    // Metadata
    submittedAt: v.number(), // Timestamp of submission
    submissionYear: v.number(), // Year of submission for grouping (e.g., 2025)
    /** Programme copy revision the applicant assented to; absent means generation 1 (design A15). */
    programmeContentGeneration: v.optional(v.number()),
    userId: v.optional(v.union(v.id('users'), v.null())), // User who submitted (if logged in)
    /** Contact directory row created or reused for this submission (P1). */
    contactId: v.optional(v.id('contacts')),

    // Section 2: Personal Particulars
    fullName: v.string(),
    contactNumber: v.string(),

    // Section 3: Serving Preferences
    ageGroupChoice1: v.union(v.literal('RK'), v.literal('DR'), v.literal('AR'), v.literal('ER')),
    reasonForChoice1: v.string(),
    ageGroupChoice2: v.union(
      v.literal('RK'),
      v.literal('DR'),
      v.literal('AR'),
      v.literal('ER'),
      v.null()
    ),
    reasonForChoice2: v.union(v.string(), v.null()),

    // Acknowledgements (implicit by submission)
    acknowledgedMottoAndPledge: v.boolean(), // Always true on submit

    // Archive metadata (admin feature)
    archivedAt: v.optional(v.union(v.number(), v.null())),
    archivedBy: v.optional(v.union(v.id('users'), v.null())),
  })
    .index('by_submission_year', ['submissionYear'])
    .index('by_submitted_at', ['submittedAt'])
    .index('by_year_and_submitted', ['submissionYear', 'submittedAt'])
    .index('by_contact', ['contactId', 'submittedAt']),

  /**
   * Contact directory: one immutable person record per member.
   * `memberId` is issued once and never patched; identity never comes from name, phone or email.
   * Archived contacts stay readable. Merged contacts point at their survivor.
   */
  contacts: defineTable({
    memberId: v.string(),
    displayName: v.string(),
    nameKey: v.string(),
    phoneDisplay: v.optional(v.string()),
    phoneNormalized: v.optional(v.string()),
    phoneLast4: v.optional(v.string()),
    email: v.optional(v.string()),
    emailNormalized: v.optional(v.string()),
    birthYear: v.optional(v.number()),
    status: contactStatusValidator,
    stage: contactStageValidator,
    userId: v.optional(v.id('users')),
    mergedIntoContactId: v.optional(v.id('contacts')),
    createdAt: v.number(),
    createdBy: v.optional(v.id('users')),
    updatedAt: v.number(),
  })
    .index('by_member_id', ['memberId'])
    .index('by_user', ['userId'])
    .index('by_status_name', ['status', 'nameKey'])
    .index('by_status_stage_name', ['status', 'stage', 'nameKey'])
    .index('by_name_key', ['nameKey'])
    .index('by_phone', ['phoneNormalized'])
    .index('by_phone_last4', ['phoneLast4'])
    .index('by_email', ['emailNormalized'])
    .searchIndex('search_display_name', {
      searchField: 'displayName',
      filterFields: ['status', 'stage'],
    }),

  /** One row per deployment; allocates member IDs inside the writing transaction. */
  contactMemberIdCounter: defineTable({
    key: v.literal('member'),
    lastIssued: v.number(),
  }).index('by_key', ['key']),

  /** Role history for contacts. A role with no `endedAt` is open. */
  contactRoles: defineTable({
    contactId: v.id('contacts'),
    role: contactRoleValidator,
    startedAt: v.number(),
    endedAt: v.optional(v.number()),
    source: v.union(
      v.literal('application'),
      v.literal('candidate'),
      v.literal('rotation'),
      v.literal('promotion'),
      v.literal('backfill')
    ),
    sourceRef: v.optional(v.string()),
    createdBy: v.optional(v.id('users')),
  })
    .index('by_contact_role', ['contactId', 'role'])
    .index('by_role_contact', ['role', 'contactId']),

  /**
   * Tags held by a contact: one row per tag and time span.
   * A row with no `endedAt` is active. At most one active row exists per
   * (contactId, namespace, value); a removed row stays as history.
   * A tag is a label: it never changes a role, a stage, a status or a permission.
   */
  contactTags: defineTable({
    contactId: v.id('contacts'),
    namespace: v.string(),
    value: v.string(),
    startedAt: v.number(),
    startedBy: v.optional(v.id('users')),
    endedAt: v.optional(v.number()),
    endedBy: v.optional(v.id('users')),
  })
    .index('by_contact_active', ['contactId', 'endedAt', 'namespace', 'value'])
    .index('by_namespace_value_active', ['namespace', 'value', 'endedAt', 'contactId']),

  /** Directional duplicate hints. Each pair stores both directions. */
  contactDuplicateSuggestions: defineTable({
    contactId: v.id('contacts'),
    matchedContactId: v.id('contacts'),
    reasons: v.array(v.union(v.literal('name'), v.literal('phone'), v.literal('email'))),
    status: v.union(v.literal('open'), v.literal('dismissed'), v.literal('merged')),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
    resolvedBy: v.optional(v.id('users')),
  })
    .index('by_contact_status', ['contactId', 'status'])
    .index('by_pair', ['contactId', 'matchedContactId'])
    .index('by_status', ['status']),

  /**
   * Merge lineage. One row per merge, kept for ever so unmerge can reverse exactly
   * the rows the merge moved. `moved` stores row ids, never a query.
   */
  contactMerges: defineTable({
    sourceContactId: v.id('contacts'),
    survivorContactId: v.id('contacts'),
    status: v.union(v.literal('merged'), v.literal('undone')),
    sourceStatusBefore: v.union(v.literal('active'), v.literal('archived')),
    moved: v.object({
      applicationIds: v.array(v.id('jcepApplications')),
      participantIds: v.array(v.id('rotationParticipants')),
      historyIds: v.array(v.id('contactRotationHistory')),
      jcFormIds: v.array(v.id('reviewForms')),
      buddyFormIds: v.array(v.id('reviewForms')),
      candidateRowIds: v.array(v.id('programmeCandidates')),
      roleIds: v.array(v.id('contactRoles')),
      /**
       * Source role rows the survivor already held open for the same role. They never move,
       * so unmerge needs no restore step for them. Recorded for lineage and audit.
       */
      droppedRoleIds: v.optional(v.array(v.id('contactRoles'))),
      /** Source tag rows the survivor already held active. They stay on the source. */
      droppedTagIds: v.optional(v.array(v.id('contactTags'))),
      /** Source tag rows the merge moved to the survivor. Unmerge returns them. */
      tagIds: v.optional(v.array(v.id('contactTags'))),
      userId: v.optional(v.id('users')),
    }),
    mergedAt: v.number(),
    mergedBy: v.id('users'),
    undoneAt: v.optional(v.number()),
    undoneBy: v.optional(v.id('users')),
  })
    .index('by_source', ['sourceContactId', 'mergedAt'])
    .index('by_survivor', ['survivorContactId', 'mergedAt']),

  /** Insert-only audit log. Only `appendAudit` in `convex/directory/store.ts` writes here. */
  contactAuditEntries: defineTable({
    contactId: v.id('contacts'),
    action: v.union(
      v.literal('create'),
      v.literal('update'),
      v.literal('archive'),
      v.literal('unarchive'),
      v.literal('role_add'),
      v.literal('role_end'),
      v.literal('link_account'),
      v.literal('unlink_account'),
      v.literal('merge'),
      v.literal('unmerge'),
      v.literal('link_application'),
      v.literal('link_participant'),
      v.literal('end_participant'),
      v.literal('link_review_form'),
      v.literal('candidate_sync'),
      v.literal('tag_add'),
      v.literal('tag_remove'),
      v.literal('duplicate_dismiss')
    ),
    actorKind: v.union(
      v.literal('user'),
      v.literal('public_application'),
      v.literal('system'),
      v.literal('access_link')
    ),
    actorUserId: v.optional(v.id('users')),
    at: v.number(),
    changes: v.array(
      v.object({
        field: v.string(),
        before: v.union(v.string(), v.number(), v.boolean(), v.null()),
        after: v.union(v.string(), v.number(), v.boolean(), v.null()),
      })
    ),
    relatedId: v.optional(v.string()),
  }).index('by_contact_at', ['contactId', 'at']),

  /**
   * JCEP Rotations — first-class evaluation cycles.
   * System admins create rotations; participants are explicitly assigned.
   */
  rotations: defineTable({
    rotationYear: v.number(),
    rotationQuarter: v.number(), // 1-4
    evaluationDate: v.number(),
    label: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.id('users'),
  })
    .index('by_year_quarter', ['rotationYear', 'rotationQuarter'])
    .index('by_year', ['rotationYear']),

  /**
   * Participants (Junior Commanders) assigned to a rotation.
   * Links rotation ↔ jcepApplications for stable identity across review forms.
   */
  rotationParticipants: defineTable({
    rotationId: v.id('rotations'),
    applicationId: v.optional(v.id('jcepApplications')),
    contactId: v.optional(v.id('contacts')),
    fullName: v.string(),
    ageGroup: ageGroupValidator,
    addedAt: v.number(),
    addedBy: v.id('users'),
  })
    .index('by_rotation', ['rotationId'])
    .index('by_rotation_and_application', ['rotationId', 'applicationId'])
    .index('by_application', ['applicationId'])
    .index('by_contact', ['contactId'])
    .index('by_rotation_and_contact', ['rotationId', 'contactId']),

  /**
   * One row per participant placement, keep-forever history.
   * `participantId` may point to a deleted `rotationParticipants` row after removal; that is
   * expected. Readers treat a missing participant as history only.
   */
  contactRotationHistory: defineTable({
    contactId: v.id('contacts'),
    rotationId: v.id('rotations'),
    participantId: v.id('rotationParticipants'),
    rotationYear: v.number(),
    rotationSlot: v.number(),
    ageGroup: ageGroupValidator,
    applicationId: v.optional(v.id('jcepApplications')),
    startedAt: v.number(),
    startedBy: v.id('users'),
    endedAt: v.optional(v.number()),
    endedBy: v.optional(v.id('users')),
    endReason: v.optional(v.union(v.literal('removed'), v.literal('moved'))),
  })
    .index('by_contact_started', ['contactId', 'startedAt'])
    .index('by_participant', ['participantId'])
    .index('by_rotation', ['rotationId']),

  /**
   * Programme candidate directory. One row per candidate, keyed by the opaque legacy
   * `candidateId` string. The id has no format rule and no ordering meaning.
   * `contactId` links the candidate to its contact; identity and name live on the row.
   * Batch assignment lives in `programmeCandidateMemberships`, never in a birth year here.
   * FROZEN since the contact-tag release: no product writes; delete in a later change.
   */
  programmeCandidates: defineTable({
    candidateId: v.string(),
    fullName: v.string(),
    birthYear: v.number(),
    revision: v.number(),
    deleted: v.boolean(),
    contactId: v.optional(v.id('contacts')),
  })
    .index('by_candidate_id', ['candidateId'])
    .index('by_active_birth_year', ['deleted', 'birthYear', 'candidateId'])
    .index('by_contact', ['contactId']),

  /**
   * Frozen counter table. No code reads or writes it. A deployment holds a row only when the
   * removed `seedCandidateIdCounter` step ran before the contact-tag release.
   * FROZEN since the contact-tag release: delete in a later change.
   */
  programmeCandidateIdCounter: defineTable({
    key: v.literal('candidate'),
    lastIssued: v.number(),
  }).index('by_key', ['key']),

  /**
   * The batch catalogue: one row per known JCEP batch year. It holds no counts.
   * Phase A keeps the two legacy fields optional; a later package narrows them.
   * `birthYear` and `activeCount` are the pre-membership projection. Only the one-time
   * conversion migration reads them.
   * FROZEN since the contact-tag release: no product writes; delete in a later change.
   */
  programmeCandidateBatches: defineTable({
    batchYear: v.optional(v.number()),
    /** @deprecated Use `batchYear`. Legacy projection; read only by `convertCandidateBatches`. */
    birthYear: v.optional(v.number()),
    /** @deprecated The catalogue holds no counts. Read only by `convertCandidateBatches`. */
    activeCount: v.optional(v.number()),
  })
    .index('by_batch_year', ['batchYear'])
    .index('by_birth_year', ['birthYear']),

  /**
   * One row per candidate and batch year. An open row has no `endedAt`.
   * Membership is explicit, so a birth-year edit never moves a candidate.
   * FROZEN since the contact-tag release: no product writes; delete in a later change.
   */
  programmeCandidateMemberships: defineTable({
    candidateRowId: v.id('programmeCandidates'),
    batchYear: v.number(),
    startedAt: v.number(),
    startedBy: v.optional(v.id('users')),
    endedAt: v.optional(v.number()),
    endedBy: v.optional(v.id('users')),
  })
    .index('by_candidate_active', ['candidateRowId', 'endedAt', 'batchYear'])
    .index('by_batch_active', ['batchYear', 'endedAt', 'candidateRowId']),

  /**
   * Age-group display catalogue — one row per protocol code (design A4/A5, C1).
   * `applicationDescriptionOverride` carries the context-specific RK spelling; absent = use the
   * review label. Read by the reference CLI; web readers switch over at cutover.
   */
  ageGroupOptions: defineTable({
    code: ageGroupValidator,
    reviewLabel: v.string(),
    applicationDescriptionOverride: v.optional(v.string()),
    revision: v.number(),
  }).index('by_code', ['code']),

  /** Programme schedule metadata singleton (design A12/A13). Google Sheets owns the contents. */
  programmeSchedule: defineTable({
    key: v.literal('schedule'),
    url: v.string(),
    title: v.string(),
    description: v.string(),
    revision: v.number(),
  }).index('by_key', ['key']),

  /**
   * Published review prompt revisions (design A3). `id` on the wire is `schemaVersion:generation`.
   */
  reviewQuestionBanks: defineTable({
    schemaVersion: v.number(),
    generation: v.number(),
    state: lifecycleValidator,
    revision: v.number(),
    content: questionsValidator,
  })
    .index('by_schema_generation', ['schemaVersion', 'generation'])
    .index('by_schema_state_generation', ['schemaVersion', 'state', 'generation']),

  /**
   * Published application copy revisions (design A14/A15). Immutable once published; a new
   * generation is a new row. `id` on the wire is the generation string.
   */
  programmeApplicationContent: defineTable({
    generation: v.number(),
    state: lifecycleValidator,
    revision: v.number(),
    content: programmeApplicationCopyValidator,
  })
    .index('by_generation', ['generation'])
    .index('by_state_generation', ['state', 'generation']),

  /**
   * Migration bootstrap anchor: one row per frozen reference snapshot.
   * Read by `convex/migrations.ts` and `scripts/migrate-lib.ts` to prove a seed group completed.
   */
  referenceDataBootstrap: defineTable({
    key: v.literal(REFERENCE_SEED_KEY),
    completed: v.array(v.string()),
  }).index('by_key', ['key']),
});
