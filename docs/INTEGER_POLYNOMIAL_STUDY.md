# Exact integer formula study

The parser exports `normalizeIntegerPolynomial(formula)` for a deliberately small mathematical subset of Trellis formulas. Formal X and Y are indeterminates, not workbook references. Integer literals are recovered from their raw decimal spelling instead of the floating-point parser value. Addition, subtraction, multiplication and powers with literal exponents 0 through 16 produce a canonical array of nonzero integer coefficients (serialized as decimal strings). The zero polynomial is an empty array; exponent zero is the formal unit.

Example: `=(X+Y)^2-X^2-Y^2` yields one term with X and Y exponents 1 and coefficient "2".

Intermediate total degree is bounded by 16, coefficients by 256 bits, input by 512 characters, and charged term products plus AST visits by 100,000. Rejection is conservative; a rejected expression could simplify to a supported polynomial. Unsupported functions, fractional literals, division, cell references and runtime coercion are not interpreted. This is not a claim about equivalence under floating-point spreadsheet evaluation, nor is it an automatic formula rewrite.

The ordinary TypeScript harness compares 3,125 evaluations with direct integer arithmetic, tests exact cancellation beyond binary64 integer precision, and rejects invalid/control inputs.

## Exact equality and inequality witnesses

`compareIntegerPolynomials(left, right)` returns canonical terms for an equality, or both canonical term arrays and an integer witness (coordinates, exact left value, exact right value) for a difference. Equality is determined by the unique coefficient representation. To find a witness, it checks the fixed Cartesian grid of 0 through 16 in each variable. A nonzero polynomial of degree at most 16 cannot vanish at all grid points: first apply the univariate root bound to X for each Y, then apply it to the resulting coefficient polynomials in Y. This gives a deterministic 289-point upper bound independent of coefficient magnitude.

A control constructed as the product of (Y-i) for i from 0 to 15 forces testing the last Y coordinate; the analogous X case forces the last X coordinate. Both yield the exact witness 16!, not a guessed numeric difference. Unsupported input throws rather than returning an unsound negative or affirmative comparison.

## Offline CLI

From a checkout with the normal pinned development dependencies installed:

```sh
node --import tsx packages/cli/src/bin.ts polynomial normalize '=(X+Y)^2'
node --import tsx packages/cli/src/bin.ts polynomial compare '=X^2-Y^2' '=(X-Y)*(X+Y)'
node --import tsx packages/cli/src/bin.ts polynomial compare '=9007199254740993*X' '=9007199254740992*X'
```

Every successful analysis writes one JSON result and exits zero, including a proven difference; invalid/unsupported input writes a diagnostic to stderr, no partial JSON, and exits one. This is an opt-in mathematical command, not a change to spreadsheet calculation, workbook audit, or the browser.

The hosted verification runs the ordinary test harness and separately archives the exact checkout twice, verifies byte equality, extracts into a fresh directory, installs the same locked dependencies from the populated npm cache in offline mode, and reruns both native symbolic and CLI controls there. The archive digest is per commit (Git tar metadata includes the commit identity and date), not a claim of identical digests across different commit objects. Run `bash scripts/verify-integer-polynomial-source.sh` after a successful ordinary locked install to repeat this on GNU/Linux.
