/* global Buffer */
// e2e/regression.spec.js
// Golden-flow regression suite: the app's main user journeys, end to end.
// Used as the safety net for the hexagonal refactor — every refactor PR must pass it
// unchanged. Each test drives real UI and checks the rendered graph AND the persisted map.
import { test, expect } from '@playwright/test';
import {
  FIXTURE, openApp, importMap, graph, stored, expectStored, clickEl, dblclickEl,
  clickEmptyCanvas, button, waitForGraph, BASE_URL, centerOn, screenPos,
} from './helpers/app.js';

async function openEditor(page, id) {
  await clickEl(page, id);
  await expect.poll(() => graph(page).then(g => g.selected)).toEqual([id]);
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByTitle('Click to edit title')).toBeVisible();
}

test.describe('editing mode', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await importMap(page);
  });

  test('import renders every node and edge and persists the map', async ({ page }) => {
    const g = await graph(page);
    expect(g.nodes).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(g.edges).toEqual(['Alpha__Beta', 'Beta__Gamma']);
    await expectStored(page, s => s.nodes.length === 3 && s.edges.length === 2 && s.notes.Alpha?.length === 1);
  });

  test('add node creates a new untitled node', async ({ page }) => {
    await button(page, 'Add New Node').click();
    await expect.poll(() => graph(page).then(g => g.nodes.length)).toBe(4);
    const added = (await graph(page)).nodes.find(id => !FIXTURE.nodes.some(n => n.id === id));
    expect(added).toMatch(/^untitled/);
    await expectStored(page, s => s.nodes.some(n => n.id === added));
  });

  test('select two nodes and connect them', async ({ page }) => {
    await clickEl(page, 'Alpha');
    await expect.poll(() => graph(page).then(g => g.selected)).toEqual(['Alpha']);
    await page.waitForTimeout(400); // two quick taps would be a double-tap
    await clickEl(page, 'Gamma');
    await expect.poll(() => graph(page).then(g => g.selected)).toEqual(['Alpha', 'Gamma']);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect.poll(() => graph(page).then(g => g.edges)).toContain('Alpha__Gamma');
    await expectStored(page, s => s.edges.some(e => e.source === 'Alpha' && e.target === 'Gamma'));
  });

  test('delete a node with the Delete key removes its edges and notes; undo restores them', async ({ page }) => {
    await clickEl(page, 'Alpha');
    await expect.poll(() => graph(page).then(g => g.selected)).toEqual(['Alpha']);
    await page.keyboard.press('Delete');
    await expect.poll(() => graph(page).then(g => g.nodes)).toEqual(['Beta', 'Gamma']);
    expect((await graph(page)).edges).toEqual(['Beta__Gamma']);
    await expectStored(page, s => !s.notes.Alpha && !s.notes.Alpha__Beta && s.notes.Beta?.length === 1);

    await button(page, 'Undo last action').click();
    await expect.poll(() => graph(page).then(g => g.nodes)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect((await graph(page)).edges).toEqual(['Alpha__Beta', 'Beta__Gamma']);
    await expectStored(page, s => s.notes.Alpha?.length === 1 && s.notes.Alpha__Beta?.length === 1);
  });

  test('delete an edge with the Del button', async ({ page }) => {
    await clickEl(page, 'Alpha__Beta');
    await expect.poll(() => graph(page).then(g => g.selected)).toEqual(['Alpha__Beta']);
    await page.locator('button[title="Delete 1 Edge"]').click();
    await expect.poll(() => graph(page).then(g => g.edges)).toEqual(['Beta__Gamma']);
    await expectStored(page, s => s.edges.length === 1 && !s.notes.Alpha__Beta);
  });

  test('rename a node in the editor migrates its id, edges and notes', async ({ page }) => {
    await openEditor(page, 'Alpha');
    await page.getByTitle('Click to edit title').click();
    const input = page.locator('input[type="text"]:focus');
    await input.fill('Delta');
    await input.press('Enter');
    await expect.poll(() => graph(page).then(g => g.nodes)).toEqual(['Beta', 'Delta', 'Gamma']);
    expect((await graph(page)).edges).toEqual(['Beta__Gamma', 'Delta__Beta']);
    await expectStored(page, s => s.notes.Delta?.[0] === 'First note about #yoga' && s.notes.Delta__Beta?.[0] === 'Edge note' && !s.notes.Alpha);
  });

  test('add a note to a node in the editor', async ({ page }) => {
    await openEditor(page, 'Gamma');
    await page.getByRole('button', { name: '+ Add New Note' }).click();
    await page.getByPlaceholder('Enter your new note...').fill('Gamma note #new');
    await page.getByRole('button', { name: 'Add Note (Ctrl+Enter)' }).click();
    await expectStored(page, s => s.notes.Gamma?.[0] === 'Gamma note #new');
    await page.getByRole('button', { name: 'Close' }).first().click();
  });

  test('change a node color', async ({ page }) => {
    await clickEl(page, 'Alpha');
    await expect.poll(() => graph(page).then(g => g.selected)).toEqual(['Alpha']);
    await page.locator('select[title="Change Node Color"]').selectOption('purple');
    await expectStored(page, s => s.nodes.find(x => x.id === 'Alpha').color === 'purple');
  });

  test('dragging a node moves it and the new position is saved', async ({ page }) => {
    await centerOn(page, 'Beta');
    const start = await screenPos(page, 'Beta');
    const before = (await stored(page)).nodes.find(n => n.id === 'Beta');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(start.x + i * 8, start.y + i * 5);
    await page.mouse.up();
    await expectStored(page, s => {
      const b = s.nodes.find(n => n.id === 'Beta');
      return b.x > before.x && b.y > before.y;
    }, 'Beta should be saved at its new position');
    const after = (await graph(page)).pos.Beta;
    expect(after.x).toBeGreaterThan(before.x);
  });

  test('double-click cycles node size regular → double → half → regular', async ({ page }) => {
    const size = () => stored(page).then(st => st.nodes.find(n => n.id === 'Alpha').size);
    for (const expected of ['double', 'half', 'regular']) {
      await dblclickEl(page, 'Alpha');
      await expect.poll(size).toBe(expected);
      await page.waitForTimeout(600); // resize animation
    }
  });

  test('resizing detaches the entry for the transition and re-attaches it afterwards', async ({ page }) => {
    // KNOWN BUG (on main since the drag guard was added): the second click of a double-click
    // fires 'grab' -> ... -> 'dbltap' -> 'free', so dbltap runs while the _overlay_dragging
    // flag is still true and startNodeResizeAnimation returns early. Sizes still change, but
    // the 60fps detach/re-attach never happens. Remove test.fail() when that is fixed.
    test.fail();
    // The 60fps resize trick: overlays.startNodeResizeAnimation moves Alpha__entry out of
    // its compound parent while the CSS transition runs; endNodeResizeAnimation puts it back.
    // If the overlays module fails to load, sizes still change but this never happens.
    const entryState = () => page.evaluate(() => {
      const e = document.getElementById('cy')._cy.getElementById('Alpha__entry');
      return { parent: e.parent().id() || null, animating: e.hasClass('resize-animating') };
    });
    await page.waitForTimeout(500); // the overlays module loads asynchronously after mount
    expect(await entryState()).toEqual({ parent: 'Alpha', animating: false });
    await dblclickEl(page, 'Alpha');
    await expect.poll(entryState, { intervals: [10, 20, 20, 50] }).toEqual({ parent: null, animating: true });
    await expect.poll(entryState, { timeout: 3000 }).toEqual({ parent: 'Alpha', animating: false });
  });

  test('double-click on an edge cycles forward → backward → bidirectional → forward', async ({ page }) => {
    const dir = () => stored(page).then(st => st.edges.find(e => e.id === 'Alpha__Beta').direction);
    for (const expected of ['backward', 'bidirectional', 'forward']) {
      await dblclickEl(page, 'Alpha__Beta');
      await expect.poll(dir).toBe(expected);
      await page.waitForTimeout(400);
    }
  });

  test('rotate map 90° clockwise rotates positions and persists orientation', async ({ page }) => {
    const before = (await graph(page)).pos;
    await page.locator('button[title^="Rotate entire map 90° clockwise"]').click();
    await expect.poll(() => graph(page).then(g => Math.round(g.pos.Alpha.y))).not.toBe(Math.round(before.Alpha.y));
    const after = (await graph(page)).pos;
    // Clockwise in screen coordinates: (x, y) → (-y, x) around the centroid; Alpha (left) moves up/down, Beta stays.
    expect(Math.round(after.Beta.x)).toBe(Math.round(before.Beta.x));
    await expect(page.locator('button[title^="Rotate entire map 90° clockwise"]')).toHaveAttribute('title', /orientation: 90°/);
  });

  test('export downloads the current map, and re-importing it reproduces the same map', async ({ page }) => {
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Export Map JSON').click()]);
    const exported = JSON.parse(await (await download.createReadStream()).toArray().then(b => Buffer.concat(b).toString()));
    expect(exported.nodes.map(n => n.id).sort()).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(exported.edges.map(e => e.id).sort()).toEqual(['Alpha__Beta', 'Beta__Gamma']);
    expect(exported.notes).toEqual(FIXTURE.notes);

    await button(page, 'Create New Empty Map').click();
    await expect.poll(() => graph(page).then(g => g.nodes.includes('Alpha'))).toBe(false);
    await importMap(page, exported);
    const s = await stored(page);
    expect(s.notes).toEqual(FIXTURE.notes);
    expect(s.nodes.map(({ id, title, x, y, size, color }) => ({ id, title, x, y, size, color })))
      .toEqual(exported.nodes.map(({ id, title, x, y, size, color }) => ({ id, title, x, y, size, color })));
  });

  test('new empty map clears the graph', async ({ page }) => {
    await button(page, 'Create New Empty Map').click();
    await expect.poll(() => graph(page).then(g => g.nodes.some(id => FIXTURE.nodes.some(n => n.id === id)))).toBe(false);
    await expectStored(page, s => !s.nodes.some(n => n.id === 'Alpha'));
  });

  test('the map survives a page reload', async ({ page }) => {
    await expectStored(page, s => s.nodes.length === 3);
    await page.reload();
    await waitForGraph(page, 3);
    const g = await graph(page);
    expect(g.nodes).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(g.edges).toEqual(['Alpha__Beta', 'Beta__Gamma']);
  });

  test('note-count overlay toggles on and off', async ({ page }) => {
    const badgeCount = () => page.evaluate(() => document.getElementById('cy')._cy.nodes('.note-count').filter(n => n.visible()).length);
    const toggle = page.locator('button[title="Show Note Count Overlay"], button[title="Hide Note Count Overlay"]');
    const initial = await badgeCount();
    await toggle.click();
    await expect.poll(badgeCount).not.toBe(initial);
    await toggle.click();
    await expect.poll(badgeCount).toBe(initial);
  });

  test('modals open and close: share, background, help, debug', async ({ page }) => {
    for (const title of ['Share map with others', 'Background Image Settings', 'Show help and app info', 'Open Debug Modal']) {
      await button(page, title).click();
      await expect(page.getByRole('button', { name: /^(Close|✕|×)$/ }).first()).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /^(Close|✕|×)$/ }).first().click({ timeout: 1000 }).catch(() => {});
    }
    // App still interactive after all modals
    await clickEl(page, 'Beta');
    await expect.poll(() => graph(page).then(g => g.selected)).toEqual(['Beta']);
  });
});

