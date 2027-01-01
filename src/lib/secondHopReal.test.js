import test from 'node:test';
import assert from 'node:assert/strict';
import {choosePairs,regIds} from '../../scripts/library/second-hop-real.mjs';
test('only directly contextualized registration identifiers count',()=>{
 assert.deepEqual(regIds('The trial registration number is NCT99000001.'),['NCT99000001']);
 assert.deepEqual(regIds('References cite NCT99000001.'),[]);
});
test('same DOI/title is not a distinct publication; exclusions preserved',()=>{
 const p=(title,doi,extra={})=>({title,doi,sourceClass:'PRIMARY_STUDY',...extra});
 const papers={a:p('An original neonatal trial clinical publication','10.0/a'),duplicate:p('Duplicate publication of an original trial','10.0/a'),b:p('Follow-up clinical trial related publication','10.0/b'),x:p('Retired article for the clinical trial','10.0/x',{superseded:true}),other:p('Not a primary research clinical protocol','10.0/other',{sourceClass:'OTHER'})};
 const registry=new Map([['NCT99000001',new Map(Object.keys(papers).map(id=>[id,[id+'#1']]))]]);
 const pairs=choosePairs(registry,papers);
 assert.equal(pairs.length,1);
 const group=pairs[0].goldGroups.flat();
 assert.equal(group.length,2);
 assert.ok(group.includes('b#1'));assert.ok(!group.includes('x#1'));assert.ok(!group.includes('other#1'));
 assert.ok(!pairs[0].question.includes('NCT99000001'));
});
