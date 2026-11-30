import tokens from '../../../design/system/project/tokens.json';

const declarations = [
  ...tokens.color.tokens,
  ...tokens.spacing.tokens,
  ...tokens.radius.tokens,
  ...tokens.size.tokens,
  {name: 'font-ui', value: tokens.type.families.ui},
  ...tokens.type.groups.flatMap(group =>
    group.styles.map(style => ({
      name: `type-${style.name}`,
      value: `${style.fontWeight} ${style.fontSize}/${style.lineHeight} var(--font-ui)`,
    })),
  ),
];

export const pluginTheme = `:root { color-scheme: dark; ${declarations
  .map(({name, value}) => `--${name}: ${value};`)
  .join(' ')} }`;

export const pluginUiBridge = `(() => {
  const version = 2;
  window.LoveLightPlugin = Object.freeze({
    send(data) {
      window.parent.postMessage({llp: version, data}, '*');
    },
    onMessage(handler) {
      const receive = event => {
        if (event.source !== window.parent) return;
        const message = event.data;
        if (message && message.llp === version && Object.hasOwn(message, 'data')) {
          handler(message.data);
        }
      };
      window.addEventListener('message', receive);
      return () => window.removeEventListener('message', receive);
    },
  });
})();`;
