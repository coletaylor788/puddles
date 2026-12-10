import { captureCliSandboxAuthority, registerSandboxBackend, resolveReadOnlyWorkspaceSkillMounts, sanitizeEnvVars } from 'openclaw/plugin-sdk/sandbox';
import { createMacBackend } from './backend.mjs';

export default {
  id: 'macos-workspace',
  register(api) {
    const unregister = registerSandboxBackend('macos-workspace', {
      capabilities: { readOnlyResourceMounts: true },
      resolveWorkdir: p => p.workspaceDir,
      factory: async p => createMacBackend(p, {
        captureAuthority: captureCliSandboxAuthority,
        sanitizeEnv: sanitizeEnvVars,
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
