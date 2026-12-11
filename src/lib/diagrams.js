// Templates for figures drawn on the app's own canvas: graphical abstracts and
// study diagrams (CONSORT, STROBE flow, conceptual framework, DAG, timeline).
// A template is plain data: { w, h, items }. Every box stays editable afterwards.
// Item types: box {x,y,w,h,text,fill,stroke,color,size,bold,round}, text {x,y,w,text,size,color,bold,align},
// icon {x,y,size,icon,color}, arrow {x1,y1,x2,y2,color,width}.

let counter = 0;
const id = () => `i${Date.now().toString(36)}${(counter += 1).toString(36)}`;

const INK = '#1f2a2e';
const LINE = '#5b6b70';
const SOFT = '#eef3f2';
const BRAND = '#0f6e6a';
const WARM = '#fbf1e4';
const WARM_LINE = '#b8752a';

const box = (x, y, w, h, text, extra = {}) => ({ id: id(), type: 'box', x, y, w, h, text, fill: '#ffffff', stroke: LINE, color: INK, size: 18, bold: false, round: 10, ...extra });
const text = (x, y, w, value, extra = {}) => ({ id: id(), type: 'text', x, y, w, text: value, size: 22, color: INK, bold: false, align: 'middle', ...extra });
const arrow = (x1, y1, x2, y2, extra = {}) => ({ id: id(), type: 'arrow', x1, y1, x2, y2, color: LINE, width: 3, ...extra });
const icon = (x, y, size, name, color = BRAND) => ({ id: id(), type: 'icon', x, y, size, icon: name, color });

const n = (value) => (value === '' || value == null || Number.isNaN(Number(value)) ? '…' : String(value));
const diff = (a, b) => (a === '' || b === '' || a == null || b == null || Number.isNaN(a - b) ? '' : Number(a) - Number(b));

// ---- Graphical abstracts ----

export const ABSTRACT_TEMPLATES = [
  { id: 'three', en: 'Three panels: question, method, result', ar: 'ثلاث لوحات: السؤال والطريقة والنتيجة' },
  { id: 'one', en: 'One wide panel with the key result', ar: 'لوحة عريضة واحدة بالنتيجة الأساسية' },
];

export function abstractTemplate(kind, { title = '', question = '', method = '', result = '' } = {}) {
  if (kind === 'one') {
    return {
      w: 1200, h: 500,
      items: [
        box(20, 20, 1160, 460, '', { fill: SOFT, stroke: SOFT, round: 24 }),
        text(600, 70, 1100, title || 'Your study title', { size: 34, bold: true }),
        icon(80, 150, 200, 'people/child-care'),
        box(330, 140, 470, 260, question || 'Who was studied, and what was compared', { size: 22, stroke: BRAND }),
        arrow(815, 270, 870, 270, { color: BRAND, width: 5 }),
        box(885, 140, 270, 260, result || 'Key result\n(for example OR 2.1, 95% CI 1.3 to 3.4)', { fill: BRAND, stroke: BRAND, color: '#ffffff', size: 24, bold: true }),
        text(600, 455, 1100, method || 'Design, setting and number of participants', { size: 18, color: LINE }),
      ],
    };
  }
  const panel = (x, heading, body, iconName, tone) => [
    box(x, 90, 360, 390, '', { fill: tone === 'warm' ? WARM : SOFT, stroke: tone === 'warm' ? WARM_LINE : BRAND, round: 22 }),
    text(x + 180, 128, 330, heading, { size: 24, bold: true, color: tone === 'warm' ? WARM_LINE : BRAND }),
    icon(x + 110, 150, 140, iconName, tone === 'warm' ? WARM_LINE : BRAND),
    box(x + 20, 310, 320, 150, body, { size: 19, stroke: 'none' }),
  ];
  return {
    w: 1200, h: 500,
    items: [
      text(600, 50, 1160, title || 'Your study title', { size: 32, bold: true }),
      ...panel(20, 'Question', question || 'What did you want to know?', 'symbols/question-circle'),
      ...panel(420, 'What we did', method || 'Design, setting, participants', 'objects/health-worker_form'),
      ...panel(820, 'What we found', result || 'The key result, with its 95% CI', 'graphs/chart-bar', 'warm'),
      arrow(385, 285, 415, 285, { color: BRAND, width: 5 }),
      arrow(785, 285, 815, 285, { color: BRAND, width: 5 }),
    ],
  };
}

// ---- Study diagrams ----

export const DIAGRAM_TEMPLATES = [
  { id: 'consort', en: 'CONSORT flow (trials)', ar: 'مخطط CONSORT (التجارب)' },
  { id: 'strobe', en: 'STROBE flow (observational)', ar: 'مخطط STROBE (الدراسات الرصدية)' },
  { id: 'framework', en: 'Conceptual framework', ar: 'الإطار المفاهيمي' },
  { id: 'dag', en: 'Causal diagram (DAG)', ar: 'المخطط السببي (DAG)' },
  { id: 'timeline', en: 'Study timeline', ar: 'الجدول الزمني للدراسة' },
];