test.describe('playing mode', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await importMap(page);
    await button(page, 'Switch to Playing Mode').click();
    await expect(page.locator('button[title="Add New Node"]')).toHaveCount(0);
  });

  test('editing controls are hidden and Delete does nothing', async ({ page }) => {
    await clickEl(page, 'Alpha');
    await page.keyboard.press('Delete');
    await page.waitForTimeout(300);
    expect((await graph(page)).nodes).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  test('clicking a node with notes opens the viewer and marks it visited', async ({ page }) => {
    const unseen = () => page.evaluate(() => document.getElementById('cy')._cy.nodes('.unseen').map(n => n.data('parentNodeId') || n.id()));
    const before = await unseen();
    await clickEl(page, 'Alpha');
    await expect(page.getByText('First note about #yoga')).toBeVisible();
    await expect.poll(async () => (await unseen()).length).toBeLessThan(before.length);
  });

  test('switching back to editing restores editing controls', async ({ page }) => {
    await button(page, 'Switch to Editing Mode').click();
    await expect(button(page, 'Add New Node')).toBeVisible();
  });
});

test.describe('search', () => {
  test('hashtag search finds the node carrying the tag', async ({ page }) => {
    await openApp(page);
    await importMap(page);
    await button(page, 'Search Hashtags').click();
    const box = page.getByLabel('Search hashtags and places');
    await box.fill('#yoga');
    await box.press('Enter');
    await expect.poll(() => page.evaluate(() => document.getElementById('cy')._cy.$('.search-glow, .search-match, .search-hit').map(n => n.id()).join(',')))
      .toMatch(/Alpha/);
  });
});

