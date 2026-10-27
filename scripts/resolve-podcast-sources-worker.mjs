import process from 'node:process';
import {resolvePodcastSources} from '../src/podcast-sources.mjs';

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', async () => {
  try {
    const request = JSON.parse(input || '{}');
    const result = await resolvePodcastSources(request.input || {}, {endpoint:request.endpoint});
    process.stdout.write(JSON.stringify(result));
  } catch (error) {
    process.stderr.write(String(error?.stack || error?.message || error));
    process.exitCode = 1;
  }
});
