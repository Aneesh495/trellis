# Pivot marginal aggregation

A pivot cell represents the observations in one row-key and column-key intersection. Marginal aggregates must represent the union of those disjoint observations, not the arithmetic sum of rendered cell values.

For each value specification, the scan maintains the state (s, n, lo, hi), where s is the sum, n is the number of nonempty observations, and lo and hi are the observed extrema. Merge two disjoint nonempty states with (s1+s2, n1+n2, min(lo1,lo2), max(hi1,hi2)); an empty state is the identity. Finalize SUM as s, COUNT as n, AVERAGE as s/n, MIN as lo, and MAX as hi. Row and column margins merge cell states once; the grand margin merges row states once. In exact arithmetic these operations implement the partition invariant: each eligible observation belongs to exactly one cell, row margin, column margin and grand margin. Floating-point sums retain the existing cell traversal order; regrouping need not be bitwise equivalent to a raw sequential sum.

For example, two observations 2 and 4 in one cell and 20 in a second cell give rendered averages 3 and 20. Adding those gives 23; the marginal average is instead 26/3. The minimum is 2 and maximum is 20. Missing cells remain null for all aggregates. Empty marginal SUM and COUNT remain zero; empty marginal AVERAGE, MIN and MAX are null, not fabricated zero observations. Admission and numeric coercion are unchanged.

For R rows, U distinct row keys, V distinct column keys and K value specifications, the input pass is O(RK) excluding key construction. Rendering is O(UVK) and marginal merges add constant work per rendered aggregate, with O((V+1)K) persistent margin states plus O(K) for the current row. The existing occupied-cell storage remains O(CK) for C occupied intersections. This is an aggregate-correctness change, not a measured latency improvement.

The standard relational test suite in tests/relational.test.ts independently filters original rows for each margin and computes the five aggregates directly. Unequal group sizes, signed extrema, absent intersections, all-null groups and empty tables expose incorrect arithmetic over rendered cells.
