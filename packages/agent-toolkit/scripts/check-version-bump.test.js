const { checkBump, compareVersions } = require('./check-version-bump');

describe('compareVersions', () => {
  it('orders by major, minor and patch numerically', () => {
    expect(compareVersions('5.80.12', '5.80.11')).toBeGreaterThan(0);
    expect(compareVersions('5.80.11', '5.80.11')).toBe(0);
    expect(compareVersions('5.9.0', '5.80.0')).toBeLessThan(0);
    expect(compareVersions('6.0.0', '5.99.99')).toBeGreaterThan(0);
  });
});

describe('checkBump', () => {
  const changelog = '# Changelog\n\n## 5.80.12\n\n- skills\n\n## 5.80.11\n';

  it('passes when nothing in the package changed, whatever the version', () => {
    expect(checkBump({ changedFiles: [], baseVersion: '5.80.11', headVersion: '5.80.11', changelog: '' })).toEqual(
      [],
    );
  });

  it('passes a bumped version with a CHANGELOG entry', () => {
    expect(
      checkBump({ changedFiles: ['packages/agent-toolkit/src/index.ts'], baseVersion: '5.80.11', headVersion: '5.80.12', changelog }),
    ).toEqual([]);
  });

  it('fails an unbumped version and a missing CHANGELOG entry', () => {
    const errors = checkBump({
      changedFiles: ['packages/agent-toolkit/src/index.ts'],
      baseVersion: '5.80.11',
      headVersion: '5.80.11',
      changelog: '# Changelog\n\n## 5.80.10\n',
    });
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/version is still 5\.80\.11/);
    expect(errors[1]).toMatch(/no '## 5\.80\.11' entry/);
  });

  it('does not accept a CHANGELOG heading for a longer version', () => {
    expect(
      checkBump({
        changedFiles: ['packages/agent-toolkit/src/index.ts'],
        baseVersion: '5.80.1',
        headVersion: '5.80.2',
        changelog: '## 5.80.21\n',
      }),
    ).toEqual(["packages/agent-toolkit/CHANGELOG.md has no '## 5.80.2' entry"]);
  });
});
