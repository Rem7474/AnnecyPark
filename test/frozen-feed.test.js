const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { getConfig } = require('../src/server/config');
const { HolidayService } = require('../src/server/holidays');
const { createDbStore } = require('../src/server/db');
const { createCollector, computeSnapshotFreshness } = require('../src/server/collector');

describe('Frozen upstream feed', () => {
  it('stops persisting after 2 h of identical counts, survives a restart and recovers', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'annecy-frozen-'));
    const sqlitePath = path.join(dir, 'frozen.db');
    const config = getConfig({ sqlitePath, port: 0 });
    const dbStore = createDbStore({ sqlitePath, config, holidayService: new HolidayService({ autoFetch: false }) });
    t.after(() => {
      dbStore.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-05T08:00:00Z') });

    let availablePlaces = 128;
    const fetcher = async () => ({ ok: true, text: async () => JSON.stringify({ availablePlaces }) });
    let collector = createCollector({ config, dbStore, fetcher });
    const collect = () => collector.getLiveSnapshot({ force: true });
    const countRows = () => dbStore.db.prepare('SELECT COUNT(*) AS n FROM parking_samples').get().n;

    await collect();
    t.mock.timers.tick(119 * 60 * 1000);
    assert.equal((await collect()).stale, false);
    const rowsBeforeFreeze = countRows();

    t.mock.timers.tick(60 * 1000);
    const frozen = await collect();
    assert.equal(frozen.stale, true);
    assert.equal(frozen.timestamp, '2026-12-05T08:00:00.000Z');
    assert.equal(frozen.parkings.bonlieu.frozen, true);
    assert.equal(countRows(), rowsBeforeFreeze);
    const freshness = computeSnapshotFreshness(frozen, new Date());
    assert.equal(freshness.isOutageProlonged, true);
    assert.ok(freshness.bannerText.includes('figé'));

    collector = createCollector({ config, dbStore, fetcher });
    t.mock.timers.tick(60 * 1000);
    assert.equal((await collect()).stale, true);
    assert.equal(countRows(), rowsBeforeFreeze);

    availablePlaces = 127;
    t.mock.timers.tick(60 * 1000);
    const recovered = await collect();
    assert.equal(recovered.stale, false);
    assert.equal(recovered.parkings.bonlieu.frozen, undefined);
    assert.equal(countRows(), rowsBeforeFreeze + 5);
  });
});
