// "Show the R code": the R commands that repeat an analysis the app has just run,
// so a supervisor, reviewer or the person themselves can check it in R or RStudio.
// Generated text only; nothing here runs R. Two dialects: base R (plus survival and
// pROC where base R has no function) and the jmv package that jamovi itself uses.

// A column name as R reads it: plain names stay plain, anything else is back-quoted.
export function rName(name) {
  const text = String(name ?? '');
  return /^[A-Za-z.][A-Za-z0-9._]*$/.test(text) && !/^\.\d/.test(text) ? text : `\`${text.replace(/`/g, "'")}\``;
}

// A string literal for R.
export function rString(value) {
  return `"${String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

const col = (name) => `d$${rName(name)}`;

// The CSV file the app offers beside the code: one column per field, one row per record.
export function datasetCsv(dataset) {
  const fields = dataset?.fields || [];
  const cell = (value) => {
    if (value == null) return '';
    const text = Array.isArray(value) ? value.join('; ') : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const head = fields.map((f) => cell(f.name)).join(',');
  const rows = (dataset?.records || []).map((r) => fields.map((f) => cell(r.values?.[f.name])).join(','));
  return [head, ...rows].join('\n');
}

export function csvFileName(dataset) {
  return `${String(dataset?.name || 'dataset').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'dataset'}.csv`;
}

// Records that come in groups: the GEE the app runs, and an alternative multilevel model with a distinct estimand.
function clusteredCode({ rows, left, preds, cluster, logistic }) {
  const g = rName(cluster); const right = preds.join(' + ') || '1';
  const use = [left, ...preds, g].map((n) => rString(n.replace(/`/g, ''))).join(', ');
  return [
    ...rows,
    `d <- d[complete.cases(d[, c(${use})]), ]`,
    `d <- d[order(d$${g}), ]`,
    '# install.packages(c("geepack", "lme4"))  # once',
    'library(geepack)',
    `fit <- geeglm(${left} ~ ${right}, id = as.integer(factor(${g})), data = d, family = ${logistic ? 'binomial' : 'gaussian'}, corstr = "exchangeable")`,
    'summary(fit)  # the app also corrects the standard errors for a small number of groups (Mancl-DeRouen) and uses t tests, so its intervals are a little wider',
    ...(logistic ? ['exp(coef(fit))  # odds ratios'] : []),
    '',
    '# Alternative conditional multilevel model (not generally the same estimand as GEE):',
    'library(lme4)',
    logistic ? `summary(glmer(${left} ~ ${right} + (1 | ${g}), data = d, family = binomial))` : `summary(lmer(${left} ~ ${right} + (1 | ${g}), data = d))`,
  ];
}

