export type LocalModelTier = 'lite' | 'standard' | 'balanced' | 'realistic' | 'pro';

export interface LocalModelInferencePreset {
  steps: number;
  cfgScale: number;
  samplerName: 'euler_a' | 'euler' | 'lcm';
}

export interface LocalModelCatalogEntry {
  id: string;
  tier: LocalModelTier;
  label: string;
  shortLabel: string;
  description: string;
  filename: string;
  url: string;
  expectedSize: number;
  expectedSha256: string;
  minRamGb: number;
  minCpuCores: number;
  minFreeDiskGb: number;
  license: string;
  inference: LocalModelInferencePreset;
}

export interface SystemHardwareSpecs {
  totalRamGb: number;
  freeRamGb: number;
  cpuCores: number;
  freeDiskGb: number;
  platform: string;
  arch: string;
}

/**
 * Verified single-file GGUF models built specifically for `stable-diffusion.cpp` (`sd-server.exe -m <model>`).
 * Every size and SHA-256 digest is pinned directly from Hugging Face LFS metadata.
 */
export const LOCAL_MODEL_CATALOG: readonly LocalModelCatalogEntry[] = [
  {
    id: 'sd-turbo-q4',
    tier: 'standard',
    label: 'SD-Turbo Q4_0 (Fast Default)',
    shortLabel: 'SD-Turbo Q4',
    description: 'Fastest and lightest option for entry PCs (8 GB RAM or less).',
    filename: 'sd_turbo_q4_0.gguf',
    url: 'https://huggingface.co/samoudi/sd-turbo-gguf/resolve/main/sd_turbo_q4_0.gguf',
    expectedSize: 1847909248,
    expectedSha256: 'd069ef2b2d3d5c2465662d706c242a1016db56163c109bd7e3008a94cdd00359',
    minRamGb: 0,
    minCpuCores: 1,
    minFreeDiskGb: 2.2,
    license: 'Stability AI Community',
    inference: {
      steps: 4,
      cfgScale: 1.0,
      samplerName: 'euler_a',
    },
  },
  {
    id: 'dreamshaper-7-lcm-q4',
    tier: 'lite',
    label: 'DreamShaper 7 LCM Q4_0 (Lite Realistic)',
    shortLabel: 'DreamShaper LCM',
    description: 'Compact 1.6 GB realistic SD 1.5 model with fused LCM speed.',
    filename: 'dreamshaper-7-lcm-q4_0.gguf',
    url: 'https://huggingface.co/darkmaniac7/TokForge-DreamShaper-LCM-GGUF-q4/resolve/main/dreamshaper-7-lcm-q4_0.gguf',
    expectedSize: 1625041920,
    expectedSha256: '8b080d29432a3185936585971cca09236eea3a018161dd0af11b6f59b5dc4dfb',
    minRamGb: 6,
    minCpuCores: 2,
    minFreeDiskGb: 2.0,
    license: 'CreativeML OpenRAIL-M',
    inference: {
      steps: 6,
      cfgScale: 1.5,
      samplerName: 'lcm',
    },
  },
  {
    id: 'dreamshaper-xl-turbo-q4',
    tier: 'balanced',
    label: 'DreamShaper XL v2 Turbo Q4 (Thumbnails)',
    shortLabel: 'DreamShaper XL Q4',
    description: 'Sharp, vibrant covers and thumbnails for mid-range PCs (12 GB+ RAM).',
    filename: 'dreamshaper-xl-v2-turbo-Q4_K_S.gguf',
    url: 'https://huggingface.co/off-grid-ai/dreamshaper-xl-v2-turbo-GGUF/resolve/main/dreamshaper-xl-v2-turbo-Q4_K_S.gguf',
    expectedSize: 2798084896,
    expectedSha256: '3864355a401eb48f7909f6ee8ab14ef2a7e1e259e27ee85fc4a234f333d588c8',
    minRamGb: 12,
    minCpuCores: 4,
    minFreeDiskGb: 4.5,
    license: 'OpenRAIL++',
    inference: {
      steps: 6,
      cfgScale: 1.5,
      samplerName: 'euler',
    },
  },
  {
    id: 'realvisxl-v5-lightning-q4',
    tier: 'realistic',
    label: 'RealVisXL V5.0 Lightning Q4 (Photorealistic)',
    shortLabel: 'RealVisXL V5 Q4',
    description: 'High-realism editorial photos and thumbnails for 16 GB+ RAM PCs.',
    filename: 'realvisxl-v5.0-lightning-Q4_K_S.gguf',
    url: 'https://huggingface.co/off-grid-ai/realvisxl-v5.0-lightning-GGUF/resolve/main/realvisxl-v5.0-lightning-Q4_K_S.gguf',
    expectedSize: 2797755008,
    expectedSha256: '2c821ab5b61c572b7085d7951e5247a05688e5f77c64d84724073235cb90875e',
    minRamGb: 16,
    minCpuCores: 6,
    minFreeDiskGb: 5.0,
    license: 'OpenRAIL++',
    inference: {
      steps: 6,
      cfgScale: 1.5,
      samplerName: 'euler',
    },
  },
  {
    id: 'realvisxl-v5-lightning-q8',
    tier: 'pro',
    label: 'RealVisXL V5.0 Lightning Q8 (Ultra Quality)',
    shortLabel: 'RealVisXL V5 Q8',
    description: 'Maximum photorealistic detail for powerful workstations (24 GB+ RAM).',
    filename: 'realvisxl-v5.0-lightning-Q8_0.gguf',
    url: 'https://huggingface.co/off-grid-ai/realvisxl-v5.0-lightning-GGUF/resolve/main/realvisxl-v5.0-lightning-Q8_0.gguf',
    expectedSize: 4180188864,
    expectedSha256: '394933bd1db6b2c7792d4a3db05583d571d296b61a6bd6987f1d7d9ae2971c98',
    minRamGb: 24,
    minCpuCores: 6,
    minFreeDiskGb: 6.5,
    license: 'OpenRAIL++',
    inference: {
      steps: 6,
      cfgScale: 1.5,
      samplerName: 'euler',
    },
  },
] as const;

