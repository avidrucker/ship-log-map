// src/graph/cyFlags.js
//
// App-level flags stored on a Cytoscape instance.
//
// Why not `cy.scratch(key, value)`? Cytoscape's *core* scratch setter is declared with
// `updateStyle: true`, so every write calls cy.updateStyle() and re-runs style.apply()
// for EVERY element. Called from a 'drag' handler that meant a full-graph restyle per
// mousemove. Writing into the scratch object directly keeps `cy.scratch(key)` reads
// working without the restyle.

export function setCyFlag(cy, key, value) {
  const s = cy.scratch();
  if (s[key] !== value) s[key] = value;
}

export function deleteCyFlag(cy, key) {
  delete cy.scratch()[key];
}