test.describe('loading a map from a URL (?map=)', () => {
  const MAP_URL = 'https://maps.example.test/fixture/regression_fixture.json';

  async function routeFixture(page) {
    await page.route(MAP_URL, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FIXTURE) }));
  }

  test('read-only link loads the map in playing mode', async ({ page }) => {
    await routeFixture(page);
    await openApp(page, `?map=${encodeURIComponent(MAP_URL)}`);
    await waitForGraph(page, 3);
    expect((await graph(page)).nodes).toEqual(['Alpha', 'Beta', 'Gamma']);
    await expect(page.locator('button[title="Add New Node"]')).toHaveCount(0);
  });

  test('canedit=true link loads the map editable', async ({ page }) => {
    await routeFixture(page);
    await openApp(page, `?map=${encodeURIComponent(MAP_URL)}&canedit=true`);
    await waitForGraph(page, 3);
    await expect(button(page, 'Add New Node')).toBeVisible();
  });

  test('a failing map URL shows an error and keeps the app usable', async ({ page }) => {
    await page.route(MAP_URL, r => r.fulfill({ status: 404, body: 'nope' }));
    await openApp(page, `?map=${encodeURIComponent(MAP_URL)}`);
    await expect(page.getByText(/404/)).toBeVisible({ timeout: 10000 });
  });
});