export const DEFAULT_LOCAL_MODEL = LOCAL_MODEL_CATALOG[0];

const AUTO_SELECT_PRIORITY: readonly LocalModelCatalogEntry[] = [
  LOCAL_MODEL_CATALOG[4], // pro: RealVisXL V5 Q8 (24 GB+, 6+ cores, 6.5 GB+ free)
  LOCAL_MODEL_CATALOG[3], // realistic: RealVisXL V5 Q4 (16 GB+, 6+ cores, 5 GB+ free)
  LOCAL_MODEL_CATALOG[2], // balanced: DreamShaper XL v2 Turbo Q4 (12 GB+, 4+ cores, 4.5 GB+ free)
  LOCAL_MODEL_CATALOG[0], // standard: SD-Turbo Q4 (fallback for < 12 GB / low disk / low cores)
];

/**
 * Selects the highest-quality verified model that comfortably fits the user's PC RAM, CPU cores, and free disk.
 */
export function selectBestModelForSpecs(specs: SystemHardwareSpecs): LocalModelCatalogEntry {
  const ramGb = Number.isFinite(specs.totalRamGb) ? specs.totalRamGb : 0;
  const cores = Number.isFinite(specs.cpuCores) ? specs.cpuCores : 1;
  const diskGb = Number.isFinite(specs.freeDiskGb) ? specs.freeDiskGb : 0;

  for (const candidate of AUTO_SELECT_PRIORITY) {
    if (ramGb >= candidate.minRamGb && cores >= candidate.minCpuCores && diskGb >= candidate.minFreeDiskGb) {
      return candidate;
    }
  }

  return DEFAULT_LOCAL_MODEL;
}

export function findCatalogModelByFilename(filename: string | undefined): LocalModelCatalogEntry | undefined {
  if (!filename) {
    return undefined;
  }

  const normalized = filename.toLowerCase();

  return LOCAL_MODEL_CATALOG.find((entry) => entry.filename.toLowerCase() === normalized);
}

export function findCatalogModelById(modelId: string | undefined): LocalModelCatalogEntry | undefined {
  if (!modelId) {
    return undefined;
  }

  return LOCAL_MODEL_CATALOG.find((entry) => entry.id === modelId);
}

/**
 * Resolves optimal `sd-server` inference parameters (`steps`, `cfg_scale`, `sampler_name`)
 * for the active model filename, defaulting to fast 4-step SD-Turbo settings when unknown.
 */
export function getInferencePresetForModel(modelFilename?: string): LocalModelInferencePreset {
  if (!modelFilename) {
    return DEFAULT_LOCAL_MODEL.inference;
  }

  const exact = findCatalogModelByFilename(modelFilename);

  if (exact) {
    return exact.inference;
  }

  const lower = modelFilename.toLowerCase();

  if (lower.includes('realvisxl') || lower.includes('juggernaut') || lower.includes('dreamshaper-xl')) {
    return { steps: 6, cfgScale: 1.5, samplerName: 'euler' };
  }

  if (lower.includes('lcm')) {
    return { steps: 6, cfgScale: 1.5, samplerName: 'lcm' };
  }

  if (lower.includes('lightning')) {
    return { steps: 4, cfgScale: 1.0, samplerName: 'euler' };
  }

  return DEFAULT_LOCAL_MODEL.inference;
}
