import path from 'node:path';
import fs from 'node:fs/promises';

const CONFIG_DIR = path.join(process.env.HOME || '~', '.zhiwho');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export interface ZhiwhoConfig {
  headless: boolean;
  defaultCollection: string | null;
  agentBackend: 'pi' | 'openai' | null;
  agentApiKey: string | null;
}

const DEFAULT_CONFIG: ZhiwhoConfig = {
  headless: false,
  defaultCollection: null,
  agentBackend: null,
  agentApiKey: null,
};

export async function loadConfig(): Promise<ZhiwhoConfig> {
  try {
    const data = await fs.readFile(CONFIG_FILE, 'utf-8');
    return { ...DEFAULT_CONFIG, ...JSON.parse(data) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export async function saveConfig(config: ZhiwhoConfig): Promise<void> {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2));
}

export async function setConfig(key: string, value: string): Promise<void> {
  const config = await loadConfig();
  const k = key as keyof ZhiwhoConfig;

  if (k === 'headless') {
    (config as unknown as Record<string, unknown>)[k] = value === 'true';
  } else {
    (config as unknown as Record<string, unknown>)[k] = value;
  }

  await saveConfig(config);
}

export async function showConfig(): Promise<void> {
  const config = await loadConfig();
  console.log(JSON.stringify(config, null, 2));
}
