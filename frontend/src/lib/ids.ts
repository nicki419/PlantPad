/** Short, collision-resistant id for client-side draft rows (style classes and declarations). */
export function makeId(): string {
  return Math.random().toString(36).slice(2, 10);
}
