// The tests of a data file and what they no longer support of the paper's results: the heaviest work on the
// data, so it runs in the worker (checkrun.js). Pure.
import { runAll } from './analysisplus.js';
import { suggestPlan } from './quality.js';
import { pValueFlags, significanceCorrections } from './resultscheck.js';

/** all, plan: what an earlier call gave, when neither the data nor the outcome has changed. Returns { all, plan, value }. */
export function correctionsOf({ dataset, main, roles, resultsText = '', all = null, plan = null }) {
  const steps = plan || suggestPlan(dataset.fields, dataset.records, main, roles);
  let rows = all;
  let value = [];
  try {
    if (main) {
      rows = rows || runAll(dataset, main, roles);
      value = significanceCorrections(rows.rows, pValueFlags(resultsText, dataset.fields, dataset.records, steps, roles), dataset, main);
    }
  } catch { value = []; } // a file that cannot be analysed corrects nothing
  return { all: rows, plan: steps, value };
}
