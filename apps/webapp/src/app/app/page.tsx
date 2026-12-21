'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import { useSessionQuery } from 'convex-helpers/react/sessions';
import { Calendar, ClipboardList, Contact, FileText, Settings } from 'lucide-react';
import Link from 'next/link';

import { NavCard } from './DashboardNavCard';
import { ProgrammeAdministrationSection } from './ProgrammeAdministrationSection';

import {
  APPLICATIONS_MANAGE_PERMISSION,
  DIRECTORY_MANAGE_PERMISSION,
  REVIEWS_MANAGE_PERMISSION,
  ROTATIONS_MANAGE_PERMISSION,
  SYSTEM_ADMIN_ACCESS_PERMISSION,
  useHasPermission,
} from '@/application/auth';
import { Button } from '@/components/ui/button';
import { useAuthState } from '@/modules/auth/AuthProvider';

/**
 * Displays the main application dashboard with navigation links.
 */
export default function AppPage() {
  const authState = useAuthState();
  const isAuthenticated = authState?.state === 'authenticated';
  const canManageReviews = useHasPermission(REVIEWS_MANAGE_PERMISSION);
  const canManageRotations = useHasPermission(ROTATIONS_MANAGE_PERMISSION);
  const canManageApplications = useHasPermission(APPLICATIONS_MANAGE_PERMISSION);
  const canManageDirectory = useHasPermission(DIRECTORY_MANAGE_PERMISSION);
  const hasSystemAdminAccess = useHasPermission(SYSTEM_ADMIN_ACCESS_PERMISSION);
  const schedule = useSessionQuery(
    api.programmeSchedule.getDashboardSchedule,
    isAuthenticated ? {} : 'skip'
  );

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="bg-card rounded-lg shadow-md p-6">
          <div className="flex justify-between items-center mb-6">
            <h1 className="text-3xl font-bold">Welcome to JCEP</h1>

            {isAuthenticated && (
              <Link href="/app/profile">
                <Button variant="outline" size="sm">
                  View Profile
                </Button>
              </Link>
            )}
          </div>

          <div className="space-y-8">
            {(canManageReviews ||
              canManageRotations ||
              canManageApplications ||
              canManageDirectory) && (
              <ProgrammeAdministrationSection
                canManageApplications={canManageApplications}
                canManageRotations={canManageRotations}
                canManageReviews={canManageReviews}
                canManageDirectory={canManageDirectory}
              />
            )}

            {hasSystemAdminAccess && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                  System Administration
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <NavCard
                    href="/app/system-admin"
                    icon={<Settings className="h-6 w-6 text-primary" />}
                    title="System Admin"
                    description="System configuration and administration"
                  />
                </div>
              </section>
            )}

            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Quick Links
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <NavCard
                  href="/app/my-record"
                  icon={<Contact className="h-6 w-6 text-primary" />}
                  title="My Record"
                  description="View your JCEP stage, rotations and review status"
                />
                <NavCard
                  href="/app/review"
                  icon={<ClipboardList className="h-6 w-6 text-primary" />}
                  title="My Review Forms"
                  description="View and manage your review forms"
                />
                <NavCard
                  href="/apply"
                  icon={<FileText className="h-6 w-6 text-primary" />}
                  title="Apply to JCEP"
                  description="Submit an application to join the programme"
                />
                {schedule?.ready === true ? (
                  <NavCard
                    href={schedule.value.url}
                    icon={<Calendar className="h-6 w-6 text-primary" />}
                    title={schedule.value.title}
                    description={schedule.value.description}
                    external
                  />
                ) : schedule === undefined ? (
                  <div className="p-6 border border-border rounded-lg">
                    <div className="h-5 w-40 rounded bg-muted animate-pulse" />
                    <div className="mt-3 h-4 w-56 rounded bg-muted animate-pulse" />
                  </div>
                ) : (
                  <div className="p-6 border border-dashed border-border rounded-lg">
                    <p className="text-sm text-muted-foreground">
                      The programme schedule is unavailable. Refresh the page to try again.
                    </p>
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
