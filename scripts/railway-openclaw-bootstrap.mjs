import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const defaultConfigPath = "/data/openclaw/openclaw.json";
const defaultBrowserPolicyPluginPath = "/agentos/openclaw-plugins/agentos-browser-policy";

const DISABLED_PLUGINS = [
  "anthropic",
  "browser",
  "canvas",
  "cua-computer",
  "deep-research",
  "device-pair",
  "geolocation",
  "ollama",
  "talk-voice",
  "xai"
];

/**
 * Creates only the durable Gateway baseline required for a new Railway volume.
 *
 * Deliberately do not seed a provider, auth profile, model catalog entry, or
 * default model here. OpenClaw must stay unable to dispatch an agent turn until
 * the operator connects a provider and explicitly selects a model in AgentOS.
 *
 * Non-essential plugins are disabled to reduce memory footprint on 1GB Railway
 * containers (the full 17-plugin load uses ~817MB RSS).
 */
export async function bootstrapRailwayOpenClawConfig(env = process.env) {
  const configPath = env.OPENCLAW_CONFIG_PATH?.trim() || defaultConfigPath;
  const pluginPath =
    env.AGENTOS_BROWSER_POLICY_PLUGIN_PATH?.trim() ||
    defaultBrowserPolicyPluginPath;

  await mkdir(path.dirname(configPath), { recursive: true, mode: 0o700 });

  try {
    const basePlugins = Object.fromEntries(
      DISABLED_PLUGINS.map((name) => [name, { enabled: false }])
    );
    await writeFile(
      configPath,
      `${JSON.stringify({
        gateway: {
          mode: "local",
          auth: {
            mode: "token"
          }
        },
        agents: {
          defaults: {
            models: {}
          }
        },
        plugins: {
          entries: {
            ...basePlugins,
            "agentos-browser-policy": { enabled: true }
          }
        }
      }, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600, flag: "wx" }
    );
    await chmod(configPath, 0o600);
    await ensureBrowserPolicyPluginConfig(configPath, pluginPath);
    return { created: true, configPath };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") {
      await ensureBrowserPolicyPluginConfig(configPath, pluginPath);
      return { created: false, configPath };
    }

    throw error;
  }
}

async function ensureBrowserPolicyPluginConfig(configPath, pluginPath) {
  const parsed = JSON.parse(await readFile(configPath, "utf8"));
  const config = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  const plugins =
    config.plugins && typeof config.plugins === "object" && !Array.isArray(config.plugins)
      ? config.plugins
      : {};
  const load =
    plugins.load && typeof plugins.load === "object" && !Array.isArray(plugins.load)
      ? plugins.load
      : {};
  const entries =
    plugins.entries && typeof plugins.entries === "object" && !Array.isArray(plugins.entries)
      ? plugins.entries
      : {};
  const currentPaths = Array.isArray(load.paths)
    ? load.paths.filter((entry) => typeof entry === "string" && entry.trim())
    : [];
  const disabledEntries = Object.fromEntries(
    DISABLED_PLUGINS.filter((name) => !(name in entries)).map((name) => [name, { enabled: false }])
  );
  const nextConfig = {
    ...config,
    plugins: {
      ...plugins,
      load: {
        ...load,
        paths: [...new Set([...currentPaths, pluginPath])]
      },
      entries: {
        ...disabledEntries,
        ...entries,
        "agentos-browser-policy": {
          ...(entries["agentos-browser-policy"] &&
          typeof entries["agentos-browser-policy"] === "object" &&
          !Array.isArray(entries["agentos-browser-policy"])
            ? entries["agentos-browser-policy"]
            : {}),
          enabled: true
        }
      }
    }
  };

  if (JSON.stringify(nextConfig) === JSON.stringify(config)) return;
  const tempPath = `${configPath}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(nextConfig, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600
  });
  await rename(tempPath, configPath);
  await chmod(configPath, 0o600);
}
