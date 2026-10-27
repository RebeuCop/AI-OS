import path from 'node:path';
import {generateWan22Clip, releaseWan22Memory} from '../src/wan22-comfy-provider.mjs';
import {RESOURCE_PRIORITIES, releaseHeavyWorkload, renewHeavyWorkload, requestHeavyWorkload} from '../src/resource-governor.mjs';

const outputPath = path.join(process.cwd(), 'tmp', 'wan22-a14b-smoke.webm');
const startedAt = Date.now();
const workloadId = `video:wan22-a14b-smoke-${process.pid}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let lease;
while (!(lease = requestHeavyWorkload({id:workloadId,type:'video_render',label:'Test Wan A14B',priority:RESOURCE_PRIORITIES.VIDEO,manual:true,checkpoint:true})).granted) {
  console.log(`WAITING_RESOURCE ${lease.reason || 'RESOURCE_BUSY'}`);
  await sleep(10000);
}
try {
  const result = await generateWan22Clip({
    prompt:'French educational sociology film, a teacher and a researcher compare two clearly different professional situations around a table, purposeful camera movement, coherent gestures, documentary lighting, stable people and objects, no written text',
    negative:'text, watermark, static image, deformed hands, extra limbs, unrelated scenery, cyberpunk, low quality',
    seed:220214,
    outputPath,
    quality:'cinema',
    orientation:'horizontal',
    timeoutMs:30*60*1000,
    onHeartbeat:()=>{renewHeavyWorkload(workloadId);process.stdout.write('.')}
  });
  console.log(JSON.stringify({success:true,seconds:Math.round((Date.now()-startedAt)/1000),outputPath,profile:result.profile},null,2));
} finally {
  await releaseWan22Memory();
  releaseHeavyWorkload(workloadId);
}
