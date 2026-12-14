const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { HolidayService, computeTensionLevel, normalizeEducationRecords } = require('../src/server/holidays');

describe('Niveau de tension touristique (zones A/B/C)', () => {
  it('maps zone combinations to levels 0-3', () => {
    assert.equal(computeTensionLevel([]), 0);
    assert.equal(computeTensionLevel(['B']), 1);
    assert.equal(computeTensionLevel(['C']), 1);
    assert.equal(computeTensionLevel(['A']), 2);
    assert.equal(computeTensionLevel(['B', 'C']), 3);
    assert.equal(computeTensionLevel(['A', 'B']), 3);
  });

  it('accounts for zones B and C outside Zone A holidays (winter 2026)', () => {
    const service = new HolidayService({ autoFetch: false });
    const onlyA = service.getHolidayInfo('2026-02-09');
    assert.deepEqual(onlyA.zones, ['A']);
    assert.equal(onlyA.tensionLevel, 2);

    const aAndB = service.getHolidayInfo('2026-02-16');
    assert.equal(aAndB.tensionLevel, 3);

    const onlyC = service.getHolidayInfo('2026-03-05');
    assert.deepEqual(onlyC.zones, ['C']);
    assert.equal(onlyC.tensionLevel, 1);
    assert.equal(onlyC.isZoneAHoliday, false);
    assert.equal(onlyC.isHoliday, true);
    assert.ok(onlyC.contextLabel.includes('Zone C'));

    assert.equal(service.getHolidayInfo('2026-03-10').tensionLevel, 0);
    assert.equal(service.getHolidayInfo('2026-07-20').tensionLevel, 3);
  });

  it('parses the zone of API records and defaults to Zone A when absent', () => {
    const base = { annee_scolaire: '2026-2027', description: 'Vacances de Noël', population: '-', start_date: '2026-12-18T23:00:00+00:00', end_date: '2027-01-03T23:00:00+00:00' };
    const out = normalizeEducationRecords([{ ...base, zones: 'Zone B' }, { ...base, zones: 'Zone C' }, { ...base }]);
    assert.deepEqual(out.map((p) => p.zone).sort(), ['A', 'B', 'C']);
  });

  it('keeps B/C fallback periods when an older cache only holds Zone A', () => {
    const service = new HolidayService({ autoFetch: false });
    service.periods = service.withZoneCoverage([{ zone: 'A', label: 'x', startDayKey: '2026-02-07', endDayKey: '2026-02-23', inclusiveEnd: false }]);
    assert.equal(service.getHolidayInfo('2026-03-05').tensionLevel, 1);
  });
});
