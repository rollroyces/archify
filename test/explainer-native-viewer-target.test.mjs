// The native Viewer inspector finds the dialog's srcdoc iframe by the parent
// that owns it. Chrome <=146 reports that parent only as TargetInfo.parentFrameId;
// newer builds also populate TargetInfo.parentId, whose value coincides with the
// page's main frame id. Every shape has to resolve to the same target.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectNativeViewer } from '../archify/explainer/browser-check.mjs';

const FRAME_ID = 'FRAME-MAIN';
const TARGET_ID = 'TARGET-SRCDOC';

function stubBrowser(targetInfos) {
  const sent = [];
  const cdp = {
    send(method, params = {}, session) {
      sent.push({ method, params, session });
      if (method === 'Page.getFrameTree') return Promise.resolve({ frameTree: { frame: { id: FRAME_ID } } });
      if (method === 'Target.getTargets') return Promise.resolve({ targetInfos });
      if (method === 'Target.attachToTarget') return Promise.resolve({ sessionId: 'CHILD-SESSION' });
      if (method === 'Runtime.evaluate') {
        return Promise.resolve({
          result: {
            value: {
              ready: 'complete', visibility: 'visible', href: 'about:srcdoc', active: 'queued',
              nodes: ['queued'], edges: ['queued->live'], hasViewer: true, preset: 'editorial', badges: ['block', 'block'],
            },
          },
        });
      }
      return Promise.resolve({});
    },
    subscribe() { return () => {}; },
  };
  return { browser: { cdp, sessionPromise: Promise.resolve('PARENT-SESSION') }, sent };
}

const srcdocIframe = (parent) => ({
  targetId: TARGET_ID, type: 'iframe', title: 'about:srcdoc', url: 'about:srcdoc', attached: false, ...parent,
});

test('native Viewer inspection resolves the srcdoc iframe reported only by parentFrameId', async () => {
  const { browser, sent } = stubBrowser([srcdocIframe({ parentFrameId: FRAME_ID })]);
  const native = await inspectNativeViewer(browser);
  assert.equal(native.available, true);
  assert.equal(native.targetId, TARGET_ID);
  assert.equal(native.ready, 'complete');
  assert.deepEqual(native.nodes, ['queued']);
  assert.deepEqual(sent.find(({ method }) => method === 'Target.attachToTarget').params, { targetId: TARGET_ID, flatten: true });
});

test('native Viewer inspection keeps resolving the srcdoc iframe reported by parentId', async () => {
  const { browser } = stubBrowser([srcdocIframe({ parentId: FRAME_ID })]);
  const native = await inspectNativeViewer(browser);
  assert.equal(native.available, true);
  assert.equal(native.targetId, TARGET_ID);
});

test('native Viewer inspection resolves the srcdoc iframe when both parent fields are present', async () => {
  const { browser } = stubBrowser([srcdocIframe({ parentId: FRAME_ID, parentFrameId: FRAME_ID })]);
  assert.equal((await inspectNativeViewer(browser)).available, true);
});

test('native Viewer inspection leaves an iframe parented by another frame unavailable', async () => {
  const { browser, sent } = stubBrowser([
    srcdocIframe({ parentFrameId: 'FRAME-OTHER' }),
    { ...srcdocIframe({ parentId: 'FRAME-OTHER' }), targetId: 'TARGET-OTHER' },
  ]);
  assert.deepEqual(await inspectNativeViewer(browser), { available: false, errors: [] });
  assert.equal(sent.some(({ method }) => method === 'Target.attachToTarget'), false);
});
