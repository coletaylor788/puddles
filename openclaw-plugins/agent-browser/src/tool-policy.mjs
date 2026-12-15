// These native options change process-wide settings or access host files. The
// gateway owns them for every browser invocation, including session restarts.
const fixed = new Set(['extraArgs','session','allowedDomains','capture','restore','relaunch',
  'headed','webgpu','webmcp','path','screenshotDir','all']);
export function browserParameters(schema) {
  const properties = Object.fromEntries(Object.entries(schema.properties ?? {}).filter(([key]) => !fixed.has(key)));
  return { ...schema, properties, additionalProperties: false };
}
export function checkBrowserArguments(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Expected browser arguments');
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(schema.properties, key)) throw new Error('Unsupported browser argument: ' + key);
  }
  if (Object.hasOwn(args, 'url')) {
    const url = new URL(args.url);
    if (url.href === 'about:blank') return;
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      throw new Error('Browser navigation requires an HTTP or HTTPS URL without embedded credentials');
  }
}
