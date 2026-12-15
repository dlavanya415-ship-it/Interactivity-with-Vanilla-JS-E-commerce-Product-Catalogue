import {loadBrowserConfig} from './config.js';
import {CatalogueDashboard} from './dashboard.js';
import {clearNode, createSafeElement} from './security.js';

async function bootstrap() {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }

  clearNode(root);
  root.appendChild(
    createSafeElement('div', {
      className: 'main-container',
      text: 'Loading externalized catalogue configuration...',
    }),
  );

  const {config, source, error} = await loadBrowserConfig();
  document.title = config.appTitle;

  const dashboard = new CatalogueDashboard(root, config, {
    configSource: source,
    configError: error,
  });
  dashboard.mount();
}

bootstrap();
