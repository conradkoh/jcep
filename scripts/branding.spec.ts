import { describe, expect, it } from 'bun:test';

import {
  applyLandingPageBranding,
  applyLayoutBranding,
  applyManifestBranding,
  applyNavigationBranding,
} from './branding';

// Fixtures hold the template defaults as the upstream template ships them. A branded fork
// rewrites its own files, so these tests use fixtures instead of reading the repository content.
const values = {
  appName: 'Acme Widgets',
  appShortName: 'Acme',
  appDescription: 'Acme description',
  landingPageTitle: 'Welcome to Acme',
};

const navigationSource = `const APP_SHORT_NAME = 'Next Convex';
`;

const manifestSource = `export default function manifest() {
  return {
    name: 'Next Convex App',
    short_name: 'Next Convex',
    description: 'A Next.js app with Convex backend',
  };
}
`;

const layoutSource = `export const metadata: Metadata = {
  title: 'Next Convex App',
  description: 'A Next.js app with Convex backend',
  appleWebApp: {
    capable: true,
    title: 'Next Convex App',
  },
  applicationName: 'Next Convex App',
};
`;

const landingPageSource = `<main className="flex">
  <h1>Convex + Next Starter App</h1>
</main>
`;

describe('applyNavigationBranding', () => {
  it('rewrites the single brand constant so loading and resolved states agree', () => {
    expect(applyNavigationBranding(navigationSource, values.appShortName)).toBe(
      `const APP_SHORT_NAME = 'Acme';\n`
    );
  });

  it('is idempotent', () => {
    const once = applyNavigationBranding(navigationSource, values.appShortName);
    const twice = applyNavigationBranding(once, values.appShortName);

    expect(twice).toBe(once);
  });
});

describe('applyManifestBranding', () => {
  it('removes template strings and writes the new values', () => {
    expect(applyManifestBranding(manifestSource, values)).toBe(
      `export default function manifest() {
  return {
    name: 'Acme Widgets',
    short_name: 'Acme',
    description: 'Acme description',
  };
}
`
    );
  });
});

describe('applyLayoutBranding', () => {
  it('removes template strings and writes the new values', () => {
    expect(applyLayoutBranding(layoutSource, values)).toBe(
      `export const metadata: Metadata = {
  title: 'Acme Widgets',
  description: 'Acme description',
  appleWebApp: {
    capable: true,
    title: 'Acme Widgets',
  },
  applicationName: 'Acme Widgets',
};
`
    );
  });
});

describe('applyLandingPageBranding', () => {
  it('removes the template title and writes the new value', () => {
    expect(applyLandingPageBranding(landingPageSource, values.landingPageTitle)).toBe(
      `<main className="flex">
  <h1>Welcome to Acme</h1>
</main>
`
    );
  });
});
