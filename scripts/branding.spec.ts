import { describe, expect, it } from 'bun:test';

import {
  applyLandingPageBranding,
  applyLayoutBranding,
  applyManifestBranding,
  applyNavigationBranding,
} from './branding';

// Template defaults as the upstream template ships them. A branded fork rewrites its own
// files, so these tests use fixtures instead of reading the repository content.
const TEMPLATE_APP_NAME = 'Next Convex App';
const TEMPLATE_APP_SHORT_NAME = 'Next Convex';
const TEMPLATE_APP_DESCRIPTION = 'A Next.js app with Convex backend';
const TEMPLATE_LANDING_PAGE_TITLE = 'Convex + Next Starter App';

const values = {
  appName: 'Acme Widgets',
  appShortName: 'Acme',
  appDescription: 'Acme description',
  landingPageTitle: 'Welcome to Acme',
};

const navigationSource = `const APP_SHORT_NAME = '${TEMPLATE_APP_SHORT_NAME}';
`;

const manifestSource = `export default function manifest() {
  return {
    name: '${TEMPLATE_APP_NAME}',
    short_name: '${TEMPLATE_APP_SHORT_NAME}',
    description: '${TEMPLATE_APP_DESCRIPTION}',
  };
}
`;

const layoutSource = `export const metadata: Metadata = {
  title: '${TEMPLATE_APP_NAME}',
  description: '${TEMPLATE_APP_DESCRIPTION}',
  appleWebApp: {
    capable: true,
    title: '${TEMPLATE_APP_NAME}',
  },
  applicationName: '${TEMPLATE_APP_NAME}',
};
`;

const landingPageSource = `<main className="flex">
  <h1>${TEMPLATE_LANDING_PAGE_TITLE}</h1>
</main>
`;

describe('applyNavigationBranding', () => {
  it('rewrites the single brand constant so loading and resolved states agree', () => {
    expect(navigationSource).toContain(TEMPLATE_APP_SHORT_NAME);

    const output = applyNavigationBranding(navigationSource, values.appShortName);

    expect(output).toContain(`const APP_SHORT_NAME = '${values.appShortName}';`);
    expect(output).not.toContain(TEMPLATE_APP_SHORT_NAME);
  });

  it('is idempotent', () => {
    const once = applyNavigationBranding(navigationSource, values.appShortName);
    const twice = applyNavigationBranding(once, values.appShortName);

    expect(twice).toBe(once);
  });
});

describe('applyManifestBranding', () => {
  it('removes template strings and writes the new values', () => {
    expect(manifestSource).toContain(TEMPLATE_APP_NAME);
    expect(manifestSource).toContain(TEMPLATE_APP_DESCRIPTION);

    const output = applyManifestBranding(manifestSource, values);

    expect(output).not.toContain(TEMPLATE_APP_NAME);
    expect(output).not.toContain(TEMPLATE_APP_DESCRIPTION);
    expect(output).toContain(`name: '${values.appName}'`);
    expect(output).toContain(`short_name: '${values.appShortName}'`);
    expect(output).toContain(`description: '${values.appDescription}'`);
  });
});

describe('applyLayoutBranding', () => {
  it('removes template strings and writes the new values', () => {
    expect(layoutSource).toContain(TEMPLATE_APP_NAME);
    expect(layoutSource).toContain(TEMPLATE_APP_DESCRIPTION);

    const output = applyLayoutBranding(layoutSource, values);

    expect(output).not.toContain(TEMPLATE_APP_NAME);
    expect(output).not.toContain(TEMPLATE_APP_DESCRIPTION);
    expect(output).toContain(`title: '${values.appName}'`);
    expect(output).toContain(`description: '${values.appDescription}'`);
    expect(output).toContain(`applicationName: '${values.appName}'`);
  });
});

describe('applyLandingPageBranding', () => {
  it('removes the template title and writes the new value', () => {
    expect(landingPageSource).toContain(TEMPLATE_LANDING_PAGE_TITLE);

    const output = applyLandingPageBranding(landingPageSource, values.landingPageTitle);

    expect(output).not.toContain(TEMPLATE_LANDING_PAGE_TITLE);
    expect(output).toContain(values.landingPageTitle);
  });
});
