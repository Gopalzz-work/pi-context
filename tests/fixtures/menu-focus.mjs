import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';

const { createAgentSession, ExtensionSelectorComponent, initTheme, SessionManager } = await import(process.env.PROBE_SDK);
const { theme } = await import(new URL('./modes/interactive/theme/theme.js', process.env.PROBE_SDK));
initTheme('dark');
const { session } = await createAgentSession({ sessionManager: SessionManager.inMemory() });
const focus = [];

// Drive the actual Pi picker. Press Enter again without moving after each toggle.
function drive(component) {
  const selected = () => stripVTControlCharacters(component.render(120).join('\n')).match(/→ (.*)/)?.[1].trim();
  if (!focus.length) {
    for (let i = 0; i < 30 && !selected()?.startsWith('sample-15 ·'); i++) component.handleInput('\x1b[B');
  }
  focus.push(selected());
  component.handleInput(focus.length < 3 ? '\r' : '\x1b');
}

try {
  await session.bindExtensions({ mode: 'tui', uiContext: {
    theme, getAllThemes: () => [], notify() {},
    async select(title, options) {
      if (title.includes('Plain Pi')) return focus.length ? 'Cancel' : options.find(o => o.startsWith('Skills ('));
      let choice;
      drive(new ExtensionSelectorComponent(title, options, value => { choice = value; }, () => {}));
      return choice;
    },
    async custom(factory) {
      let choice;
      drive(await factory({ requestRender() {} }, theme, undefined, value => { choice = value; }));
      return choice;
    },
  } });
  await session.prompt('/context');
  assert.deepEqual(focus.map(label => label?.split(' · ').slice(0, 2).join(' · ')), [
    'sample-15 · active', 'sample-15 · inactive *', 'sample-15 · active',
  ]);
} finally {
  session.dispose();
}
