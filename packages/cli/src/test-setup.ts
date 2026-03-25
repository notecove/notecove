// Mock chalk to avoid ESM issues in Jest
jest.mock('chalk', () => ({
  default: {
    blue: (str: string) => str,
    bold: (str: string) => str,
    cyan: (str: string) => str,
    dim: (str: string) => str,
    gray: (str: string) => str,
    green: (str: string) => str,
    red: (str: string) => str,
    yellow: (str: string) => str,
  },
  blue: (str: string) => str,
  bold: (str: string) => str,
  cyan: (str: string) => str,
  dim: (str: string) => str,
  gray: (str: string) => str,
  green: (str: string) => str,
  red: (str: string) => str,
  yellow: (str: string) => str,
}));
