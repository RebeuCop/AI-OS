import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const safeText = (value, max = 1800) => String(value || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export const WAN22_ROOT = process.env.AIOS_WAN22_ROOT || 'Z:\\AIOS\\06_ASSISTANTS\\07_TOOLS\\wan22_comfy\\ComfyUI_windows_portable';
export const WAN22_ENDPOINT = process.env.AIOS_WAN22_ENDPOINT || 'http://127.0.0.1:8189';
let managedComfyProcess = null;

function portablePaths(root = WAN22_ROOT) {
  return {
    python: path.join(root, 'python_embeded', 'python.exe'),
    main: path.join(root, 'ComfyUI', 'main.py'),
    cwd: path.join(root, 'ComfyUI'),
    model: path.join(root, 'ComfyUI', 'models', 'diffusion_models', 'wan2.2_ti2v_5B_fp16.safetensors'),
    modelHigh14: path.join(root, 'ComfyUI', 'models', 'diffusion_models', 'wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors'),
    modelLow14: path.join(root, 'ComfyUI', 'models', 'diffusion_models', 'wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors'),
    encoder: path.join(root, 'ComfyUI', 'models', 'text_encoders', 'umt5_xxl_fp8_e4m3fn_scaled.safetensors'),
    vae: path.join(root, 'ComfyUI', 'models', 'vae', 'wan2.2_vae.safetensors'),
    vae14: path.join(root, 'ComfyUI', 'models', 'vae', 'wan_2.1_vae.safetensors'),
    loraHigh14: path.join(root, 'ComfyUI', 'models', 'loras', 'wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors'),
    loraLow14: path.join(root, 'ComfyUI', 'models', 'loras', 'wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors')
  };
}

async function healthy(endpoint = WAN22_ENDPOINT) {
  try {
    const response = await fetch(`${endpoint}/system_stats`, {signal:AbortSignal.timeout(5000)});
    return response.ok;
  } catch { return false; }
}

export async function ensureWan22Comfy({endpoint = WAN22_ENDPOINT, root = WAN22_ROOT, quality = 'fast', timeoutMs = 180000} = {}) {
  if (await healthy(endpoint)) return {online:true, started:false};
  const p = portablePaths(root);
  const cinema = String(quality).startsWith('cinema');
  const required = cinema
    ? [p.python, p.main, p.modelHigh14, p.modelLow14, p.encoder, p.vae14, ...(quality === 'cinema' ? [p.loraHigh14, p.loraLow14] : [])]
    : [p.python, p.main, p.model, p.encoder, p.vae];
  for (const file of required) {
    if (!fs.existsSync(file)) throw new Error(`Wan 2.2 incomplet : ${file}`);
  }
  managedComfyProcess = spawn(p.python, ['-s', p.main, '--windows-standalone-build', '--listen', '127.0.0.1', '--port', '8189', '--disable-auto-launch', '--reserve-vram', '2'], {
    cwd:p.cwd, windowsHide:true, detached:false, stdio:'ignore'
  });
  managedComfyProcess.once('exit', () => { managedComfyProcess = null; });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await healthy(endpoint)) return {online:true, started:true};
    await sleep(2500);
  }
  throw new Error('Wan 2.2 ne répond pas après son démarrage');
}

export function wan22Profile({quality = 'fast', orientation = 'horizontal'} = {}) {
  const portrait = orientation === 'vertical';
  if (quality === 'cinema_full') return {quality, family:'a14b', accelerated:false, width:portrait?480:832, height:portrait?832:480, length:81, steps:20, splitStep:10, cfg:3.5, shift:8, fps:24, crf:20};
  if (quality === 'cinema') return {quality, family:'a14b', accelerated:true, width:portrait?480:832, height:portrait?832:480, length:81, steps:4, splitStep:2, cfg:1, shift:5, fps:24, crf:21};
  if (quality === 'quality') return {quality:'quality', width:portrait?480:832, height:portrait?832:480, length:81, steps:12, cfg:5, fps:24, crf:22};
  return {quality:'fast', family:'5b', width:portrait?352:640, height:portrait?640:352, length:49, steps:8, cfg:5, fps:24, crf:25};
}

