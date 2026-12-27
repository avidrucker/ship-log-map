// src/adapters/cytoscape/events.js
// Wires Cytoscape pointer/selection/drag events to app callbacks.
// (Split verbatim out of cytoscapeAdapter.js; see that file for the adapter overview.)

import { printDebug } from "../../shared/debug.js";
import { setCyFlag } from "./flags.js";
import { isSearchInProgress, isCurrentSearchSelection, getCurrentSearchIds } from "./searchHighlighter.js";
import { refreshPositions as refreshOverlayPositions } from "./overlays.js";

export function wireEvents(cy, callbacks, mode = 'editing') {
  printDebug(`🔌 [cyAdapter] Wiring events (parent-only) mode=${mode}`);
  
  if (cy.__eventsWired) { 
    printDebug('⚠️ [cyAdapter] Events already wired on this instance, skipping duplicate wire');
    return () => {};
  }
  cy.__eventsWired = true;

  // Register through on() so cleanup removes exactly these handlers. Other modules
  // (mount.js 'destroy' → placeholder unsubscribe, the overlay manager, appear-on-add)
  // add their own listeners to the same instance; removing all listeners
  // (cy.removeListener('*')) dropped them and leaked every unmounted instance (#40).
  const registered = [];
  const on = (...args) => { registered.push(args); cy.on(...args); };
  
  const { onNodeSelectionChange, onEdgeSelectionChange, onNodeClick, onEdgeClick, onNodeDoubleClick, onEdgeDoubleClick, onBackgroundClick, onNodeMove } = callbacks;

  // Create wrapper functions that call .current:
  const handleNodeSelect = () => {
    const selectedNodes = cy.$('node:selected').map(n => n.id());
    if (onNodeSelectionChange?.current) {
      onNodeSelectionChange.current(selectedNodes);
    }
  };

  const handleEdgeSelect = () => {
    const selectedEdges = cy.$('edge:selected').map(e => e.id());
    if (onEdgeSelectionChange?.current) {
      onEdgeSelectionChange.current(selectedEdges);
    }
  };

  const handleNodeClick = (evt) => {
    const node = evt.target;
    if (onNodeClick?.current) {
      onNodeClick.current(node.id());
    }
  };

  const handleEdgeClick = (evt) => {
    const edge = evt.target;
    if (onEdgeClick?.current) {
      onEdgeClick.current(edge.id());
    }
  };

  const handleNodeDoubleClick = (evt) => {
    const node = evt.target;
    if (onNodeDoubleClick?.current) {
      onNodeDoubleClick.current(node.id());
    }
  };

  const handleEdgeDoubleClick = (evt) => {
    const edge = evt.target;
    if (onEdgeDoubleClick?.current) {
      onEdgeDoubleClick.current(edge.id());
    }
  };

  const handleBackgroundClick = () => {
    if (onBackgroundClick?.current) {
      onBackgroundClick.current();
    }
  };

  const handleNodeMove = (evt) => {
    const node = evt.target;
    const pos = node.position();
    if (onNodeMove?.current) {
      onNodeMove.current(node.id(), pos);
    }
  };

  // OPTIMIZED (cache child reference, batch class changes):
  const syncParentStateToChild = (parent) => {
    const parentId = parent.id();
    const entryChildId = `${parentId}__entry`;
    const child = cy.getElementById(entryChildId);
    if (child.empty()) return;
    
    // ✅ Get state once
    const isSelected = parent.selected();
    const isActive = parent.grabbed() || parent.active();
    
    // ✅ Batch class changes
    cy.startBatch();
    if (isSelected) child.addClass('parent-selected'); 
    else child.removeClass('parent-selected');
    if (isActive) child.addClass('parent-active'); 
    else child.removeClass('parent-active');
    cy.endBatch();
  };

  cy.nodes('.entry-parent').forEach(syncParentStateToChild);

    on('select unselect', 'node.entry-parent', (evt) => {
    const parent = evt.target; 
    syncParentStateToChild(parent);

    printDebug(`🎯 ${evt.type} event: ${parent.id()}, search in progress: ${isSearchInProgress()}, current search IDs: [${getCurrentSearchIds().join(', ')}]`);

    if (evt.type === 'unselect') {
      printDebug(`❌ UNSELECT EVENT: ${parent.id()}`);
      printDebug(`❌ Stack trace:`, new Error().stack);
      printDebug(`❌ Search in progress: ${isSearchInProgress()}`);
      printDebug(`❌ Current search IDs: [${getCurrentSearchIds().join(', ')}]`);
    }

    if (evt.type === 'select' && !isSearchInProgress()) {
      setTimeout(() => {
        const selectedNodes = cy.$('node.entry-parent:selected');
        const isSearchRelatedSelection = selectedNodes.some(n => isCurrentSearchSelection(n.id()));
        
        printDebug(`🧹 Selection check: search-related=${isSearchRelatedSelection}`);
        
        if (!isSearchRelatedSelection) {
          printDebug(`🧹 CLEARING search highlights - non-search selection detected`);
          cy.elements('.search-glow').removeClass('search-glow');
        } else {
          printDebug(`🧹 NOT clearing search highlights - maintaining search selection`);
        }
      }, 10);
    }

    // ✅ Use ref to call current callback
    handleNodeSelect();
  });

  on('select unselect', 'edge', (evt) => {
    if (evt.type === 'select' && !evt.target.hasClass('search-glow')) {
      cy.elements('.search-glow').removeClass('search-glow');
    }
    // ✅ Use ref to call current callback
    handleEdgeSelect();
  });

  // Drag state -> also flag dragging so updateOverlays() only repositions.
  // The flag means "a node is actually being moved", so it is set by the first 'drag'
  // (movement), not by 'grab' (mouse down): each click of a double-click is a grab/free
  // pair, and dbltap fires between them — with the flag set on grab, the resize
  // animation (startNodeResizeAnimation) always skipped itself.
  on('grab free', 'node.entry-parent', (evt) => {
    syncParentStateToChild(evt.target);
    if (evt.type === 'free') setCyFlag(cy, '_overlay_dragging', false);
  });
  // Runs per mousemove while dragging; setCyFlag only writes when the value changes and
  // never restyles (see cyFlags.js).
  on('drag', 'node.entry-parent', () => {
    setCyFlag(cy, '_overlay_dragging', true);
  });

  if (mode === 'playing') {
    on('select', (evt) => {
      if (isSearchInProgress()) {
        printDebug(`🎮 Playing mode: ignoring select event during search for ${evt.target.id()}`);
        return;
      }
      if (evt.target.isNode() || evt.target.isEdge()) {
        const selected = evt.target; 
        setTimeout(() => { 
          cy.elements().not(selected).unselect(); 
        }, 0);
      }
    });
  }

  on('tap', 'node.entry-parent', (evt) => {
    if (mode === 'playing') {
      const node = evt.target;
      const wasSelected = node.selected();
      
      // Call click handler BEFORE toggling selection so viewer can close first
      handleNodeClick(evt);
      
      setTimeout(() => {
        if (wasSelected) node.unselect();
        else {
          cy.elements().unselect();
          node.select();
        }
      }, 0);
      return;
    }
    handleNodeClick(evt);
  });

  on('tap', 'edge', (evt) => {
    if (mode === 'playing') {
      const e = evt.target; const was = e.selected();
      setTimeout(() => { if (was) e.unselect(); else handleEdgeClick(evt); }, 0); 
      return;
    }
    handleEdgeClick(evt);
  });
  
  on('tap', (evt) => { 
    if (evt.target === cy) { 
      cy.elements().unselect(); 
      cy.elements('.search-glow').removeClass('search-glow');
      handleBackgroundClick(); 
    } 
  });

  on('dbltap', 'node.entry-parent', (evt) => { if (mode !== 'editing') return; handleNodeDoubleClick(evt); });
  on('dbltap', 'edge', (evt) => { if (mode !== 'editing') return; handleEdgeDoubleClick(evt); });

  // Drag end updates position (only parents are draggable)
  on('dragfree', 'node.entry-parent', (evt) => {
    syncParentStateToChild(evt.target);
    handleNodeMove(evt);
    refreshOverlayPositions(cy);
  });

  const container = cy.container();

  function handleCameraUpdate(source) {
    printDebug(`Camera update triggered by: ${source}`);
  }

  function mouseupHandler() { handleCameraUpdate('mouseup'); }
  container.addEventListener('mouseup', mouseupHandler);

  let wheelTimer = null;
  function debouncedWheelHandler() {
    if (wheelTimer) clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      handleCameraUpdate('wheel');
      wheelTimer = null;
    }, 200);
  }
  container.addEventListener('wheel', debouncedWheelHandler, { passive: true });

  function touchEndHandler() { handleCameraUpdate('touchend'); }
  container.addEventListener('touchend', touchEndHandler);

  let touchMoveTimer = null;
  function debouncedTouchMoveHandler() {
    if (touchMoveTimer) clearTimeout(touchMoveTimer);
    touchMoveTimer = setTimeout(() => {
      handleCameraUpdate('touchmove');
      touchMoveTimer = null;
    }, 120);
  }
  container.addEventListener('touchmove', debouncedTouchMoveHandler, { passive: true });

  // Pointer cursor over nodes and edges. Written on the container's PARENT, not on the
  // container: Cytoscape watches its container's attributes and resizes + fully redraws on
  // every change (issue 63). The canvases inherit `cursor`. Only written when it changes.
  const cursorHost = container.parentElement;
  let cursorNow = null;
  const setCursor = (value) => {
    if (!cursorHost || cursorNow === value) return;
    cursorNow = value;
    cursorHost.style.cursor = value;
  };
  on('mouseover', 'node.entry-parent, edge', () => setCursor('pointer'));
  on('mouseout', 'node.entry-parent, edge', () => setCursor(''));

  return () => {
    setCursor('');
    printDebug('🧹 [cyAdapter] Removing event listeners');
    registered.forEach(args => cy.off(...args));
    registered.length = 0;
    container.removeEventListener('mouseup', mouseupHandler);
    container.removeEventListener('wheel', debouncedWheelHandler);
    container.removeEventListener('touchend', touchEndHandler);
    container.removeEventListener('touchmove', debouncedTouchMoveHandler);
    if (wheelTimer) clearTimeout(wheelTimer);
    if (touchMoveTimer) clearTimeout(touchMoveTimer);
    // ✅ Reset flag so events can be re-wired (e.g., on mode change)
    cy.__eventsWired = false;
  };
}
