// The data file read the way the app reads it (projectdata.js readDataFile, .sav branch).
import { parseSav } from '../../src/lib/spss.js';
import { inferField, normalizeDataset, slugify } from '../../src/lib/datacollection.js';

export function loadSav(buf) {
  const { variables, rows } = parseSav(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const fields = variables.map((v) => {
    const field = inferField(v.name, rows.map((r) => r[v.name]), v.valueLabels);
    return { ...field, name: slugify(v.name), label: v.label || v.name, type: v.isDate ? 'date' : field.type };
  });
  const records = rows.map((row, k) => ({
    id: `r${k}`,
    createdAt: 0,
    values: Object.fromEntries(variables.map((v, i) => {
      const raw = row[v.name];
      const labelled = v.valueLabels.find((l) => l.value === raw);
      return [fields[i].name, labelled ? labelled.label : raw];
    })),
  }));
  return normalizeDataset({ id: 'eval', name: 'eval', fields, records, createdAt: 0 });
}
