// src/adapters/cytoscape/byId.js
// Find Cytoscape elements by id without building a selector string.
//
// Why: ids come from titles ("1st Floor" → "1st_Floor") or from imported JSON and can
// hold any character. `cy.$('#' + id)` finds nothing for ids with quotes, spaces,
// colons or brackets, and matches EVERY element for ids with a comma or non-ASCII
// letters. `CSS.escape` doesn't help: Cytoscape doesn't read its hex escapes, so ids
// starting with a digit (and non-ASCII ids) match every element. getElementById
// takes the id as a plain string.

/** The element with this id, or an empty collection. */
export function elementById(cy, id) {
  return cy.getElementById(String(id));
}

/** A collection of the elements with these ids; unknown ids are skipped. */
export function elementsByIds(cy, ids) {
  let out = cy.collection();
  for (const id of ids) {
    const el = cy.getElementById(String(id));
    if (el.nonempty()) out = out.union(el);
  }
  return out;
}
