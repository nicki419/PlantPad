/** Match the single-file download endpoint for a workspace file's basename. */
export function isDownloadableSource(name: string): boolean {
  const lower = name.toLowerCase();
  return !lower.startsWith('.') && (lower.endsWith('.puml') || lower.endsWith('.plantuml'));
}
