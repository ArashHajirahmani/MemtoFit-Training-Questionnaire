const assert = require('node:assert/strict');
const fit = require('./goal-fit.js');

const table = {
  'Build muscle': { Bulk: true, Cut: false, Maintain: true },
  'Strength': { Bulk: true, Cut: true, Maintain: true },
  'Fat loss': { Bulk: false, Cut: true, Maintain: false },
  'Build muscle and lose fat': { Bulk: false, Cut: false, Maintain: true },
  'General fitness': { Bulk: true, Cut: true, Maintain: true }
};
assert.deepEqual(fit.GOALS, Object.keys(table));
for (const goal of fit.GOALS) {
  for (const phase of fit.PHASES) {
    assert.equal(fit.fits(goal, phase), table[goal][phase], goal + ' × ' + phase);
    assert.equal(!!fit.offText(goal, goal, phase), !table[goal][phase]);
  }
  assert.equal(fit.fits(goal, 'Let my trainer decide'), true);
}
for (const phase of fit.PHASES) assert.equal(fit.fits('Let my trainer decide', phase), true);
assert.equal(fit.offText('Fat loss', 'Fat loss', 'Bulk'), 'Doesn’t fit Fat loss: fat loss needs eating a little less than you burn.');
console.log('Goal and nutrition fit checks passed');
