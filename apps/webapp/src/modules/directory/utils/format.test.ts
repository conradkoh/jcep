import { describe, expect, it } from 'vitest';

import {
  formatAuditAction,
  formatAuditField,
  formatChange,
  formatDate,
  formatDateTime,
  formatMemberId,
  formatReviewStatus,
  formatRole,
  formatRotationPeriod,
  recentYears,
} from './format';

const DAY = new Date(2026, 11, 6, 14, 32).getTime();

describe('directory format helpers', () => {
  it('pads a serial into a member ID', () => {
    expect(formatMemberId(12)).toBe('M00012');
  });

  it('formats a date and an audit timestamp in en-GB', () => {
    expect(formatDate(DAY)).toBe('6 Dec 2026');
    expect(formatDateTime(DAY)).toBe('6 Dec 2026, 14:32');
  });

  it('formats a rotation period', () => {
    expect(formatRotationPeriod(2026, 2)).toBe('2026 · Rotation 2');
  });

  it('formats each role label', () => {
    expect(formatRole('applicant')).toBe('Applicant');
    expect(formatRole('candidate')).toBe('Candidate');
    expect(formatRole('junior_commander')).toBe('Junior Commander');
    expect(formatRole('commander')).toBe('Commander');
  });

  it('formats all four review statuses', () => {
    expect(formatReviewStatus('not_started')).toBe('Not Started');
    expect(formatReviewStatus('in_progress')).toBe('In Progress');
    expect(formatReviewStatus('complete')).toBe('Complete');
    expect(formatReviewStatus('submitted')).toBe('Submitted');
  });

  it('formats every audit action and passes an unknown action through', () => {
    expect(formatAuditAction('create')).toBe('Contact created');
    expect(formatAuditAction('update')).toBe('Contact updated');
    expect(formatAuditAction('archive')).toBe('Contact archived');
    expect(formatAuditAction('unarchive')).toBe('Contact unarchived');
    expect(formatAuditAction('role_add')).toBe('Role added');
    expect(formatAuditAction('role_end')).toBe('Role ended');
    expect(formatAuditAction('link_account')).toBe('Account linked');
    expect(formatAuditAction('unlink_account')).toBe('Account unlinked');
    expect(formatAuditAction('merge')).toBe('Contact merged');
    expect(formatAuditAction('unmerge')).toBe('Merge undone');
    expect(formatAuditAction('link_application')).toBe('Application linked');
    expect(formatAuditAction('link_participant')).toBe('Rotation linked');
    expect(formatAuditAction('end_participant')).toBe('Rotation ended');
    expect(formatAuditAction('link_review_form')).toBe('Review form linked');
    expect(formatAuditAction('candidate_sync')).toBe('Candidate record updated');
    expect(formatAuditAction('tag_add')).toBe('Tag added');
    expect(formatAuditAction('tag_remove')).toBe('Tag removed');
    expect(formatAuditAction('duplicate_dismiss')).toBe('Duplicate hint dismissed');
    expect(formatAuditAction('unknown_action')).toBe('unknown_action');
  });

  it('formats an audit field and a null change', () => {
    expect(formatAuditField('displayName')).toBe('Name');
    expect(formatAuditField('tag')).toBe('Tag');
    expect(formatAuditField('mystery')).toBe('mystery');
    expect(formatChange(null)).toBe('—');
    expect(formatChange(42)).toBe('42');
  });

  it('lists five years ending at the fixed current year', () => {
    expect(recentYears(5, new Date(2026, 11, 6).getTime())).toEqual([2026, 2025, 2024, 2023, 2022]);
  });
});