function workflow5b({prompt, negative, seed, profile, prefix}) {
  return {
    '37': {class_type:'UNETLoader', inputs:{unet_name:'wan2.2_ti2v_5B_fp16.safetensors', weight_dtype:'default'}},
    '38': {class_type:'CLIPLoader', inputs:{clip_name:'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type:'wan', device:'default'}},
    '39': {class_type:'VAELoader', inputs:{vae_name:'wan2.2_vae.safetensors'}},
    '48': {class_type:'ModelSamplingSD3', inputs:{model:['37',0], shift:8}},
    '6': {class_type:'CLIPTextEncode', inputs:{clip:['38',0], text:safeText(prompt, 2400)}},
    '7': {class_type:'CLIPTextEncode', inputs:{clip:['38',0], text:safeText(negative, 1400)}},
    '55': {class_type:'Wan22ImageToVideoLatent', inputs:{vae:['39',0], width:profile.width, height:profile.height, length:profile.length, batch_size:1}},
    '3': {class_type:'KSampler', inputs:{model:['48',0], seed, steps:profile.steps, cfg:profile.cfg, sampler_name:'uni_pc', scheduler:'simple', positive:['6',0], negative:['7',0], latent_image:['55',0], denoise:1}},
    '8': {class_type:'VAEDecode', inputs:{samples:['3',0], vae:['39',0]}},
    '47': {class_type:'SaveWEBM', inputs:{images:['8',0], filename_prefix:prefix, codec:'vp9', fps:profile.fps, crf:profile.crf}}
  };
}

function workflowA14b({prompt, negative, seed, profile, prefix}) {
  const highModel = profile.accelerated ? ['40',0] : ['37',0];
  const lowModel = profile.accelerated ? ['41',0] : ['56',0];
  const graph = {
    '37': {class_type:'UNETLoader', inputs:{unet_name:'wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors', weight_dtype:'default'}},
    '56': {class_type:'UNETLoader', inputs:{unet_name:'wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors', weight_dtype:'default'}},
    '38': {class_type:'CLIPLoader', inputs:{clip_name:'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type:'wan', device:'default'}},
    '39': {class_type:'VAELoader', inputs:{vae_name:'wan_2.1_vae.safetensors'}},
    '54': {class_type:'ModelSamplingSD3', inputs:{model:highModel, shift:profile.shift}},
    '55': {class_type:'ModelSamplingSD3', inputs:{model:lowModel, shift:profile.shift}},
    '6': {class_type:'CLIPTextEncode', inputs:{clip:['38',0], text:safeText(prompt, 2400)}},
    '7': {class_type:'CLIPTextEncode', inputs:{clip:['38',0], text:safeText(negative, 1400)}},
    '61': {class_type:'EmptyHunyuanLatentVideo', inputs:{width:profile.width, height:profile.height, length:profile.length, batch_size:1}},
    '57': {class_type:'KSamplerAdvanced', inputs:{model:['54',0], add_noise:'enable', noise_seed:seed, steps:profile.steps, cfg:profile.cfg, sampler_name:'euler', scheduler:'simple', positive:['6',0], negative:['7',0], latent_image:['61',0], start_at_step:0, end_at_step:profile.splitStep, return_with_leftover_noise:'enable'}},
    '58': {class_type:'KSamplerAdvanced', inputs:{model:['55',0], add_noise:'disable', noise_seed:0, steps:profile.steps, cfg:profile.cfg, sampler_name:'euler', scheduler:'simple', positive:['6',0], negative:['7',0], latent_image:['57',0], start_at_step:profile.splitStep, end_at_step:10000, return_with_leftover_noise:'disable'}},
    '8': {class_type:'VAEDecode', inputs:{samples:['58',0], vae:['39',0]}},
    '47': {class_type:'SaveWEBM', inputs:{images:['8',0], filename_prefix:prefix, codec:'vp9', fps:profile.fps, crf:profile.crf}}
  };
  if (profile.accelerated) {
    graph['40'] = {class_type:'LoraLoaderModelOnly', inputs:{model:['37',0], lora_name:'wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors', strength_model:1}};
    graph['41'] = {class_type:'LoraLoaderModelOnly', inputs:{model:['56',0], lora_name:'wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors', strength_model:1}};
  }
  return graph;
}

export async function generateWan22Clip({prompt, negative, seed, outputPath, quality = 'fast', orientation = 'horizontal', endpoint = WAN22_ENDPOINT, onHeartbeat, timeoutMs = 30*60*1000}) {
  await ensureWan22Comfy({endpoint, quality});
  const profile = wan22Profile({quality, orientation});
  const prefix = `AIOS/${path.basename(outputPath, path.extname(outputPath)).replace(/[^a-zA-Z0-9_-]/g,'-')}`;
  const promptGraph = profile.family === 'a14b' ? workflowA14b({prompt,negative,seed,profile,prefix}) : workflow5b({prompt,negative,seed,profile,prefix});
  const response = await fetch(`${endpoint}/prompt`, {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({prompt:promptGraph,client_id:'aios-studio-doctoral'}),signal:AbortSignal.timeout(30000)});
  const queued = await response.json();
  if (!response.ok || !queued.prompt_id) throw new Error(`Wan 2.2 a refusé la scène : ${JSON.stringify(queued).slice(0,700)}`);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(4000);
    onHeartbeat?.();
    const historyResponse = await fetch(`${endpoint}/history/${queued.prompt_id}`, {signal:AbortSignal.timeout(15000)});
    const history = await historyResponse.json();
    const item = history[queued.prompt_id];
    if (!item) continue;
    if (item.status?.status_str === 'error') throw new Error(`Wan 2.2 : ${JSON.stringify(item.status).slice(0,900)}`);
    if (!item.status?.completed) continue;
    const file = item.outputs?.['47']?.images?.[0];
    if (!file?.filename) throw new Error('Wan 2.2 terminé sans fichier vidéo');
    const params = new URLSearchParams({filename:file.filename,subfolder:file.subfolder||'',type:file.type||'output'});
    const video = await fetch(`${endpoint}/view?${params}`, {signal:AbortSignal.timeout(120000)});
    if (!video.ok) throw new Error(`Wan 2.2 vidéo inaccessible : HTTP ${video.status}`);
    fs.writeFileSync(outputPath, Buffer.from(await video.arrayBuffer()));
    return {outputPath,promptId:queued.prompt_id,profile,source:file};
  }
  throw new Error('Wan 2.2 : délai maximal dépassé, la scène reste récupérable dans ComfyUI');
}

export async function releaseWan22Memory(endpoint = WAN22_ENDPOINT) {
  try {
    await fetch(`${endpoint}/free`, {
      method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify({unload_models:true, free_memory:true}),
      signal:AbortSignal.timeout(15000)
    });
  } catch {}
  if (managedComfyProcess && !managedComfyProcess.killed) {
    managedComfyProcess.kill();
    await sleep(1500);
    managedComfyProcess = null;
  }
}
