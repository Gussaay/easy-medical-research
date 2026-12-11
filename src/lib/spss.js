// Minimal browser-native SPSS .sav reader (format per GNU PSPP
// documentation): header, dictionary (variables, labels, value
// labels, long names, encoding), then compressed or raw case data.
// .zsav (zlib-compressed) is detected and reported, not guessed at.

const DATE_FORMATS = new Set([20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 38, 39]);
const SPSS_EPOCH = Date.UTC(1582, 9, 14); // 14 Oct 1582

export function parseSav(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const signature = String.fromCharCode(...bytes.slice(0, 4));
  if (signature === '$FL3') {
    throw new Error('This is a .zsav (compressed) file. In SPSS, save as .sav (File → Save As, uncheck compression) and import again.');
  }
  if (signature !== '$FL2') throw new Error('Not an SPSS .sav file.');

  // Layout code tells endianness: 2 = same order we probe, 3 = swapped.
  const layoutProbe = view.getInt32(64, true);
  const littleEndian = layoutProbe === 2 || layoutProbe === 3 ? layoutProbe === 2 : true;
  const i32 = (offset) => view.getInt32(offset, littleEndian);
  const f64 = (offset) => view.getFloat64(offset, littleEndian);

  const nominalCaseSize = i32(68);
  const compression = i32(72);
  const nCases = i32(80);
  const bias = f64(84);

  let encoding = 'windows-1252';
  const decode = (start, length) => {
    try { return new TextDecoder(encoding).decode(bytes.slice(start, start + length)); }
    catch { return new TextDecoder().decode(bytes.slice(start, start + length)); }
  };

  const variables = [];
  let pendingValueLabels = null;
  let offset = 176;

  while (offset < bytes.length) {
    const recType = i32(offset);
    if (recType === 999) { offset += 8; break; }
    if (recType === 2) {
      const type = i32(offset + 4);
      const hasLabel = i32(offset + 8);
      const nMissing = i32(offset + 12);
      const printFormat = i32(offset + 16);
      const name = decode(offset + 24, 8).trim();
      offset += 32;
      let label = '';
      if (hasLabel) {
        const labelLength = i32(offset);
        label = decode(offset + 4, labelLength).trim();
        offset += 4 + Math.ceil(labelLength / 4) * 4;
      }
      const missing = [];
      for (let i = 0; i < Math.abs(nMissing); i += 1) {
        missing.push(type === 0 ? f64(offset) : decode(offset, 8).trim());
        offset += 8;
      }
      if (type !== -1) {
        variables.push({
          name,
          label: label || name,
          type: type === 0 ? 'numeric' : 'string',
          width: type > 0 ? type : 8,
          slots: type === 0 ? 1 : Math.ceil(type / 8),
          formatType: (printFormat >> 16) & 0xff,
          missing,
          valueLabels: [],
        });
      }
    } else if (recType === 3) {
      const count = i32(offset + 4);
      offset += 8;
      pendingValueLabels = [];
      for (let i = 0; i < count; i += 1) {
        const rawValue = bytes.slice(offset, offset + 8);
        const labelLength = bytes[offset + 8];
        const label = decode(offset + 9, labelLength).trim();
        pendingValueLabels.push({ rawValue, label });
        offset += 8 + Math.ceil((1 + labelLength) / 8) * 8;
      }
    } else if (recType === 4) {
      const count = i32(offset + 4);
      offset += 8;
      const indexes = [];
      for (let i = 0; i < count; i += 1) { indexes.push(i32(offset)); offset += 4; }
      // Indexes count dictionary slots including string continuations.
      const slotToVariable = [];
      variables.forEach((v) => { for (let s = 0; s < v.slots; s += 1) slotToVariable.push(v); });
      for (const index of indexes) {
        const variable = slotToVariable[index - 1];
        if (!variable || !pendingValueLabels) continue;
        variable.valueLabels = pendingValueLabels.map(({ rawValue, label }) => ({
          value: variable.type === 'numeric'
            ? new DataView(rawValue.buffer, rawValue.byteOffset).getFloat64(0, littleEndian)
            : new TextDecoder(encoding).decode(rawValue).trim(),
          label,
        }));
      }
      pendingValueLabels = null;
    } else if (recType === 6) {
      const lines = i32(offset + 4);
      offset += 8 + lines * 80;
    } else if (recType === 7) {
      const subtype = i32(offset + 4);
      const size = i32(offset + 8);
      const count = i32(offset + 12);
      const dataStart = offset + 16;
      const dataLength = size * count;
      if (subtype === 13) {
        // Long variable names: short=long pairs separated by tabs.
        const text = decode(dataStart, dataLength);
        for (const pair of text.split('\t')) {
          const [short, long] = pair.split('=');
          const variable = variables.find((v) => v.name === short?.trim());
          if (variable && long) variable.name = long.trim();
        }
      } else if (subtype === 20) {
        encoding = decode(dataStart, dataLength).trim() || encoding;
      } else if (subtype === 14) {
        // Long string widths: name=width pairs.
        const text = decode(dataStart, dataLength);
        for (const pair of text.split('\t')) {
          const [name, width] = pair.split('=');
          const variable = variables.find((v) => v.name === name?.trim());
          if (variable && width) variable.width = Number(width) || variable.width;
        }
      }
      offset = dataStart + dataLength;
    } else {
      throw new Error(`Unsupported SPSS dictionary record (type ${recType}).`);
    }
  }

  // ---- Case data ----
  const totalSlots = nominalCaseSize || variables.reduce((acc, v) => acc + v.slots, 0);
  const rows = [];

  if (!compression) {
    for (let c = 0; c < nCases && offset < bytes.length; c += 1) {
      const slots = [];
      for (let s = 0; s < totalSlots; s += 1) {
        slots.push(bytes.slice(offset, offset + 8));
        offset += 8;
      }
      rows.push(slotsToRow(slots, variables, littleEndian, decode));
    }
  } else {
    let slots = [];
    let done = false;
    while (!done && offset < bytes.length) {
      const control = bytes.slice(offset, offset + 8);
      offset += 8;
      for (const code of control) {
        if (code === 0) continue;
        if (code === 252) { done = true; break; }
        if (code === 253) {
          slots.push(bytes.slice(offset, offset + 8));
          offset += 8;
        } else if (code === 254) {
          slots.push(new Uint8Array(8).fill(0x20));
        } else if (code === 255) {
          slots.push(null); // system missing
        } else {
          const buf = new ArrayBuffer(8);
          new DataView(buf).setFloat64(0, code - bias, littleEndian);
          slots.push(new Uint8Array(buf));
        }
        if (slots.length === totalSlots) {
          rows.push(slotsToRow(slots, variables, littleEndian, decode));
          slots = [];
          if (nCases > 0 && rows.length >= nCases) { done = true; break; }
        }
      }
    }
  }

  return {
    variables: variables.map(({ slots, formatType, ...v }) => ({ ...v, isDate: DATE_FORMATS.has(formatType) })),
    rows,
    nCases: rows.length,
  };

  function slotsToRow(slots, vars, le, dec) {
    const row = {};
    let slotIndex = 0;
    for (const variable of vars) {
      const mySlots = slots.slice(slotIndex, slotIndex + variable.slots);
      slotIndex += variable.slots;
      if (variable.type === 'numeric') {
        const slot = mySlots[0];
        if (!slot) { row[variable.name] = null; continue; }
        const value = new DataView(slot.buffer, slot.byteOffset).getFloat64(0, le);
        if (DATE_FORMATS.has(variable.formatType) && value > 0) {
          row[variable.name] = new Date(SPSS_EPOCH + value * 1000).toISOString().slice(0, 10);
        } else {
          // SPSS writes a system-missing value as the lowest double.
          row[variable.name] = Number.isNaN(value) || value <= -1.79e308 ? null : value;
        }
      } else {
        const text = mySlots
          .map((slot) => {
            if (!slot) return '';
            try { return new TextDecoder(encoding).decode(slot); }
            catch { return new TextDecoder().decode(slot); }
          })
          .join('')
          .slice(0, variable.width)
          .trim();
        row[variable.name] = text || null;
      }
    }
    return row;
  }
}
