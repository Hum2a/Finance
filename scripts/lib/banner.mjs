export const GENERATED_BANNER = {
  agents: '<!-- do not edit — generated from AGENTS.md -->',
  ignore: '# do not edit — generated from scripts/ignore-base.mjs',
};

export function withBanner(banner, body) {
  return `${banner}\n\n${body.trimEnd()}\n`;
}
