export const WORD_IMPORT_LIMITS = {
  bytes: 8 * 1024 * 1024,
  entries: 512,
  xmlPart: 1000000,
  xmlTotal: 2500000,
  nodes: 20000,
  depth: 32,
  paragraphs: 5000,
  cells: 2000,
  columns: 30,
  output: 200000,
  timeout: 15000,
} as const;
