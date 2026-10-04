export { app, createApp } from './app';
export type { ApiBindings } from './app';

import { app } from './app';
import { scheduled } from './notifications/scheduled';
export { scheduled } from './notifications/scheduled';

export default { fetch: app.fetch, scheduled };