// spec: { test, ran, varA, varB, predictors: [], levels: [ref, event], diag: {tp,fp,fn,tn}, file }
// test is the app's tab id; ran is the name of the test the app chose (result.test).
export function rCodeFor(spec, dialect = 'base') {
  const { test, ran = '', varA, varB, predictors = [], levels = [], diag = {}, file = 'dataset.csv', cluster = '' } = spec;
  const lines = [];
  const intro = [
    `# Repeats the ${ran || test} run in Easy Medical Research.`,
    `# Save ${file} (from the app) in your working folder first.`,
  ];
  const load = `d <- read.csv(${rString(file)}, check.names = FALSE, stringsAsFactors = TRUE)`;
  const jmvLoad = ['# install.packages("jmv")  # once', 'library(jmv)'];
  const needsData = test !== 'diagnostic';
  lines.push(...intro, '');
  if (dialect === 'jmv' && jmvSupported(test)) lines.push(...jmvLoad);
  if (needsData) lines.push(load, '');

  const A = col(varA); const B = col(varB);
  const preds = predictors.map(rName);
  const isWelch = /welch/i.test(ran);
  const isRank = /mann|wilcoxon|kruskal|spearman/i.test(ran);

  if (dialect === 'jmv' && jmvSupported(test) && !(cluster && ['linear', 'logistic'].includes(test))) {
    lines.push(...jmvCode({ test, ran, varA, varB, predictors, levels, isRank, isWelch }));
    return lines.join('\n');
  }

  switch (test) {
    case 'compare': {
      lines.push(`${B} <- droplevels(factor(${B}))`);
      if (/anova/i.test(ran)) {
        lines.push(`fit <- aov(${rName(varA)} ~ ${rName(varB)}, data = d)`, 'summary(fit)', 'TukeyHSD(fit)  # which groups differ');
      } else if (/kruskal/i.test(ran)) {
        lines.push(`kruskal.test(${rName(varA)} ~ ${rName(varB)}, data = d)`);
      } else if (/mann/i.test(ran)) {
        lines.push(`wilcox.test(${rName(varA)} ~ ${rName(varB)}, data = d, exact = FALSE)  # Mann-Whitney U`);
      } else {
        lines.push(`t.test(${rName(varA)} ~ ${rName(varB)}, data = d, var.equal = ${isWelch ? 'FALSE' : 'TRUE'})`);
      }
      lines.push('', '# Normality, which the app used to choose the test:', `shapiro.test(${A})`);
      break;
    }
    case 'paired':
      lines.push(isRank
        ? `wilcox.test(${A}, ${B}, paired = TRUE, exact = FALSE)`
        : `t.test(${A}, ${B}, paired = TRUE)`);
      lines.push('', '# Normality of the differences:', `shapiro.test(${A} - ${B})`);
      break;
    case 'categorical':
      lines.push(`tab <- table(${A}, ${B})`, 'tab', 'chisq.test(tab, correct = FALSE)', 'fisher.test(tab)  # for small expected counts');
      lines.push('', '# Odds ratio for a 2 x 2 table (Fisher conditional estimate):', 'fisher.test(tab)$estimate');
      break;
    case 'correlation':
      lines.push(`cor.test(${A}, ${B}, method = ${rString(/spearman/i.test(ran) ? 'spearman' : 'pearson')})`);
      break;
    case 'linear':
      if (cluster) { lines.push(...clusteredCode({ rows: [], left: rName(varA), preds, cluster, logistic: false })); break; }
      lines.push(`fit <- lm(${rName(varA)} ~ ${preds.join(' + ') || '1'}, data = d)`, 'summary(fit)', 'confint(fit)');
      break;
    case 'logistic':
      if (cluster) { lines.push(...clusteredCode({ rows: [`d$outcome <- as.integer(as.character(${A}) == ${rString(levels[1] ?? '')})  # 1 = ${levels[1] ?? 'event'}`], left: 'outcome', preds, cluster, logistic: true })); break; }
      lines.push(
        `d$outcome <- as.integer(as.character(${A}) == ${rString(levels[1] ?? '')})  # 1 = ${levels[1] ?? 'event'}`,
        `fit <- glm(outcome ~ ${preds.join(' + ') || '1'}, data = d, family = binomial)`,
        'summary(fit)',
        'exp(cbind(OR = coef(fit), confint.default(fit)))  # odds ratios with 95% CI',
      );
      break;
    case 'alpha':
      lines.push(
        `items <- d[, c(${predictors.map(rString).join(', ')})]`,
        'items <- items[complete.cases(items), ]',
        'k <- ncol(items)',
        "alpha <- k / (k - 1) * (1 - sum(apply(items, 2, var)) / var(rowSums(items)))",
        'alpha',
        '# Or, with the psych package: psych::alpha(items)',
      );
      break;
    case 'roc':
      lines.push(
        '# install.packages("pROC")  # once',
        'library(pROC)',
        `d$outcome <- as.integer(as.character(${A}) == ${rString(levels[1] ?? '')})`,
        `r <- roc(d$outcome, ${B})`,
        'auc(r)',
        'ci.auc(r)',
        'coords(r, "best", best.method = "youden")  # best cut-off',
      );
      break;
    case 'diagnostic': {
      const n = (k) => (Number.isFinite(Number(diag[k])) && diag[k] !== '' ? Number(diag[k]) : 0);
      lines.push(
        `tp <- ${n('tp')}; fp <- ${n('fp')}; fn <- ${n('fn')}; tn <- ${n('tn')}`,
        'binom.test(tp, tp + fn)  # sensitivity with exact 95% CI',
        'binom.test(tn, tn + fp)  # specificity with exact 95% CI',
        'c(PPV = tp / (tp + fp), NPV = tn / (tn + fn),',
        '  LRpos = (tp / (tp + fn)) / (fp / (fp + tn)),',
        '  LRneg = (fn / (tp + fn)) / (tn / (fp + tn)))',
      );
      break;
    }
    case 'survival': {
      const group = predictors[0];
      lines.push('library(survival)  # comes with R');
      if (group) {
        lines.push(
          `fit <- survfit(Surv(${rName(varA)}, ${rName(varB)}) ~ ${rName(group)}, data = d)`,
          'summary(fit)',
          `survdiff(Surv(${rName(varA)}, ${rName(varB)}) ~ ${rName(group)}, data = d)  # log-rank test`,
          'plot(fit, xlab = "Time", ylab = "Survival", lty = 1:2)',
        );
      } else {
        lines.push(
          `fit <- survfit(Surv(${rName(varA)}, ${rName(varB)}) ~ 1, data = d)`,
          'summary(fit)',
          'plot(fit, xlab = "Time", ylab = "Survival")',
        );
      }
      break;
    }
    default:
      lines.push('# No R code for this analysis yet.');
  }
  return lines.join('\n');
}

