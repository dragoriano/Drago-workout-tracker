import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { build } from 'vite';

// Separate loopback origins give the same user two independent IndexedDB and localStorage profiles.
export async function verifyDeviceSync(client) {
  const builds = await build({
    configFile: false, logLevel: 'error', publicDir: false,
    build: {
      write: false,
      lib: { entry: 'scripts/device-fixture.ts', formats: ['iife'], name: 'device' },
    },
  });
  const { output } = Array.isArray(builds) ? builds[0] : builds;
  const bundle = output.find(asset => asset.type === 'chunk' && asset.isEntry).code;
  const servers = [];
  async function origin() {
    const server = createServer((req, res) => {
      if (req.url === '/device.js') {
        res.setHeader('Content-Type', 'text/javascript');
        res.end(bundle);
      } else {
        res.setHeader('Content-Type', 'text/html');
        res.end('<!doctype html><script src="/device.js"></script>');
      }
    });
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
  }
  async function open(url) {
    await client.send('Page.navigate', { url });
    for (let i = 0; i < 100; i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
      if (await client.eval(`location.origin === '${url}' && !!window.device`)) return;
    }
    throw new Error('Sync fixture failed to load');
  }
  let cloud = null;
  async function sync(upload, staleRead) {
    const result = await client.eval(`device.sync(${JSON.stringify(cloud)}, ${upload}, ${JSON.stringify(staleRead)})`);
    cloud = result.remote;
    assert.ok(!('progressPhotos' in cloud.data) && !('formReviews' in cloud.data), 'Private media stays local');
    return result.attempts;
  }
  try {
    const phone = await origin();
    const pc = await origin();
    await open(phone);
    await client.eval("device.seed('phone')");
    await sync(true);
    await open(pc);
    await client.eval("device.seed('pc')");
    // PC read the empty cloud before the phone's first insert won the race.
    assert.equal(await sync(true, null), 2);
    await open(phone);
    await sync(false);
    assert.deepEqual((await client.eval('device.snapshot()')).workouts, [['pc', 'lbs'], ['phone', 'kg']]);
    await client.eval('device.removeOnFastClock()');
    await sync(true);
    await open(pc);
    await sync(false);
    assert.deepEqual((await client.eval('device.snapshot()')).workouts, [['pc', 'lbs']]);
    assert.deepEqual(await client.eval('device.retryFailedOpen()'), { rejected: true, workouts: ['pc'] });
    const ratedTarget = { weight: 205, reps: 5, feedback: 'too_easy' };
    assert.deepEqual(await client.eval("device.rateAndRestoreWorkout('pc')"), {
      staleRejected: true, deletedRejected: true, timestampAdvanced: true, restored: ratedTarget,
    });
    await client.eval('device.recreateFuel()');
    await sync(true);
    for (const [url, id] of [[phone, 'phone'], [pc, 'pc']]) {
      await open(url);
      await sync(true);
      assert.deepEqual(await client.eval('device.snapshot()'), {
        workouts: [['pc', 'lbs']], ratings: [['pc', ratedTarget]], water: [700], photos: [id], draft: id,
        plans: [['pc', 'paused', 'pc-day', 'pc-day'], ['phone', 'active', 'phone-day', 'phone-day']],
        readiness: [75],
      });
    }
    await open(phone);
    await sync(false);
    await client.eval("device.clearWorkoutRating('pc')");
    await sync(true);
    await open(pc);
    await sync(false);
    assert.deepEqual((await client.eval('device.snapshot()')).ratings, []);
    assert.deepEqual(cloud.data.sessions[0].exercisesSnapshot[0].sets[0].coachTarget, { weight: 205, reps: 5 });
  } finally {
    for (const server of servers) server.close();
  }
}