// The numbers each diagram asks for: [key, English label, type, Arabic label]. Missing numbers print as "…".
export const DIAGRAM_FIELDS = {
  consort: [
    ['assessed', 'Assessed for eligibility', 'number', 'قُيّموا للأهلية'], ['excluded', 'Excluded', 'number', 'المستبعدون'], ['randomised', 'Randomised', 'number', 'وُزّعوا عشوائيًا'],
    ['armA', 'Arm A name', 'text', 'اسم المجموعة أ'], ['allocA', 'Allocated to A', 'number', 'خُصصوا للمجموعة أ'], ['lostA', 'Lost to follow-up, A', 'number', 'فُقدوا في المتابعة، أ'], ['analysedA', 'Analysed, A', 'number', 'حُللوا، أ'],
    ['armB', 'Arm B name', 'text', 'اسم المجموعة ب'], ['allocB', 'Allocated to B', 'number', 'خُصصوا للمجموعة ب'], ['lostB', 'Lost to follow-up, B', 'number', 'فُقدوا في المتابعة، ب'], ['analysedB', 'Analysed, B', 'number', 'حُللوا، ب'],
  ],
  strobe: [
    ['potential', 'Potentially eligible', 'number', 'مؤهلون محتملون'], ['examined', 'Examined for eligibility', 'number', 'فُحصوا للأهلية'], ['eligible', 'Confirmed eligible', 'number', 'تأكدت أهليتهم'],
    ['included', 'Included in the study', 'number', 'أُدرجوا في الدراسة'], ['followed', 'Completed follow-up', 'number', 'أكملوا المتابعة'], ['analysed', 'Analysed', 'number', 'حُللوا'],
  ],
  framework: [
    ['exposure', 'Main exposure', 'text', 'التعرض الرئيسي'], ['outcome', 'Outcome', 'text', 'النتيجة'], ['mediators', 'Mediators', 'text', 'العوامل الوسيطة'], ['confounders', 'Confounders', 'text', 'العوامل المربكة'],
  ],
  dag: [
    ['exposure', 'Exposure', 'text', 'التعرض'], ['outcome', 'Outcome', 'text', 'النتيجة'], ['confounder', 'Confounder', 'text', 'عامل مربك'], ['mediator', 'Mediator', 'text', 'عامل وسيط'],
  ],
  timeline: [
    ['m1', 'First milestone', 'text', 'المرحلة الأولى'], ['d1', 'Its date', 'text', 'تاريخها'], ['m2', 'Second milestone', 'text', 'المرحلة الثانية'], ['d2', 'Its date', 'text', 'تاريخها'],
    ['m3', 'Third milestone', 'text', 'المرحلة الثالثة'], ['d3', 'Its date', 'text', 'تاريخها'], ['m4', 'Fourth milestone', 'text', 'المرحلة الرابعة'], ['d4', 'Its date', 'text', 'تاريخها'],
  ],
};

export const DIAGRAM_DEFAULTS = {
  consort: { armA: 'Intervention', armB: 'Control' },
  strobe: {},
  framework: { exposure: 'Exposure', outcome: 'Outcome', mediators: 'Mediators', confounders: 'Confounders' },
  dag: { exposure: 'Exposure', outcome: 'Outcome', confounder: 'Confounder', mediator: 'Mediator' },
  timeline: { m1: 'Ethics approval', m2: 'Recruitment', m3: 'Follow-up ends', m4: 'Analysis and writing' },
};

const head = (x, y, w, label) => box(x, y, w, 40, label, { fill: SOFT, stroke: SOFT, color: BRAND, bold: true, size: 17, round: 20 });

