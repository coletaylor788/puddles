import { isAbsolute, join } from 'node:path';
import { captureCliSandboxAuthority, registerSandboxBackend, resolveReadOnlyWorkspaceSkillMounts, sanitizeEnvVars } from 'openclaw/plugin-sdk/sandbox';
import { createMacBackend } from './backend.mjs';
import { createBrokerService, workspaceBrokerRunning } from './broker-lifecycle.mjs';

export default {
  id: 'macos-workspace',
  register(api) {
    // OpenClaw evaluates a generation-scoped module capture. Executable assets
    // must survive that capture through service shutdown and offline recovery.
    if (!api.rootDir || !isAbsolute(api.rootDir)) throw new Error('Missing installed native workspace plugin root');
    const helpersDir = join(api.rootDir, 'dist');
    api.registerService(createBrokerService(api.pluginConfig, undefined, helpersDir));
    const unregister = registerSandboxBackend('macos-workspace', {
      capabilities: { readOnlyResourceMounts: true },
      manager: {
        async describeRuntime() {
          return { running: await workspaceBrokerRunning(api.pluginConfig.brokerStateDir, undefined, helpersDir), configLabelMatch: true };
        },
        async removeRuntime() {
          if (await workspaceBrokerRunning(api.pluginConfig.brokerStateDir, undefined, helpersDir)) {
            throw new Error('Stop the shared native workspace broker before removing its runtime records');
          }
        },
      },
      resolveWorkdir: p => p.workspaceDir,
      factory: async p => createMacBackend(p, {
        captureAuthority: captureCliSandboxAuthority,
        sanitizeEnv: sanitizeEnvVars,
        helpersDir,
        brokerStateDir: api.pluginConfig.brokerStateDir,
        toolchain: api.pluginConfig.toolchain,
        protectedSkills: resolveReadOnlyWorkspaceSkillMounts({
          ...p, workdir: p.cfg.docker.workdir, workspaceAccess: p.cfg.workspaceAccess,
        }),
      }),
    });
    api.lifecycle.registerRuntimeLifecycle({
      id: 'macos-workspace-registration',
      cleanup({ reason }) {
        if (reason === 'disable' || reason === 'restart') unregister();
      },
    });
  },
};
