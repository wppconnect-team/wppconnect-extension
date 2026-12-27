type ParsedVersion = {
  core: number[];
  prerelease: string[];
};

function parseVersion(value: string): ParsedVersion {
  const normalized = value.trim().replace(/^v/i, '').split('+')[0];
  const dashIndex = normalized.indexOf('-');
  const corePart = dashIndex === -1 ? normalized : normalized.slice(0, dashIndex);
  const prereleasePart = dashIndex === -1 ? '' : normalized.slice(dashIndex + 1);

  return {
    core: corePart.split('.').map(part => Number.parseInt(part, 10) || 0),
    prerelease: prereleasePart ? prereleasePart.split('.') : []
  };
}

function comparePrerelease(left: string[], right: string[]): number {
  if (left.length === 0 && right.length === 0) return 0;
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;

  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index++) {
    const leftPart = left[index];
    const rightPart = right[index];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;

    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);

    if (leftNumeric && rightNumeric) {
      const diff = Number(leftPart) - Number(rightPart);
      if (diff !== 0) return diff;
    } else if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1;
    } else if (leftPart !== rightPart) {
      return leftPart < rightPart ? -1 : 1;
    }
  }

  return 0;
}

export function compareVersions(left: string, right: string): number {
  const leftVersion = parseVersion(left);
  const rightVersion = parseVersion(right);
  const length = Math.max(leftVersion.core.length, rightVersion.core.length);

  for (let index = 0; index < length; index++) {
    const diff = (leftVersion.core[index] || 0) - (rightVersion.core[index] || 0);
    if (diff !== 0) return diff;
  }

  return comparePrerelease(leftVersion.prerelease, rightVersion.prerelease);
}

export default compareVersions;
