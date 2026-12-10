import { captureCliSandboxAuthority, registerSandboxBackend, resolveReadOnlyWorkspaceSkillMounts, sanitizeEnvVars } from 'openclaw/plugin-sdk/sandbox';
import { createMacBackend } from './backend.mjs';
import { createBrokerService, workspaceBrokerRunning } from './broker-lifecycle.mjs';

export default {
  id: 'macos-workspace',
  register(api) {
    api.registerService(createBrokerService(api.pluginConfig));
    const unregister = registerSandboxBackend('macos-workspace', {
      capabilities: { readOnlyResourceMounts: true },
      manager: {
        async describeRuntime() {
          return { running: await workspaceBrokerRunning(api.pluginConfig.brokerStateDir), configLabelMatch: true };
        },
        async removeRuntime() {
          if (await workspaceBrokerRunning(api.pluginConfig.brokerStateDir)) {
            throw new Error('Stop the shared native workspace broker before removing its runtime records');
          }
        },
      },
      resolveWorkdir: p => p.workspaceDir,
      factory: async p => createMacBackend(p, {
        captureAuthority: captureCliSandboxAuthority,
        sanitizeEnv: sanitizeEnvVars,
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