test.describe('startup with damaged saved state', () => {
  // A saved camera that is not a JSON object used to throw while App built its initial
  // state, leaving the error screen up and no map. Each case must start normally.
  for (const [label, value] of [
    ['control: a valid saved camera', JSON.stringify({ zoom: 1.5, position: { x: 10, y: 20 } })],
    ['invalid JSON in the saved camera', '{not json'],
    ['the JSON value null as the saved camera', 'null'],
  ]) {
    test(`app starts with ${label}`, async ({ page }) => {
      await page.addInitScript((v) => localStorage.setItem('shipLogCamera', v), value);
      await page.goto(BASE_URL);
      await waitForGraph(page);
      await expect(page.getByText('Something went wrong')).toHaveCount(0);
    });
  }
});

test('no uncaught page errors during a full editing session', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await openApp(page);
  await importMap(page);
  await button(page, 'Add New Node').click();
  await clickEl(page, 'Alpha');
  await clickEl(page, 'Beta');
  await clickEmptyCanvas(page);
  await page.locator('button[title^="Rotate entire map 90° clockwise"]').click();
  await button(page, 'Switch to Playing Mode').click();
  await clickEl(page, 'Beta');
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

test('BASE_URL sanity', () => expect(BASE_URL).toContain('/ship-log-map/'));
