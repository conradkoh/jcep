import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  DataList,
  DataListField,
  DataListItem,
  DataListItemFooter,
  DataListItemHeader,
} from './data-list';

describe('DataList', () => {
  it('renders a list item with header, fields, and footer', () => {
    render(
      <DataList>
        <DataListItem>
          <DataListItemHeader title="Alice Tan">
            <span>Active</span>
          </DataListItemHeader>
          <DataListField label="Age Group">JC1</DataListField>
          <DataListItemFooter>
            <button type="button">Action</button>
          </DataListItemFooter>
        </DataListItem>
      </DataList>
    );

    expect(screen.getByText('Alice Tan')).toBeInTheDocument();
    expect(screen.getByText('Age Group')).toBeInTheDocument();
    expect(screen.getByText('JC1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Action' })).toBeInTheDocument();
  });

  it('lets the header title shrink and wrap beside the badge', () => {
    render(
      <DataList>
        <DataListItem>
          <DataListItemHeader title="Alexandria Montgomery-Fitzgerald O’Connor">
            <span>COMMANDER</span>
          </DataListItemHeader>
        </DataListItem>
      </DataList>
    );
    const title = screen.getByText('Alexandria Montgomery-Fitzgerald O’Connor');
    expect(title).toHaveClass('min-w-0');
    expect(title).toHaveClass('wrap-anywhere');
    expect(screen.getByText('COMMANDER')).toBeInTheDocument();
  });
});
