import { hashText } from './evidence.js';

/** Source version includes field definitions, data values and cleaning revision,
 * not the raw data itself. The fingerprint is for stale-result detection,
 * not an authentication or anonymisation mechanism. */
export function analysisSourceVersion(dataset){
  if(!dataset)return '';
  return hashText(JSON.stringify({
    fields:dataset.fields||[],
    records:(dataset.records||[]).map(r=>r.values||{}),
    audit:dataset.cleaningAudit||[],
  }));
}
export function analysisArtifactFresh(artifact,dataset){
  return Boolean(artifact?.datasetId&&artifact?.sourceVersion&&dataset?.id===artifact.datasetId&&artifact.sourceVersion===analysisSourceVersion(dataset));
}
export function resultTextForManuscript(text){
  return String(text||'').replace(/\*\*/g,'').split('\n').map(x=>x.trim()).filter(Boolean).join('\n');
}

/** Only method inputs that define a calculation; exclude presentation fields
 * (e.g. derived levels or the name of the actual statistic). */
export function analysisMethodKey(spec={}){
  return JSON.stringify([spec.test||'',spec.varA||'',spec.varB||'',spec.predictors||[],spec.event||'',spec.diag||{},spec.cluster||'',spec.cluster?spec.outcome||'':'']);
}
export function analysisArtifactId(spec,fp){
  return analysisMethodKey(spec)+'|'+String(fp?.input||'')+'-'+String(fp?.result||'');
}
