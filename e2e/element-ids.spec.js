// e2e/element-ids.spec.js
// Node ids come from titles ("1st Floor" → "1st_Floor") or from imported JSON, which
// can hold any string. Code that finds Cytoscape elements must work for every id,
// not only ids that happen to be valid selector syntax.
import { test, expect } from '@playwright/test';
import { openApp, importMap, button } from './helpers/app.js';

const IDS = { plain: 'Alpha', digit: '1st_Floor', unicode: 'Ünïcode', quote: "it's", comma: 'a,b' };
const MAP = {
  mapName: 'element_ids', mode: 'editing', orientation: 0, compassVisible: true, cdnBaseUrl: '',
  nodes: Object.values(IDS).map((id, i) => ({ id, title: id, x: i * 250 - 500, y: 0, size: 'regular', color: 'gray' })),
  edges: [{ id: `${IDS.plain}__${IDS.digit}`, source: IDS.plain, target: IDS.digit, direction: 'forward' }],
  notes: {
    [IDS.plain]: ['#tagplain'], [IDS.digit]: ['#tagdigit'], [IDS.unicode]: ['#tagunicode'],
    [IDS.quote]: ['#tagquote'], [IDS.comma]: ['#tagcomma'],
  },
};

async function searchTag(page, tag) {
  await button(page, 'Search Hashtags').click();
  const box = page.getByLabel('Search hashtags and places');
  await box.fill(tag);
  await box.press('Enter');
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const cy = document.getElementById('cy')._cy;
    return {
      glowing: cy.$('.search-glow').map(e => e.id()).sort(),
      selected: cy.$(':selected').map(e => e.id()).sort(),
    };
  });
}

test.describe('elements are found by id, whatever characters the id holds', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await importMap(page, MAP);
  });

  test('control: search highlights only the matching node (plain id)', async ({ page }) => {
    expect(await searchTag(page, '#tagplain')).toEqual({ glowing: [IDS.plain], selected: [IDS.plain] });
  });

  test('control: search highlights only the matching node (id with a quote)', async ({ page }) => {
    expect(await searchTag(page, '#tagquote')).toEqual({ glowing: [IDS.quote], selected: [IDS.quote] });
  });

  test('search highlights only the matching node (id starting with a digit)', async ({ page }) => {
    expect(await searchTag(page, '#tagdigit')).toEqual({ glowing: [IDS.digit], selected: [IDS.digit] });
  });

  test('search highlights only the matching node (non-ASCII id)', async ({ page }) => {
    expect(await searchTag(page, '#tagunicode')).toEqual({ glowing: [IDS.unicode], selected: [IDS.unicode] });
  });

  test('resizing a node whose id contains a comma writes size data to that node only', async ({ page }) => {
    await page.evaluate((target) => {
      const cy = document.getElementById('cy')._cy;
      // Record every element whose size data changes, even if it is changed back later.
      window.__sizeWrites = [];
      const last = new Map(cy.elements().map(e => [e.id(), e.data('size')]));
      cy.on('data', (evt) => {
        const id = evt.target.id(); const size = evt.target.data('size');
        if (last.has(id) && last.get(id) !== size) window.__sizeWrites.push(id);
        last.set(id, size);
      });
      const n = cy.getElementById(target);
      cy.center(n);
      window.__target = target;
    }, IDS.comma);
    await page.waitForTimeout(300);
    const p = await page.evaluate((target) => {
      const cy = document.getElementById('cy')._cy; const bb = document.getElementById('cy').getBoundingClientRect();
      const rp = cy.getElementById(target).renderedPosition(); return { x: bb.left + rp.x, y: bb.top + rp.y };
    }, IDS.comma);
    await page.mouse.dblclick(p.x, p.y);
    await page.waitForTimeout(600);
    const writes = await page.evaluate(() => [...new Set(window.__sizeWrites)].sort());
    const others = writes.filter(id => id !== IDS.comma && !id.startsWith(`${IDS.comma}__`) && !id.startsWith('__resize_warmup__'));
    expect(writes).toContain(IDS.comma);
    expect(others).toEqual([]);
  });
});

test.describe('reading mode: clicking a node entry selects that node only', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await importMap(page, MAP);
  });

  async function readAndClick(page, noteText) {
    await page.getByTitle('View all notes in reading mode').click();
    await page.getByText(noteText, { exact: true }).click();
    await page.waitForTimeout(600); // modal closes, 50 ms delay, 400 ms fit
    return page.evaluate(() => document.getElementById('cy')._cy.$(':selected').map(e => e.id()).sort());
  }

  test('control: plain id', async ({ page }) => {
    expect(await readAndClick(page, '#tagplain')).toEqual([IDS.plain]);
  });

  test('id starting with a digit', async ({ page }) => {
    expect(await readAndClick(page, '#tagdigit')).toEqual([IDS.digit]);
  });
});
