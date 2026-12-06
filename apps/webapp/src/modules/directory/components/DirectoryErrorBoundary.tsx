'use client';

import { TriangleAlert } from 'lucide-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface DirectoryErrorBoundaryProps {
  title?: string;
  children: React.ReactNode;
}

interface DirectoryErrorBoundaryState {
  hasError: boolean;
}

/**
 * Recovers from a failed directory query. Convex throws during render, so a boundary is the
 * only recovery path. `Try again` clears the error and remounts the children.
 */
export class DirectoryErrorBoundary extends React.Component<
  DirectoryErrorBoundaryProps,
  DirectoryErrorBoundaryState
> {
  state: DirectoryErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): DirectoryErrorBoundaryState {
    return { hasError: true };
  }

  private readonly retry = () => this.setState({ hasError: false });

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <Card className="p-8 text-center">
        <TriangleAlert className="mx-auto mb-3 size-10 text-destructive/60" />
        <h2 className="text-lg font-semibold text-foreground">
          {this.props.title ?? 'Could not load the directory'}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">The directory did not load. Try again.</p>
        <Button variant="outline" className="mt-4" onClick={this.retry}>
          Try again
        </Button>
      </Card>
    );
  }
}
