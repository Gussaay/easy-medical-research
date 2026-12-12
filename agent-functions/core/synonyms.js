// Core Arabic to English vocabulary for keyword search. The library is in
// English, so an Arabic question finds papers through these words (vector
// search finds them by meaning anyway). English synonyms widen a few terms.
// Keys are folded Arabic (see foldArabic): ة->ه, أ/إ/آ->ا, ى->ي, no diacritics.

export const AR_EN = {
  'التهاب رئوي': 'pneumonia', 'الالتهاب الرئوي': 'pneumonia', 'ذات الرئه': 'pneumonia', 'رئوي': 'pneumonia', 'الرئه': 'lung',
  'التهاب القصيبات': 'bronchiolitis', 'القصيبات': 'bronchiolitis', 'الخانوق': 'croup', 'السعال الديكي': 'pertussis whooping cough',
  'التهاب الاذن الوسطي': 'otitis media', 'الاذن الوسطي': 'otitis media', 'التهاب البلعوم': 'pharyngitis', 'البلعوم': 'pharyngitis',
  'المكورات العقديه': 'streptococcal', 'الحمي الروماتيزميه': 'rheumatic fever', 'نزلات البرد': 'common cold', 'الزكام': 'common cold',
  'التهابات الجهاز التنفسي': 'respiratory infection', 'الجهاز التنفسي السفلي': 'lower respiratory tract infection', 'تنفسي': 'respiratory',
  'الاطفال': 'child', 'طفل': 'child', 'الرضع': 'infant', 'رضيع': 'infant', 'حديث الولاده': 'newborn neonate', 'حديثي الولاده': 'newborn neonate', 'دون الخامسه': 'under five',
  'تنفس سريع': 'fast breathing respiratory rate', 'التنفس السريع': 'fast breathing respiratory rate', 'معدل التنفس': 'respiratory rate',
  'انسحاب الصدر': 'chest indrawing', 'انسحاب اسفل الصدر': 'chest indrawing', 'علامات الخطر': 'danger signs', 'ازيز': 'wheeze', 'الازيز': 'wheeze',
  'نقص الاكسجين': 'hypoxaemia hypoxemia', 'الاكسجين': 'oxygen', 'تشبع الاكسجين': 'oxygen saturation spo2', 'قياس الاكسجين': 'pulse oximetry',
  'الطاقه الشمسيه': 'solar powered', 'عالي التدفق': 'high flow nasal cannula', 'المحلول الملحي': 'hypertonic saline', 'التبخيره': 'nebulised',
  'مضاد حيوي': 'antibiotic', 'المضادات الحيويه': 'antibiotics', 'مضادات حيويه': 'antibiotics', 'الاموكسيسيلين': 'amoxicillin', 'اموكسيسيلين': 'amoxicillin',
  'الجنتاميسين': 'gentamicin', 'الامبيسيلين': 'ampicillin', 'البنسلين': 'penicillin', 'سيفترياكسون': 'ceftriaxone', 'ازيثرومايسين': 'azithromycin',
  'الاريثرومايسين': 'erythromycin', 'كوتريموكسازول': 'cotrimoxazole co-trimoxazole', 'الديكساميثازون': 'dexamethasone', 'ديكساميثازون': 'dexamethasone',
  'الادرينالين': 'adrenaline epinephrine', 'السالبوتامول': 'salbutamol albuterol', 'موسع شعب': 'bronchodilator', 'الكورتيزون': 'corticosteroid steroid',
  'جرعه': 'dose', 'مده العلاج': 'duration', 'ثلاثه ايام': '3 days', 'خمسه ايام': '5 days',
  'لقاح': 'vaccine', 'تطعيم': 'vaccination', 'المكورات الرئويه': 'pneumococcal', 'المستدميه النزليه': 'haemophilus influenzae', 'الانفلونزا': 'influenza',
  'الفيروس المخلوي التنفسي': 'respiratory syncytial virus rsv', 'نيرسيفيماب': 'nirsevimab', 'الحوامل': 'pregnant maternal',
  'الرضاعه الطبيعيه': 'breastfeeding', 'الحصريه': 'exclusive', 'سوء التغذيه': 'malnutrition', 'الحاد الشديد': 'severe acute', 'الزنك': 'zinc', 'فيتامين ا': 'vitamin a',
  'دخان': 'smoke', 'الحطب': 'biomass wood', 'الفحم': 'charcoal', 'تلوث الهواء': 'air pollution', 'المنزل': 'household',
  'الموجات فوق الصوتيه': 'ultrasound', 'اشعه الصدر': 'chest radiograph x-ray', 'البروكالسيتونين': 'procalcitonin',
  'الدبيله': 'empyema', 'الانصباب الجنبي': 'pleural effusion', 'مذيبات الفبرين': 'fibrinolytic', 'بالمنظار': 'thoracoscopic vats', 'فشل العلاج': 'treatment failure',
  'العاملين الصحيين المجتمعيين': 'community health workers', 'المجتمعيه': 'community case management', 'الوفيات': 'mortality death', 'وفيات': 'mortality death',
  'السودان': 'sudan', 'عبء': 'burden', 'انتشار': 'prevalence', 'السوائل': 'fluid', 'نقص الصوديوم': 'hyponatraemia',
  'فيروس نقص المناعه': 'hiv', 'المتكيسه الرئويه': 'pneumocystis', 'العدوي البكتيريه': 'bacterial infection', 'فيروسي': 'viral', 'البكتيري': 'bacterial',
  'الميكوبلازما': 'mycoplasma', 'الدول منخفضه الدخل': 'low income countries lmic', 'المستشفيات': 'hospital', 'المنزل بالاموكسيسيلين': 'home amoxicillin',
};

export const EN_SYN = {
  hypoxaemia: 'hypoxemia', hypoxemia: 'hypoxaemia', oesophagus: 'esophagus', anaemia: 'anemia', paediatric: 'pediatric', pediatric: 'paediatric',
  cpap: 'continuous positive airway pressure', hfnc: 'high flow nasal cannula', rsv: 'respiratory syncytial virus', pcv: 'pneumococcal conjugate vaccine',
  hib: 'haemophilus influenzae type b', imci: 'integrated management childhood illness', lmic: 'low middle income', alri: 'acute lower respiratory infection',
  ari: 'acute respiratory infection', urti: 'upper respiratory tract infection', lrti: 'lower respiratory tract infection', cap: 'community acquired pneumonia',
  spo2: 'oxygen saturation', sam: 'severe acute malnutrition', pcp: 'pneumocystis', psbi: 'possible serious bacterial infection', chw: 'community health worker',
  vats: 'video assisted thoracoscopic surgery', crp: 'c reactive protein',
};
