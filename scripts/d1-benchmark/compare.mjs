import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
const [before,after] = process.argv.slice(2).map(read);
const key = r => (r.mobile?'mobile':'pc')+' '+r.scene;
const totals = rows => ['read','write','queries'].map(field=>rows.reduce((sum,r)=>sum+r[field],0));
const compare = (name, a, b) => {
  const prev = totals(a), next = totals(b);
  console.log(name,prev.join('/'),next.join('/'),prev[0]?((1-next[0]/prev[0])*100).toFixed(2)+'%':'on demand');
};
assert.equal(before.length,after.length);
assert([28,46].includes(before.length));
console.log('scenario before(R/W/Q) after(R/W/Q) read reduction');
for (const [i, row] of before.entries()) {
  const now = after[i];
  assert.equal(key(row),key(now));
  assert.equal(row.digest,now.digest,key(row)+' rendered text changed');
  compare(key(row),[row],[now]);
}
for (const group of [['guest','search','evidence'],['plans','new'],['deepLink','editAndSave'],['plans','new','deepLink','editAndSave']]) {
  const include = row => group.includes(row.scene);
  compare(group.join('+'),before.filter(include),after.filter(include));
}
compare('combined',before,after);
