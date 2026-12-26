import{test}from'node:test';import assert from'node:assert';
// mirrored logic check
const total=(ls,d=0,t=0)=>{const s=ls.reduce((a,l)=>a+l.qty*l.unitPrice,0);return Math.round((s-s*d/100)*(1+t/100)*100)/100};
test('total',()=>assert.equal(total([{qty:2,unitPrice:500}],10,14),1026));
