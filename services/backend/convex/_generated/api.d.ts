/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as ageGroups from "../ageGroups.js";
import type * as appinfo from "../appinfo.js";
import type * as attendance from "../attendance.js";
import type * as auth from "../auth.js";
import type * as auth_google from "../auth/google.js";
import type * as candidates_backfill from "../candidates/backfill.js";
import type * as candidates_store from "../candidates/store.js";
import type * as checklists from "../checklists.js";
import type * as cleanupTasks from "../cleanupTasks.js";
import type * as crypto from "../crypto.js";
import type * as directory_accounts from "../directory/accounts.js";
import type * as directory_backfill from "../directory/backfill.js";
import type * as directory_candidates from "../directory/candidates.js";
import type * as directory_contactForms from "../directory/contactForms.js";
import type * as directory_contactMerges from "../directory/contactMerges.js";
import type * as directory_contacts from "../directory/contacts.js";
import type * as directory_merges from "../directory/merges.js";
import type * as directory_reviewAccess from "../directory/reviewAccess.js";
import type * as directory_reviewLinks from "../directory/reviewLinks.js";
import type * as directory_scope from "../directory/scope.js";
import type * as directory_store from "../directory/store.js";
import type * as directory_tagStore from "../directory/tagStore.js";
import type * as directory_tags from "../directory/tags.js";
import type * as discussions from "../discussions.js";
import type * as e2e from "../e2e.js";
import type * as jcepApplications from "../jcepApplications.js";
import type * as migration from "../migration.js";
import type * as migrationData_auditedDataV1 from "../migrationData/auditedDataV1.js";
import type * as migrations from "../migrations.js";
import type * as presentations from "../presentations.js";
import type * as programmeAdministration from "../programmeAdministration.js";
import type * as programmeApplicationContent from "../programmeApplicationContent.js";
import type * as programmeSchedule from "../programmeSchedule.js";
import type * as referenceContracts from "../referenceContracts.js";
import type * as reviewForms from "../reviewForms.js";
import type * as reviewQuestionBanks from "../reviewQuestionBanks.js";
import type * as rotations from "../rotations.js";
import type * as serviceDesk from "../serviceDesk.js";
import type * as sessions from "../sessions.js";
import type * as system_auth_google from "../system/auth/google.js";
import type * as system_invites from "../system/invites.js";
import type * as system_users from "../system/users.js";
import type * as utils_referencePagination from "../utils/referencePagination.js";
import type * as utils_referenceWrites from "../utils/referenceWrites.js";
import type * as utils_tokenUtils from "../utils/tokenUtils.js";
import type * as utils_versionedPublication from "../utils/versionedPublication.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  ageGroups: typeof ageGroups;
  appinfo: typeof appinfo;
  attendance: typeof attendance;
  auth: typeof auth;
  "auth/google": typeof auth_google;
  "candidates/backfill": typeof candidates_backfill;
  "candidates/store": typeof candidates_store;
  checklists: typeof checklists;
  cleanupTasks: typeof cleanupTasks;
  crypto: typeof crypto;
  "directory/accounts": typeof directory_accounts;
  "directory/backfill": typeof directory_backfill;
  "directory/candidates": typeof directory_candidates;
  "directory/contactForms": typeof directory_contactForms;
  "directory/contactMerges": typeof directory_contactMerges;
  "directory/contacts": typeof directory_contacts;
  "directory/merges": typeof directory_merges;
  "directory/reviewAccess": typeof directory_reviewAccess;
  "directory/reviewLinks": typeof directory_reviewLinks;
  "directory/scope": typeof directory_scope;
  "directory/store": typeof directory_store;
  "directory/tagStore": typeof directory_tagStore;
  "directory/tags": typeof directory_tags;
  discussions: typeof discussions;
  e2e: typeof e2e;
  jcepApplications: typeof jcepApplications;
  migration: typeof migration;
  "migrationData/auditedDataV1": typeof migrationData_auditedDataV1;
  migrations: typeof migrations;
  presentations: typeof presentations;
  programmeAdministration: typeof programmeAdministration;
  programmeApplicationContent: typeof programmeApplicationContent;
  programmeSchedule: typeof programmeSchedule;
  referenceContracts: typeof referenceContracts;
  reviewForms: typeof reviewForms;
  reviewQuestionBanks: typeof reviewQuestionBanks;
  rotations: typeof rotations;
  serviceDesk: typeof serviceDesk;
  sessions: typeof sessions;
  "system/auth/google": typeof system_auth_google;
  "system/invites": typeof system_invites;
  "system/users": typeof system_users;
  "utils/referencePagination": typeof utils_referencePagination;
  "utils/referenceWrites": typeof utils_referenceWrites;
  "utils/tokenUtils": typeof utils_tokenUtils;
  "utils/versionedPublication": typeof utils_versionedPublication;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  aggregate: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"aggregate">;
  migrations: import("@convex-dev/migrations/_generated/component.js").ComponentApi<"migrations">;
};