export function diagramTemplate(kind, v = {}) {
  const values = { ...DIAGRAM_DEFAULTS[kind], ...v };
  if (kind === 'consort') {
    const exclusions = values.excluded !== undefined && values.excluded !== '' ? values.excluded : diff(values.assessed, values.randomised);
    return {
      w: 900, h: 1000,
      items: [
        head(20, 20, 140, 'Enrolment'),
        box(300, 20, 300, 80, `Assessed for eligibility\n(n = ${n(values.assessed)})`),
        arrow(450, 100, 450, 250),
        arrow(450, 170, 590, 170),
        box(600, 110, 280, 120, `Excluded (n = ${n(exclusions)})\nNot meeting criteria (n = …)\nDeclined (n = …)\nOther reasons (n = …)`, { size: 15 }),
        box(330, 250, 240, 60, `Randomised (n = ${n(values.randomised)})`, { bold: true }),
        arrow(450, 310, 450, 340), arrow(195, 340, 705, 340, { width: 3 }),
        arrow(195, 340, 195, 380), arrow(705, 340, 705, 380),
        head(380, 390, 140, 'Allocation'),
        box(40, 380, 310, 110, `Allocated to ${values.armA} (n = ${n(values.allocA)})\nReceived it (n = …)\nDid not receive it (n = …)`, { size: 15 }),
        box(550, 380, 310, 110, `Allocated to ${values.armB} (n = ${n(values.allocB)})\nReceived it (n = …)\nDid not receive it (n = …)`, { size: 15 }),
        arrow(195, 490, 195, 560), arrow(705, 490, 705, 560),
        head(380, 590, 140, 'Follow-up'),
        box(40, 560, 310, 100, `Lost to follow-up (n = ${n(values.lostA)})\nDiscontinued (n = …)`, { size: 15 }),
        box(550, 560, 310, 100, `Lost to follow-up (n = ${n(values.lostB)})\nDiscontinued (n = …)`, { size: 15 }),
        arrow(195, 660, 195, 730), arrow(705, 660, 705, 730),
        head(380, 760, 140, 'Analysis'),
        box(40, 730, 310, 100, `Analysed (n = ${n(values.analysedA)})\nExcluded from analysis (n = …)`, { size: 15 }),
        box(550, 730, 310, 100, `Analysed (n = ${n(values.analysedB)})\nExcluded from analysis (n = …)`, { size: 15 }),
      ],
    };
  }
  if (kind === 'strobe') {
    const steps = [
      ['potential', 'Potentially eligible'], ['examined', 'Examined for eligibility'], ['eligible', 'Confirmed eligible'],
      ['included', 'Included in the study'], ['followed', 'Completed follow-up'], ['analysed', 'Analysed'],
    ];
    const items = [];
    steps.forEach(([key, label], i) => {
      const y = 20 + i * 160;
      items.push(box(200, y, 320, 70, `${label}\n(n = ${n(values[key])})`, { bold: i === steps.length - 1 }));
      if (i < steps.length - 1) {
        items.push(arrow(360, y + 70, 360, y + 160));
        const gone = diff(values[key], values[steps[i + 1][0]]);
        items.push(arrow(360, y + 115, 560, y + 115));
        items.push(box(570, y + 85, 300, 60, `Excluded (n = ${n(gone)})\nReasons: …`, { size: 15 }));
      }
    });
    return { w: 900, h: 20 + steps.length * 160 - 70, items };
  }
  if (kind === 'framework') {
    return {
      w: 1000, h: 560,
      items: [
        box(30, 220, 260, 110, values.exposure, { fill: SOFT, stroke: BRAND, bold: true, size: 20 }),
        box(370, 220, 260, 110, values.mediators, { size: 19 }),
        box(710, 220, 260, 110, values.outcome, { fill: BRAND, stroke: BRAND, color: '#ffffff', bold: true, size: 20 }),
        box(370, 30, 260, 100, values.confounders, { fill: WARM, stroke: WARM_LINE, size: 19 }),
        arrow(290, 275, 365, 275), arrow(630, 275, 705, 275),
        arrow(160, 330, 160, 450, { width: 3 }), arrow(160, 450, 840, 450, { width: 3 }), arrow(840, 450, 840, 335),
        arrow(500, 130, 500, 215, { color: WARM_LINE }),
        arrow(420, 130, 200, 215, { color: WARM_LINE }), arrow(580, 130, 800, 215, { color: WARM_LINE }),
        text(500, 500, 900, 'Direct effect', { size: 16, color: LINE }),
      ],
    };
  }
  if (kind === 'dag') {
    return {
      w: 900, h: 520,
      items: [
        box(330, 30, 240, 80, values.confounder, { fill: WARM, stroke: WARM_LINE, round: 40 }),
        box(40, 330, 240, 80, values.exposure, { fill: SOFT, stroke: BRAND, bold: true, round: 40 }),
        box(330, 330, 240, 80, values.mediator, { round: 40 }),
        box(620, 330, 240, 80, values.outcome, { fill: BRAND, stroke: BRAND, color: '#ffffff', bold: true, round: 40 }),
        arrow(380, 110, 200, 325, { color: WARM_LINE }), arrow(520, 110, 700, 325, { color: WARM_LINE }),
        arrow(280, 370, 325, 370), arrow(570, 370, 615, 370),
        arrow(160, 410, 160, 470, { width: 3 }), arrow(160, 470, 740, 470, { width: 3 }), arrow(740, 470, 740, 415),
      ],
    };
  }
  // timeline
  const marks = [1, 2, 3, 4].map((i) => [values[`m${i}`] || '', values[`d${i}`] || '']);
  const items = [arrow(40, 200, 1160, 200, { width: 4 })];
  marks.forEach(([label, date], i) => {
    const x = 120 + i * 300;
    items.push({ id: id(), type: 'box', x: x - 14, y: 186, w: 28, h: 28, text: '', fill: BRAND, stroke: BRAND, color: INK, size: 14, bold: false, round: 14 });
    items.push(box(x - 120, i % 2 ? 240 : 40, 240, 110, `${label}\n${date}`, { size: 17, stroke: BRAND }));
    items.push(arrow(x, i % 2 ? 240 : 150, x, i % 2 ? 216 : 184, { width: 2 }));
  });
  return { w: 1200, h: 400, items };
}

// Wraps text into lines that fit a width, for SVG (which has no wrapping of its own).
export function wrapText(value, width, size) {
  const perLine = Math.max(4, Math.floor(width / (size * 0.53)));
  const lines = [];
  for (const paragraph of String(value || '').split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (const word of words) {
      if (!line) line = word;
      else if ((`${line} ${word}`).length <= perLine) line = `${line} ${word}`;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}
