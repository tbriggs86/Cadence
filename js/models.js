// Cadence — approved on-device language models.
// Models are developed by a United States organisation and released under an OSI-approved
// open-source licence, with one exception the owner chose deliberately: Llama 3.2 1B (Meta),
// whose licence is free to use but is not OSI open source. It is listed because it is small
// enough to fit inside the memory Safari allows one web page on an iPhone. Cadence never loads a model
// that is not in this list and never switches model on its own: the user picks one.
// `lib` is the compiled WebGPU runtime for the model; its SHA-384 hash is pinned so a
// modified runtime file is refused. `lowVariant` is used when the GPU lacks 16-bit floats.
const LIB = 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_87/base/';

export const MODELS = [
  {
    key: 'llama32-1b',
    name: 'Llama 3.2 1B Instruct',
    developer: 'Meta',
    origin: 'Menlo Park, California, USA',
    license: 'Llama 3.2 Community License',
    openSource: false,
    licenseNote: 'Free to use, but not an OSI-approved open-source licence: Meta’s Acceptable Use Policy applies. Built with Llama.',
    licenseUrl: 'https://www.llama.com/llama3_2/license/',
    source: 'https://huggingface.co/meta-llama/Llama-3.2-1B-Instruct',
    params: '1.2 billion',
    tier: 'phone',
    quality: 'Basic, similar to OLMo 2 1B. Small enough to run inside an iPhone’s browser.',
    downloadGB: 0.7,
    variants: {
      f16: { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', vramMB: 879, lib: LIB + 'Llama-3.2-1B-Instruct-q4f16_1_cs1k-webgpu.wasm', sri: 'sha384-OufJJdMAPQemL9sidEFqD0l1JJJfhpH0A+GZ8zURnObRDl1rs4FLMpl4sylOoLyu' },
      f32: { id: 'Llama-3.2-1B-Instruct-q4f32_1-MLC', vramMB: 1129, lib: LIB + 'Llama-3.2-1B-Instruct-q4f32_1_cs1k-webgpu.wasm', sri: 'sha384-il5WouqHfIeogDxN/VBQoN24XWEOMfWt/KX3gWkXdfoX6wwt3VfssZ9sDcgv2pzL' },
    },
    context: 4096,
  },
  {
    key: 'olmo2-1b',
    name: 'OLMo 2 1B Instruct',
    developer: 'Allen Institute for AI (Ai2)',
    origin: 'Seattle, Washington, USA',
    license: 'Apache 2.0',
    source: 'https://huggingface.co/allenai/OLMo-2-0425-1B-Instruct',
    params: '1.5 billion',
    tier: 'phone',
    quality: 'Basic. Follows simple instructions. Too large for an iPhone’s browser; works on computers.',
    downloadGB: 0.9,
    variants: {
      f16: { id: 'OLMo-2-0425-1B-Instruct-q4f16_1-MLC', vramMB: 1777, lib: LIB + 'OLMo-2-0425-1B-Instruct-q4f16_1_cs1k-webgpu.wasm', sri: 'sha384-9lCvEprizVSLcvx6o+cEoicpWIfzNMofBf8xEbiPDoIDU69tWQqjyBsk21FuOw5H' },
      f32: { id: 'OLMo-2-0425-1B-Instruct-q4f32_1-MLC', vramMB: 2454, lib: LIB + 'OLMo-2-0425-1B-Instruct-q4f32_1_cs1k-webgpu.wasm', sri: 'sha384-DKz1hTIEhUDdc1TOuD6CrJ250ASAYcQ6ixQAczCU3nRr+Z70T14BsZKeC4lFsuF/' },
    },
    context: 4096,
  },
  {
    key: 'phi4-mini',
    name: 'Phi-4 mini Instruct',
    developer: 'Microsoft',
    origin: 'Redmond, Washington, USA',
    license: 'MIT',
    source: 'https://huggingface.co/microsoft/Phi-4-mini-instruct',
    params: '3.8 billion',
    tier: 'computer',
    quality: 'Good. Noticeably better reasoning and phrasing than the 1B model.',
    downloadGB: 2.3,
    variants: {
      f16: { id: 'Phi-4-mini-instruct-q4f16_1-MLC', vramMB: 3438, lib: LIB + 'Phi-4-mini-instruct-q4f16_1_cs1k-webgpu.wasm', sri: 'sha384-MM24BygJZ7Yk9pjD3p+TjrcIcsZoXcSGod61i6tC0V5mlLfTAbJpg6cd5ceHlVVu' },
      f32: { id: 'Phi-4-mini-instruct-q4f32_1-MLC', vramMB: 4221, lib: LIB + 'Phi-4-mini-instruct-q4f32_1_cs1k-webgpu.wasm', sri: 'sha384-kJD8I78TpG1FS+6jWF0DlEbIqeUDz3SKeA4vKi6x7dGwtFl5bNObPE1i4DEh4bs5' },
    },
    context: 4096,
  },
  {
    key: 'olmo2-7b',
    name: 'OLMo 2 7B Instruct',
    developer: 'Allen Institute for AI (Ai2)',
    origin: 'Seattle, Washington, USA',
    license: 'Apache 2.0',
    source: 'https://huggingface.co/allenai/OLMo-2-1124-7B-Instruct',
    params: '7 billion',
    tier: 'workstation',
    quality: 'Best available here. Needs a computer with a strong GPU or Apple silicon with 16 GB of memory or more.',
    downloadGB: 4.3,
    variants: {
      f16: { id: 'OLMo-2-1124-7B-Instruct-q4f16_1-MLC', vramMB: 6479, lib: LIB + 'OLMo-2-1124-7B-Instruct-q4f16_1_cs1k-webgpu.wasm', sri: 'sha384-eZTJqdp/bcy3SzsG5e3YVV991ruW71RxvC0Rw0ahr7W3r9vjyVw/5sSedBoqLNap' },
      f32: { id: 'OLMo-2-1124-7B-Instruct-q4f32_1-MLC', vramMB: 9086, lib: LIB + 'OLMo-2-1124-7B-Instruct-q4f32_1_cs1k-webgpu.wasm', sri: 'sha384-JuVovehLXKRcvN7ttvulEwKYV0VM+K7IiHz5JuTxRlm1R1Qz4jx4ALtcNG9liTuh' },
    },
    context: 4096,
  },
];
// Optional cloud model. Not on-device: chosen only by the user, with their own Groq API key.
export const CLOUD_MODEL = {
  key: 'groq-gpt-oss-120b',
  cloud: true,
  name: 'gpt-oss-120b (runs on Groq)',
  developer: 'OpenAI',
  origin: 'San Francisco, California, USA',
  host: 'Groq, Mountain View, California, USA',
  license: 'Apache 2.0',
  source: 'https://huggingface.co/openai/gpt-oss-120b',
  params: '117 billion (5.1 billion active)',
  tier: 'cloud',
  quality: 'Far stronger writer than any model that fits on a phone.',
  context: 6000, // Groq’s free tier accepts about 8,000 tokens a minute, so prompts stay compact
};
export const modelByKey = (key) => MODELS.find((m) => m.key === key) || (key === CLOUD_MODEL.key ? CLOUD_MODEL : null);
export const ALL_VARIANT_IDS = MODELS.flatMap((m) => [m.variants.f16.id, m.variants.f32.id]);
