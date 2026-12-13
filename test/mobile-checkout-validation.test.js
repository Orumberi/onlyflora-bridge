import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { createMobileApiRouter } from '../src/mobile-api.js';
import validation from '../src/mobile-checkout-validation.cjs';

test('mobile API rejects malformed contacts before calling order service', async () => {
  let upstreamCalls=0;
  const app=express();
  app.use('/mobile/api',createMobileApiRouter({fetchImpl:async()=>{upstreamCalls++;throw new Error('Must not create an order')}}));
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
  try {
    const body={requestId:'validation_test_123456789',name:'1234',phone:'abcdef1234567890',settlement:'123',address:'qwerty',email:'a@b',items:[{skuId:'12',quantity:1}]};
    const response=await fetch(`http://127.0.0.1:${server.address().port}/mobile/api/orders`,{
      method:'POST',headers:{origin:'https://app.onlyflora.ru','content-type':'application/json'},body:JSON.stringify(body)
    });
    assert.equal(response.status,400);
    assert.deepEqual((await response.json()).fieldErrors,validation.validate(body));
    assert.equal(upstreamCalls,0);
  } finally {await new Promise(resolve=>server.close(resolve))}
});
