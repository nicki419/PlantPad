import { emittableClassNames, type ClassCarrier } from './styleClassModel';

/**
 * Class-reference tokens for one element: ` <<pp-a>> <<pp-b>>` in list order,
 * or '' when the element has no (valid) classes. Emitted after the kind/alias
 * and semantic stereotype and before the inline colour, so the documented
 * precedence holds: inline colour > first class on the element > generated
 * widget style rule (CSS) > legacy skinparam.
 */
export function classRefs(el: ClassCarrier): string {
  return emittableClassNames(el).map((name) => ` <<pp-${name}>>`).join('');
}