export function jmvSupported(test) {
  return ['compare', 'paired', 'categorical', 'correlation', 'linear', 'logistic', 'alpha'].includes(test);
}

function jmvCode({ test, ran, varA, varB, predictors, levels, isRank, isWelch }) {
  const vec = (names) => `c(${names.map(rString).join(', ')})`;
  switch (test) {
    case 'compare':
      if (/anova|kruskal/i.test(ran)) {
        return /kruskal/i.test(ran)
          ? [`anovaNP(data = d, deps = ${rString(varA)}, group = ${rString(varB)}, pairs = TRUE)`]
          : [`anovaOneW(data = d, deps = ${rString(varA)}, group = ${rString(varB)}, fishers = TRUE, phMethod = "tukey")`];
      }
      return [`ttestIS(data = d, vars = ${rString(varA)}, group = ${rString(varB)},`,
        `        students = ${isRank || isWelch ? 'FALSE' : 'TRUE'}, welchs = ${isWelch ? 'TRUE' : 'FALSE'}, mann = ${isRank ? 'TRUE' : 'FALSE'},`,
        '        norm = TRUE, desc = TRUE, effectSize = TRUE)'];
    case 'paired':
      return [`ttestPS(data = d, pairs = list(list(i1 = ${rString(varA)}, i2 = ${rString(varB)})),`,
        `        students = ${isRank ? 'FALSE' : 'TRUE'}, wilcoxon = ${isRank ? 'TRUE' : 'FALSE'}, norm = TRUE, desc = TRUE)`];
    case 'categorical':
      return [`contTables(data = d, rows = ${rString(varA)}, cols = ${rString(varB)},`,
        '           fisher = TRUE, odds = TRUE, relRisk = TRUE, pcRow = TRUE)'];
    case 'correlation':
      return [`corrMatrix(data = d, vars = ${vec([varA, varB])}, ${/spearman/i.test(ran) ? 'pearson = FALSE, spearman = TRUE' : 'pearson = TRUE'}, ci = TRUE)`];
    case 'linear':
      return [`linReg(data = d, dep = ${rString(varA)}, covs = ${vec(predictors)},`,
        `       blocks = list(${vec(predictors)}), ci = TRUE, stdEst = TRUE)`];
    case 'logistic':
      return [`d[[${rString(varA)}]] <- relevel(factor(d[[${rString(varA)}]]), ref = ${rString(levels[0] ?? '')})`,
        `logRegBin(data = d, dep = ${rString(varA)}, covs = ${vec(predictors)},`,
        `          blocks = list(${vec(predictors)}), refLevels = list(list(var = ${rString(varA)}, ref = ${rString(levels[0] ?? '')})),`,
        '          OR = TRUE, ciOR = TRUE)'];
    case 'alpha':
      return [`reliability(data = d, vars = ${vec(predictors)}, alphaScale = TRUE, alphaItems = TRUE)`];
    default:
      return ['# No jmv code for this analysis yet.'];
  }
}
