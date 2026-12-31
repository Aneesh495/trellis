import { PrimitiveValue } from "@trellis/core";

/** Unambiguous encoding of the existing string-normalized tuple semantics.
 * Each component is preceded by its UTF-16 length and a colon. Neither
 * delimiters, embedded colons, empty strings nor surrogate code units can
 * make different component sequences share an encoded key.
 */
export function tupleKey(values: readonly PrimitiveValue[]): string {
  let key = "";
  for (const value of values) {
    const part = String(value ?? "");
    key += part.length + ":" + part;
  }
  return key;
}
